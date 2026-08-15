/**
 * Repair a document whose archive.org mirror was refused, WITHOUT minting a
 * second DOI.
 *
 *   npm run repair:mirror -- <projectId|slug>            # dry run
 *   npm run repair:mirror -- <slug> --kind=thesis --commit
 *   npm run repair:mirror -- <slug> --pdf=fixed.pdf --commit
 *
 * archive.org runs its own PDF parser over a `texts` upload and returns
 * 400/BadContent on files that every reader opens fine. Zenodo is laxer, so by
 * the time this happens the DOI is live and citable and only the mirror is
 * missing — and the same bytes earn the same 400 forever, which is why
 * lib/thesis/archive.server.ts records `mirrorRejected` and the cron then skips
 * the document. Getting the mirror needs DIFFERENT bytes.
 *
 * The obvious fix is the expensive one. `Replace` in the UI uploads a fresh
 * document with no `doi`, so the publish route runs the Zenodo leg again and
 * mints a SECOND permanent DOI while the first record can never be deleted.
 * This script instead overwrites the staged R2 object the mirror leg reads
 * from and lets the existing document resume against the DOI it already has.
 *
 * Steps (each one printed as it happens):
 *   1. read the document, and refuse anything that isn't in the right state
 *   2. download the staged PDF from R2
 *   3. re-export it with Ghostscript  (or take --pdf=<path> as the repair)
 *   4. verify the result is a PDF with the SAME page count
 *   5. overwrite the staged object, patch sizeBytes, clear mirrorRejected
 *   6. trigger /api/cron/publish, which resumes the archive.org leg
 *
 * Dry run by default: steps 1-4 always run, 5 and 6 need --commit. That means
 * the checking half — the half that decides whether a live published document
 * gets touched — is exercised on real data before anything is written.
 *
 * The decision rules are pure and unit-tested in lib/thesis/repair.ts
 * (tests/unit/repair-mirror.test.ts). This file is the part that does I/O.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./lib/firebase-admin";
import { r2Client, R2_BUCKET } from "./lib/r2";
import { classifyForRepair, ghostscriptArgs, verifyRepair, type PdfFacts } from "../lib/thesis/repair";
import { KIND_LIST, KIND_LABEL, type ThesisKind } from "../lib/thesis/constants";
import type { Project, ProjectDocument } from "../lib/schema";

function mb(bytes: number): string {
  return `${(bytes / 1e6).toFixed(2)} MB`;
}

function die(msg: string): never {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

/** Page count via Ghostscript's own PDF reader — the same parser that is about
 * to do the re-export, so a file it cannot count is a file it cannot repair.
 * Runs with the sandbox ON (`--permit-file-read` rather than `-dNOSAFER`):
 * this is an untrusted document by definition, since something already
 * declared it malformed. */
function pageCount(file: string): number {
  const out = execFileSync(
    "gs",
    [
      "-q",
      "-dNODISPLAY",
      `--permit-file-read=${file}`,
      `-sFile=${file}`,
      "-c",
      "File (r) file runpdfbegin pdfpagecount = quit",
    ],
    { encoding: "utf8", timeout: 120_000 }
  );
  const n = parseInt(out.trim().split(/\s+/)[0] ?? "", 10);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`could not read a page count from: ${out.trim().slice(0, 200)}`);
  return n;
}

function facts(file: string): PdfFacts {
  const fd = fs.openSync(file, "r");
  const head = Buffer.alloc(5);
  fs.readSync(fd, head, 0, 5, 0);
  fs.closeSync(fd);
  return {
    bytes: fs.statSync(file).size,
    pages: pageCount(file),
    startsWithMagic: head.toString("latin1") === "%PDF-",
  };
}

async function resolveProject(ref: string): Promise<{ id: string; project: Project }> {
  const byId = await adminDb.collection("projects").doc(ref).get();
  if (byId.exists) return { id: byId.id, project: byId.data() as Project };

  const bySlug = await adminDb.collection("projects").where("slug", "==", ref).get();
  if (bySlug.empty) die(`no project with id or slug "${ref}"`);
  // Slugs are not unique across cohorts — two programmes may run a project of
  // the same name (the boys'/girls' pair is normal here), and repairing the
  // wrong one is a silent write to a live document.
  if (bySlug.size > 1) {
    console.error(`\n✗ "${ref}" matches ${bySlug.size} projects. Re-run with the id:`);
    for (const d of bySlug.docs) {
      const p = d.data() as Project;
      console.error(`    ${d.id}   ${p.gender}/${p.classYear}/${p.department}`);
    }
    process.exit(1);
  }
  return { id: bySlug.docs[0].id, project: bySlug.docs[0].data() as Project };
}

/** With no --kind, pick the one document that can actually be repaired. Being
 * explicit matters: firing at the wrong kind would overwrite a different
 * document's staged file. */
function resolveKind(project: Project, asked: string | undefined, force: boolean): ThesisKind {
  if (asked) {
    if (!KIND_LIST.includes(asked as ThesisKind)) die(`--kind must be one of: ${KIND_LIST.join(", ")}`);
    return asked as ThesisKind;
  }
  const candidates = KIND_LIST.filter(
    (k) => classifyForRepair(project[k] as ProjectDocument | undefined, force).ok
  );
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    console.error("\n✗ nothing on this project is repairable:");
    for (const k of KIND_LIST) {
      const v = classifyForRepair(project[k] as ProjectDocument | undefined, force);
      console.error(`    ${KIND_LABEL[k].padEnd(12)} ${v.ok ? "repairable" : v.reason}`);
    }
    process.exit(1);
  }
  die(`more than one document is repairable (${candidates.join(", ")}) — pass --kind=`);
}

