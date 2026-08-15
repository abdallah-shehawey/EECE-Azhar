// Deciding whether a document's archive.org mirror can be repaired in place,
// and whether a repaired PDF is safe to swap in.
//
// The situation this exists for: archive.org runs its own PDF parser over a
// `texts` upload and returns 400/BadContent on files every reader opens fine
// (lib/thesis/archive.server.ts). Zenodo has already accepted the same bytes
// by then, so the DOI is live and the document is safe — only the mirror is
// missing, and the only thing that gets it is DIFFERENT bytes.
//
// The trap is that the obvious fix is the wrong one. `Replace` uploads a fresh
// document with no `doi`, so /api/thesis/publish runs the Zenodo leg again and
// mints a SECOND permanent DOI, while the first record can never be deleted.
// The repair below keeps the one DOI by overwriting the staged R2 object the
// mirror leg reads from and letting the existing document resume.
//
// Pure on purpose — no R2, no Firestore, no child_process — so the rules that
// decide whether to touch a live published document are testable without any
// of that. scripts/repair-mirror.ts is the I/O half.
import { MAX_BYTES, MIN_BYTES, isPublishInFlight, isPublishClaimStale } from "./constants";
import type { ProjectDocument } from "@/lib/schema";

export type Verdict = { ok: true } | { ok: false; reason: string };

/** Same test as lib/thesis/r2-staging.server.ts, duplicated rather than
 * imported because that module is "server-only" and this one has to run in a
 * plain script and in vitest. */
const STAGING_KEY = /^staging\/thesis\/[a-f0-9-]{36}\.pdf$/;

/** Ghostscript's argv for the re-export, as one array.
 *
 * `/prepress` rather than `/ebook` or `/screen`: those two downsample images,
 * and a scanned or figure-heavy thesis visibly degrades. /prepress preserves
 * resolution, and the size drop it still produces comes from rewriting the
 * file's structure rather than from throwing pixels away. */
export function ghostscriptArgs(input: string, output: string): string[] {
  return [
    "-o",
    output,
    "-sDEVICE=pdfwrite",
    "-dPDFSETTINGS=/prepress",
    "-dCompatibilityLevel=1.7",
    "-dNOPAUSE",
    "-dBATCH",
    input,
  ];
}

/**
 * Is this document in the state the in-place repair is for?
 *
 * `force` skips only the `mirrorRejected` requirement — the caller who knows
 * the file is bad before archive.org has said so. Every other guard holds,
 * because each one protects a document that is currently live.
 */
export function classifyForRepair(doc: ProjectDocument | undefined, force = false): Verdict {
  if (!doc || !doc.status) return { ok: false, reason: "this project has no document of that kind" };

  // Finished. Overwriting the staging object now would achieve nothing (the
  // mirror leg is done and the key is blanked on success anyway).
  if (doc.archiveUrl) return { ok: false, reason: "already mirrored on archive.org — nothing to repair" };

  // Repair is the MIRROR-only path: it works by letting the archive.org leg
  // resume against a document that already has its DOI. Without one, the
  // Zenodo leg still has to run, and that is a normal publish, not this.
  if (!doc.doi) {
    return {
      ok: false,
      reason: "not on Zenodo yet — publish it normally instead; this repairs the archive.org half only",
    };
  }

  // A publish in flight owns the staged file. Writing under it would hand
  // archive.org a half-overwritten object.
  if (isPublishInFlight(doc)) {
    return { ok: false, reason: "a publish is running right now — wait for it to finish or fail" };
  }

  if (doc.status !== "partial" && !isPublishClaimStale(doc)) {
    return { ok: false, reason: `status is "${doc.status}" — only a "partial" document has a mirror outstanding` };
  }

  // The staged object is what the mirror leg streams. It is deleted once BOTH
  // destinations hold a copy, so its absence means there is nothing to
  // overwrite and the only route left is Replace — which costs a second DOI.
  if (!doc.r2Key || !STAGING_KEY.test(doc.r2Key)) {
    return {
      ok: false,
      reason: "the staged file is gone, so there is nothing to overwrite — only Replace can fix this, and it mints a SECOND DOI",
    };
  }

  if (!doc.mirrorRejected && !force) {
    return {
      ok: false,
      reason: "archive.org has not rejected this file — a merely stalled mirror is retried by the cron on its own (--force to override)",
    };
  }

  return { ok: true };
}

export interface PdfFacts {
  bytes: number;
  pages: number;
  startsWithMagic: boolean;
}

/**
 * Is the re-export safe to put in front of archive.org in place of the original?
 *
 * The repair swaps the bytes of a document whose DOI is already published and
 * citable, so "smaller and it opened fine on my machine" is not enough. A
 * Ghostscript run that silently drops pages, or emits a valid-but-empty file,
 * must not reach the mirror — the archive.org copy is supposed to be the same
 * document the DOI resolves to.
 */
export function verifyRepair(before: PdfFacts, after: PdfFacts): Verdict {
  if (!after.startsWithMagic) return { ok: false, reason: "the repaired file is not a PDF" };
  if (after.pages !== before.pages) {
    return { ok: false, reason: `page count changed: ${before.pages} -> ${after.pages}` };
  }
  if (after.bytes < MIN_BYTES) return { ok: false, reason: `repaired file is only ${after.bytes} bytes` };
  if (after.bytes > MAX_BYTES) return { ok: false, reason: `repaired file is ${after.bytes} bytes, over the 100 MB limit` };
  return { ok: true };
}
