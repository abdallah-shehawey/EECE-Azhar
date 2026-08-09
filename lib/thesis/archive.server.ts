import "server-only";

// Internet Archive upload via the IA S3-compatible endpoint — ported from
// api/_lib/archive.js.
//
// IA is the MIRROR: Zenodo runs first because it produces the DOI; if IA
// fails the book is still published and citable, and the mirror can be
// retried independently (one destination per invocation — see the publish
// route's comment on why).
//
// Auth is a plain shared secret in a header (`authorization: LOW key:secret`)
// — there is no signed-URL equivalent, which is exactly why this call can
// never be made from a browser.
import { env } from "@/lib/env.server";
import { KIND_META, type ThesisKind } from "./constants";
import type { Project, ProjectDocument } from "@/lib/schema";

const IA_S3 = "https://s3.us.archive.org";

function creds(): string {
  if (!env.ia.accessKey || !env.ia.secretKey) throw new Error("Missing IA_ACCESS_KEY / IA_SECRET_KEY");
  return `LOW ${env.ia.accessKey}:${env.ia.secretKey}`;
}

// IA identifiers: lowercase ASCII, permanent once created — the slug must be
// deterministic and collision-checked before we commit to it.
export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Stamped on every item we create, and the only marker that tells one of our
 *  own abandoned shells apart from a stranger's item — see identifierTaken. */
const IA_CONTRIBUTOR = "Al-Azhar University";

/** IA writes these itself for every item, named after the identifier. Any file
 *  outside this set is something somebody uploaded. */
const IA_GENERATED_FILE = /_(?:meta\.xml|files\.xml|meta\.sqlite|reviews\.xml|archive\.torrent)$/;

/** Which document an item holds, stamped so a later upload can recognise its
 *  own item — see identifierTaken. Two cohorts can name a project identically
 *  (the 2026 male and female "V2X - Collision Avoidance" both slugify to the
 *  same base), so the project NAME cannot answer this; the document id has to. */
function documentStamp(projectId: string, kind: ThesisKind): string {
  return `${projectId}/${kind}`;
}

/**
 * Is `id` unusable for this document?
 *
 * Deliberately NOT the question "does the item exist", which is what this used
 * to ask and what produced the mess it now avoids.
 *
 * `x-archive-auto-make-bucket` creates the item BEFORE archive.org validates
 * the PDF, so every upload its parser refuses (ArchiveContentRejected below)
 * leaves a fully-described item behind with no file in it. Counting those as
 * taken walked one book onto `…-v2v-and-v2x-5`: four rejections, four names
 * burned, and an IA identifier can never be released again.
 *
 * Re-uploading the SAME document did the same thing for a different reason —
 * the item held a file, so it read as taken and the replacement landed under a
 * new name beside its own predecessor. Three copies of one 62 MB book came
 * from that. `x-archive-keep-old-version` was always there to make an
 * overwrite safe; nothing ever let it happen.
 *
 * So an item is reusable when it is OURS and either empty or stamped with this
 * same document. Anything else — a stranger's item, or one holding a different
 * document that happens to slugify the same — stays off limits. Items uploaded
 * before the stamp existed carry no stamp and are reused only while empty,
 * which is the older, safer half of this rule.
 */
type Verdict = "free" | "reusable" | "taken";

async function inspectIdentifier(id: string, stamp: string): Promise<Verdict> {
  let j: {
    metadata?: { identifier?: string; contributor?: string; "eece-document"?: string };
    files?: { name?: string }[];
  };
  try {
    const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!r.ok) return "free";
    j = await r.json();
  } catch (e) {
    // Unreachable metadata API. Claiming a name we could not check is the one
    // mistake here that nothing can undo, so abandon this attempt entirely
    // rather than guess — the next scheduled run starts over from the base
    // name, by which point archive.org is usually answering again.
    throw new Error(
      `Could not reach archive.org to check the identifier: ${e instanceof Error ? e.message : e}`
    );
  }
  // An unused identifier returns an empty object rather than a 404.
  if (!j.metadata?.identifier) return "free";
  if (j.metadata.contributor !== IA_CONTRIBUTOR) return "taken";
  if (j.metadata["eece-document"] === stamp) return "reusable";
  return (j.files ?? []).some((f) => !IA_GENERATED_FILE.test(f.name ?? "")) ? "taken" : "reusable";
}

