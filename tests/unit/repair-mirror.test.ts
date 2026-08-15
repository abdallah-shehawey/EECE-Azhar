/**
 * The rules that decide whether the in-place mirror repair may touch a
 * document (lib/thesis/repair.ts).
 *
 * Every guard here protects a document that is ALREADY published and citable:
 * the repair overwrites the staged bytes of a live record rather than
 * uploading a new one, precisely so the project keeps the one DOI it has. A
 * rule that fails open here corrupts a published document; one that fails
 * closed sends the admin to `Replace`, which mints a second permanent DOI.
 */
import { describe, it, expect } from "vitest";
import { classifyForRepair, verifyRepair, ghostscriptArgs } from "@/lib/thesis/repair";
import { MIN_BYTES, MAX_BYTES, PUBLISH_CLAIM_TTL_MS } from "@/lib/thesis/constants";
import type { ProjectDocument } from "@/lib/schema";

const KEY = "staging/thesis/763ba0d3-ad29-4994-aec9-dbd47b581aeb.pdf";

/** The exact shape archive.org rejection leaves behind: Zenodo done, DOI live,
 * mirror refused, staged file still present. */
function rejected(over: Partial<ProjectDocument> = {}): ProjectDocument {
  return {
    status: "partial",
    doi: "10.5281/zenodo.21959773",
    zenodoUrl: "https://zenodo.org/record/21959773",
    r2Key: KEY,
    fileName: "book.pdf",
    sizeBytes: 33_195_114,
    mirrorRejected: true,
    ...over,
  };
}

describe("classifyForRepair", () => {
  it("accepts the state an archive.org rejection leaves behind", () => {
    expect(classifyForRepair(rejected())).toEqual({ ok: true });
  });

  it("refuses a document that has no mirror outstanding", () => {
    const v = classifyForRepair(rejected({ archiveUrl: "https://archive.org/details/x", status: "published" }));
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/already mirrored/i);
  });

  it("refuses a document that never reached Zenodo", () => {
    // Repair works by letting the archive.org leg resume against an existing
    // DOI. With no DOI the Zenodo leg still has to run, which is a normal
    // publish — silently repairing here would leave it stranded.
    const v = classifyForRepair(rejected({ doi: "", status: "failed" }));
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/not on Zenodo/i);
  });

  it("refuses while a publish is in flight", () => {
    // The running publish is streaming this exact key to an archive. Writing
    // under it hands the destination a half-overwritten object.
    const v = classifyForRepair(rejected({ status: "publishing", publishingSince: Date.now() }));
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/running right now/i);
  });

  it("accepts a STALE publishing claim", () => {
    // A killed function leaves a claim nothing releases; that document is
    // exactly what needs unsticking, so it must not read as "in flight".
    const stale = rejected({ status: "publishing", publishingSince: Date.now() - PUBLISH_CLAIM_TTL_MS - 1000 });
    expect(classifyForRepair(stale)).toEqual({ ok: true });
  });

  it("refuses once the staged file is gone", () => {
    // r2Key is blanked when BOTH destinations hold a copy. With nothing to
    // overwrite, the only route left costs a second DOI — say so.
    const v = classifyForRepair(rejected({ r2Key: "" }));
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/SECOND DOI/);
  });

  it("refuses a key outside the staging prefix", () => {
    // Same guard as the routes': a key pointing anywhere else would aim an
    // overwrite at an unrelated object, e.g. a student's photo.
    const v = classifyForRepair(rejected({ r2Key: "img/abc123/thumb.webp" }));
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/nothing to overwrite/i);
  });

  it("refuses a merely stalled mirror, and --force overrides", () => {
    // No rejection recorded = the file is probably fine and IA just
    // rate-limited; the cron retries that on its own. Repairing anyway would
    // replace good bytes for nothing.
    const stalled = rejected({ mirrorRejected: false });
    const v = classifyForRepair(stalled);
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/has not rejected/i);
    expect(classifyForRepair(stalled, true)).toEqual({ ok: true });
  });

  it("--force does not unlock any other guard", () => {
    // force is scoped to the mirrorRejected requirement alone — it must never
    // become a blanket override that lets the script write to a live publish.
    expect(classifyForRepair(rejected({ archiveUrl: "https://archive.org/details/x" }), true).ok).toBe(false);
    expect(classifyForRepair(rejected({ doi: "" }), true).ok).toBe(false);
    expect(classifyForRepair(rejected({ r2Key: "" }), true).ok).toBe(false);
    expect(classifyForRepair(rejected({ status: "publishing", publishingSince: Date.now() }), true).ok).toBe(false);
  });

  it("refuses a missing document", () => {
    expect(classifyForRepair(undefined).ok).toBe(false);
    expect(classifyForRepair({ status: "" } as ProjectDocument).ok).toBe(false);
  });
});

describe("verifyRepair", () => {
  const before = { bytes: 33_195_114, pages: 155, startsWithMagic: true };

  it("accepts a smaller file with the same pages", () => {
    expect(verifyRepair(before, { bytes: 12_700_000, pages: 155, startsWithMagic: true })).toEqual({ ok: true });
  });

  it("rejects a page count that changed", () => {
    // The archive.org copy is supposed to be the document the DOI resolves
    // to. A Ghostscript run that quietly drops pages must not reach it.
    const v = verifyRepair(before, { bytes: 12_700_000, pages: 154, startsWithMagic: true });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toMatch(/155 -> 154/);
  });

  it("rejects output that is not a PDF", () => {
    expect(verifyRepair(before, { bytes: 12_700_000, pages: 155, startsWithMagic: false }).ok).toBe(false);
  });

  it("rejects output outside the size bounds the routes enforce", () => {
    expect(verifyRepair(before, { bytes: MIN_BYTES - 1, pages: 155, startsWithMagic: true }).ok).toBe(false);
    expect(verifyRepair(before, { bytes: MAX_BYTES + 1, pages: 155, startsWithMagic: true }).ok).toBe(false);
  });
});

describe("ghostscriptArgs", () => {
  it("re-exports at /prepress and writes to the output path", () => {
    // /screen and /ebook downsample images — a figure-heavy or scanned thesis
    // visibly degrades. The size drop must come from restructuring the file.
    const args = ghostscriptArgs("in.pdf", "out.pdf");
    expect(args).toContain("-dPDFSETTINGS=/prepress");
    expect(args.slice(0, 2)).toEqual(["-o", "out.pdf"]);
    expect(args[args.length - 1]).toBe("in.pdf");
  });
});