async function main() {
  const args = process.argv.slice(2);
  const ref = args.find((a) => !a.startsWith("--"));
  if (!ref) {
    console.error("usage: npm run repair:mirror -- <projectId|slug> [--kind=] [--pdf=] [--commit] [--force] [--no-cron]");
    process.exit(1);
  }
  const commit = args.includes("--commit");
  const force = args.includes("--force");
  const noCron = args.includes("--no-cron");
  const kindArg = args.find((a) => a.startsWith("--kind="))?.slice("--kind=".length);
  const pdfArg = args.find((a) => a.startsWith("--pdf="))?.slice("--pdf=".length);

  // [1] ------------------------------------------------------------------
  const { id: projectId, project } = await resolveProject(ref);
  const kind = resolveKind(project, kindArg, force);
  const doc = project[kind] as ProjectDocument | undefined;

  console.log(`project   ${project.name}  (${projectId})`);
  console.log(`scope     ${project.gender}/${project.classYear}/${project.department}`);
  console.log(`document  ${KIND_LABEL[kind]} — ${doc?.fileName ?? "?"}`);
  console.log(`status    ${doc?.status}${doc?.mirrorRejected ? " (archive.org refused these bytes)" : ""}`);
  console.log(`doi       ${doc?.doi || "—"}`);
  console.log(`staged    ${doc?.r2Key || "—"}\n`);

  const verdict = classifyForRepair(doc, force);
  if (!verdict.ok) die(verdict.reason);
  const r2Key = doc!.r2Key!;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "repair-mirror-"));
  const original = path.join(tmp, "original.pdf");
  const repaired = path.join(tmp, "repaired.pdf");

  try {
    // [2] ----------------------------------------------------------------
    console.log(`[1/4] downloading ${r2Key}`);
    const got = await r2Client().send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: r2Key }));
    if (!got.Body) die("the staged object has no body");
    fs.writeFileSync(original, Buffer.from(await got.Body.transformToByteArray()));
    const before = facts(original);
    console.log(`      ${mb(before.bytes)}, ${before.pages} pages`);

    // [3] ----------------------------------------------------------------
    if (pdfArg) {
      if (!fs.existsSync(pdfArg)) die(`--pdf file not found: ${pdfArg}`);
      fs.copyFileSync(pdfArg, repaired);
      console.log(`[2/4] using the supplied file ${pdfArg} (no Ghostscript run)`);
    } else {
      console.log("[2/4] re-exporting with Ghostscript");
      try {
        execFileSync("gs", ghostscriptArgs(original, repaired), { stdio: "pipe", timeout: 600_000 });
      } catch (e) {
        die(`Ghostscript failed: ${e instanceof Error ? e.message : e}`);
      }
    }

    // [4] ----------------------------------------------------------------
    const after = facts(repaired);
    console.log(`[3/4] verifying: ${mb(after.bytes)}, ${after.pages} pages`);
    const check = verifyRepair(before, after);
    if (!check.ok) die(check.reason);
    console.log(`      ok — same ${after.pages} pages, ${mb(before.bytes)} -> ${mb(after.bytes)}`);

    // A re-export that changed nothing is not a repair: archive.org will read
    // the identical parse and refuse it again, and the write would burn the
    // document's mirrorRejected flag for a run that cannot succeed.
    if (!pdfArg && fs.readFileSync(original).equals(fs.readFileSync(repaired))) {
      die("Ghostscript produced byte-identical output — archive.org would refuse it again");
    }

    // [5] ----------------------------------------------------------------
    if (!commit) {
      console.log("\n— dry run — nothing written. Re-run with --commit to:");
      console.log(`    overwrite ${r2Key} (${mb(before.bytes)} -> ${mb(after.bytes)})`);
      console.log(`    clear ${kind}.mirrorRejected and resume the archive.org leg`);
      return;
    }

    console.log("[4/4] overwriting the staged object");
    await r2Client().send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: r2Key,
        Body: fs.readFileSync(repaired),
        ContentType: "application/pdf",
      })
    );

    // Order matters: the bytes are in place BEFORE the flag comes off, so the
    // cron can never pick this up while the old file is still there.
    await adminDb
      .collection("projects")
      .doc(projectId)
      .update({
        [`${kind}.sizeBytes`]: after.bytes,
        [`${kind}.mirrorRejected`]: FieldValue.delete(),
        [`${kind}.error`]: "",
        updatedAt: Date.now(),
      });
    console.log("      staged file replaced, mirrorRejected cleared");

    // [6] ----------------------------------------------------------------
    if (noCron) {
      console.log("\n✓ done — skipping the cron trigger (--no-cron). The next scheduled run picks it up.");
      return;
    }
    const site = process.env.SITE_URL || "https://eece-azhar.vercel.app";
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      console.log(`\n✓ written, but CRON_SECRET is not set here — trigger the mirror yourself:`);
      console.log(`    curl -H "Authorization: Bearer <CRON_SECRET>" ${site}/api/cron/publish`);
      return;
    }
    console.log("      triggering the mirror run (this streams the whole file to archive.org)");
    const res = await fetch(`${site}/api/cron/publish`, { headers: { Authorization: `Bearer ${secret}` } });
    const body = await res.text();
    console.log(`      /api/cron/publish -> ${res.status} ${body.slice(0, 300)}`);

    const fresh = (await adminDb.collection("projects").doc(projectId).get()).data() as Project;
    const now = fresh[kind] as ProjectDocument | undefined;
    console.log(`\nstatus    ${now?.status}`);
    console.log(`archive   ${now?.archiveUrl || "— not yet; re-run the cron, one mirror is finished per run"}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