async function buildIdentifier(
  project: Project,
  projectId: string,
  kind: ThesisKind
): Promise<{ identifier: string; reused: boolean }> {
  // Every document but the book gets its own identifier suffix — IA
  // identifiers are permanent and unique, so without it a proposal would
  // collide with the book's item and land as a second file inside it.
  const suffix = KIND_META[kind].iaSuffix;
  const base =
    `azhar-eece-${slugify(project.classYear || "2026")}-${slugify(project.name || projectId)}`
      .slice(0, 80 - suffix.length)
      .replace(/-+$/g, "") + suffix;
  // An Arabic-only project name slugifies to nothing; fall back to the doc id.
  const safeBase = /[a-z0-9]$/.test(base) ? base : `azhar-eece-${slugify(projectId) || Date.now()}${suffix}`;

  const stamp = documentStamp(projectId, kind);
  for (const identifier of [safeBase, ...Array.from({ length: 19 }, (_, i) => `${safeBase}-${i + 2}`)]) {
    const verdict = await inspectIdentifier(identifier, stamp);
    if (verdict !== "taken") return { identifier, reused: verdict === "reusable" };
  }
  throw new Error("Could not find a free archive.org identifier");
}

/**
 * Re-describe an item we did not create.
 *
 * archive.org applies `x-archive-meta-*` headers only when it CREATES an item;
 * uploading into an existing one leaves every field exactly as the earlier
 * attempt left it. So a reused shell keeps that attempt's description — most
 * of it still correct, but `external-identifier` can point at a DOI the
 * document has since replaced, and an item created before `eece-document`
 * existed carries no stamp and would not be recognised again.
 *
 * Best-effort on purpose: this runs after the PUT, so the document is already
 * safely mirrored and a metadata hiccup must not fail the publish.
 */
async function syncItemMetadata(identifier: string, meta: Record<string, string | string[]>): Promise<void> {
  const body = new URLSearchParams({
    "-target": "metadata",
    // "add" overwrites a field that is already set, and is the only op that
    // also works when it is not — "replace" is rejected outright for a field
    // the item never had.
    "-patch": JSON.stringify(Object.entries(meta).map(([k, v]) => ({ op: "add", path: `/${k}`, value: v }))),
    access: env.ia.accessKey ?? "",
    secret: env.ia.secretKey ?? "",
  });
  const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
    method: "POST",
    body,
  });
  const j = (await r.json()) as { success?: boolean; error?: string };
  if (!j.success) throw new Error(j.error ?? `metadata patch failed (${r.status})`);
}

// x-archive-meta-* headers must be plain ASCII — a mangled header is worse
// than an absent one, so non-ASCII values are dropped rather than sent.
function metaHeader(value: string | undefined): string | null {
  const s = String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  return /^[\x20-\x7e]*$/.test(s) && s ? s : null;
}

const LICENSE_URL: Record<string, string> = {
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC BY-NC 4.0": "https://creativecommons.org/licenses/by-nc/4.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
};

/** archive.org refused the file itself. Retrying with the same bytes is futile,
 *  so callers persist `mirrorRejected` rather than leaving it to be picked up
 *  again — see the throw site below for the full reasoning. */
export class ArchiveContentRejected extends Error {
  readonly permanent = true;
  constructor(message: string) {
    super(message);
    this.name = "ArchiveContentRejected";
  }
}

export interface ArchivePublishResult {
  archiveIdentifier: string;
  archiveUrl: string;
  archiveDownloadUrl: string;
}

export async function publishToArchive(params: {
  project: Project;
  projectId: string;
  doc: ProjectDocument;
  kind: ThesisKind;
  stream: ReadableStream;
  size: number;
}): Promise<ArchivePublishResult> {
  const { project, projectId, doc, kind, stream, size } = params;
  const kindMeta = KIND_META[kind];
  const { identifier, reused } = await buildIdentifier(project, projectId, kind);
  const fileName = (doc.fileName ?? "thesis.pdf").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "_");

  // How this item should describe itself. Built as data rather than straight
  // into headers because it is needed twice: as creation headers, and again
  // through the metadata API when the item already exists (syncItemMetadata).
  const meta: Record<string, string | string[]> = {};
  const put = (field: string, value: string | undefined) => {
    const v = metaHeader(value);
    if (v) meta[field] = v;
  };
  put("title", `${project.name}${kindMeta.iaTitleSuffix}`);
  put("description", (project.description ?? "").slice(0, 900));
  put(
    "subject",
    ["graduation project", kindMeta.keyword, project.department, ...(project.tracks ?? [])]
      .filter(Boolean)
      .join(";")
  );
  put("language", "eng");
  put("date", project.classYear || String(new Date().getFullYear()));
  put("licenseurl", LICENSE_URL[doc.license ?? ""] ?? "");
  put("contributor", IA_CONTRIBUTOR);
  // Which document this item holds, so a later upload of the same one lands
  // HERE rather than beside it under a fresh name — see inspectIdentifier.
  put("eece-document", documentStamp(projectId, kind));
  // Cross-link the mirror back to the DOI, so anyone landing here first finds
  // the citable record.
  put("external-identifier", doc.doi ? `urn:doi:${doc.doi}` : undefined);
  const creators = project.team
    .map((m) => metaHeader(m.name.trim()))
    .filter((n): n is string => !!n)
    .slice(0, 10);
  if (creators.length) meta.creator = creators;

  const headers: Record<string, string> = {
    authorization: creds(),
    "Content-Type": "application/pdf",
    "x-archive-auto-make-bucket": "1",
    // Without this, a re-upload to an existing identifier replaces the whole
    // item; keep-old-version preserves history instead.
    "x-archive-keep-old-version": "1",
    // mediatype and collection are set at creation and cannot be changed
    // afterwards ("Not authorized to remove collection(s)"), so they stay out
    // of `meta` and out of the re-describe below.
    "x-archive-meta-mediatype": "texts",
    "x-archive-meta-collection": "opensource",
    ...(size ? { "Content-Length": String(size) } : {}),
  };
  for (const [field, value] of Object.entries(meta)) {
    // A repeated field is numbered from the second one: creator, 02-creator…
    for (const [i, v] of (Array.isArray(value) ? value : [value]).entries()) {
      headers[`x-archive-meta${i === 0 ? "" : String(i + 1).padStart(2, "0")}-${field}`] = v;
    }
  }

  const r = await fetch(`${IA_S3}/${identifier}/${encodeURIComponent(fileName)}`, {
    method: "PUT",
    headers,
    body: stream,
    duplex: "half",
  } as RequestInit);
  if (!r.ok) {
    const t = await r.text();
    // archive.org runs its own PDF parser over a `texts` upload before it will
    // accept one. A 400/BadContent is that parser's verdict on the FILE, and
    // the same bytes get the same verdict every time — so it must not come back
    // as a generic failure that the retry button and the scheduled mirror job
    // both keep re-attempting (each attempt re-streams the whole document).
    // Zenodo has already accepted the file at this point and the DOI is live,
    // so the document is safe; only the mirror is missing, and the way to get
    // it is a repaired PDF, not another upload of the broken one.
    if (r.status === 400 && /BadContent|Syntax error detected in pdf/i.test(t)) {
      throw new ArchiveContentRejected(
        "archive.org checked this PDF and found it damaged, so it wouldn't take a copy. " +
          "The document itself is safe — Zenodo has it and its DOI works. " +
          "To get the archive.org copy too, re-export or repair the PDF and use Replace."
      );
    }
    throw new Error(`archive.org ${r.status}: ${t.slice(0, 200)}`);
  }

  // The headers above only described the item if archive.org created it just
  // now. A reused one still wears whatever the attempt that made it wrote.
  if (reused) {
    await syncItemMetadata(identifier, meta).catch((e) => {
      console.warn("archive.org metadata sync failed:", e instanceof Error ? e.message : e);
    });
  }

  // IA's derive pipeline (page images, OCR, full-text search) runs
  // afterwards and takes minutes — deliberately not awaited here, or this
  // would blow the function timeout. The details page fills itself in.
  return {
    archiveIdentifier: identifier,
    archiveUrl: `https://archive.org/details/${identifier}`,
    archiveDownloadUrl: `https://archive.org/download/${identifier}/${encodeURIComponent(fileName)}`,
  };
}
