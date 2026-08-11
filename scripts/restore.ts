/**
 * Put the database back from a dump taken by scripts/backup.ts or
 * /api/cron/backup.
 *
 * A backup nobody has ever restored is not a backup — it is a file. Run the
 * drill described in SECURITY.md against the emulator at least once a term, so
 * that the day this script runs in anger is not the day it runs for the first
 * time.
 *
 *   npx tsx scripts/restore.ts <dump.json>
 *       Dry run. Prints exactly what WOULD be written. Never touches anything.
 *
 *   npx tsx scripts/restore.ts <dump.json> --commit
 *       Restores only documents that NO LONGER EXIST. This is the wipe case,
 *       and it is the default because it cannot clobber a legitimate edit made
 *       after the dump was taken.
 *
 *   npx tsx scripts/restore.ts <dump.json> --commit --overwrite
 *       Also rewinds documents that still exist to their dumped state. This
 *       DISCARDS every change made since the dump. Use it when the damage is
 *       corruption rather than deletion.
 *
 *   --collections=students,profiles     restrict to some paths
 *   --skip-safety-backup                don't dump the current state first
 */
import fs from "node:fs";
import path from "node:path";
import { adminDb } from "./lib/firebase-admin";
import { scriptEnv } from "./lib/env";
import { buildBackup, decodeValue, type BackupFile } from "../lib/backup/dump";

interface Plan {
  /** In the dump, gone from the database — the wipe case. */
  create: { path: string; id: string; data: Record<string, unknown> }[];
  /** In both — restorable only under --overwrite, which discards later edits. */
  overwrite: { path: string; id: string; data: Record<string, unknown> }[];
}

async function buildPlan(backup: BackupFile, only: string[] | null): Promise<Plan> {
  const plan: Plan = { create: [], overwrite: [] };

  for (const [collectionPath, docs] of Object.entries(backup.collections)) {
    // A filter matches a root collection and everything nested under it, so
    // `--collections=projectAudit` also brings back the entries subcollections.
    if (only && !only.some((c) => collectionPath === c || collectionPath.startsWith(`${c}/`))) continue;

    for (const [id, raw] of Object.entries(docs)) {
      const data = decodeValue(raw, adminDb) as Record<string, unknown>;
      const exists = (await adminDb.collection(collectionPath).doc(id).get()).exists;
      if (exists) {
        plan.overwrite.push({ path: collectionPath, id, data });
      } else {
        plan.create.push({ path: collectionPath, id, data });
      }
    }
  }

  return plan;
}

async function writeDocs(docs: Plan["create"]): Promise<void> {
  // Firestore caps a batch at 500 writes.
  for (let i = 0; i < docs.length; i += 400) {
    const batch = adminDb.batch();
    for (const doc of docs.slice(i, i + 400)) {
      batch.set(adminDb.collection(doc.path).doc(doc.id), doc.data);
    }
    await batch.commit();
    console.log(`  … ${Math.min(i + 400, docs.length)}/${docs.length}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("Usage: npx tsx scripts/restore.ts <dump.json> [--commit] [--overwrite]");
    process.exit(1);
  }

  const commit = args.includes("--commit");
  const overwrite = args.includes("--overwrite");
  const skipSafety = args.includes("--skip-safety-backup");
  const onlyArg = args.find((a) => a.startsWith("--collections="));
  const only = onlyArg ? onlyArg.slice("--collections=".length).split(",").map((s) => s.trim()) : null;

  const backup = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")) as BackupFile;
  if (backup.version !== 1) {
    console.error(`Unsupported dump version: ${backup.version}`);
    process.exit(1);
  }

  console.log(`Dump taken:   ${backup.takenAt}`);
  console.log(`Dump project: ${backup.projectId || "(unrecorded)"}`);
  console.log(`Target:       ${scriptEnv.firebaseAdmin.projectId}${scriptEnv.useFirebaseEmulator ? " (EMULATOR)" : ""}`);
  if (backup.projectId && backup.projectId !== scriptEnv.firebaseAdmin.projectId) {
    // Restoring one project's data into another is never a recovery; it is an
    // accident with a very long tail. Stop rather than warn.
    console.error("\nRefusing to restore: the dump belongs to a DIFFERENT Firebase project.");
    process.exit(1);
  }
  console.log("");

  const plan = await buildPlan(backup, only);

  console.log(`Missing documents the dump can restore: ${plan.create.length}`);
  console.log(`Documents that still exist:             ${plan.overwrite.length}${overwrite ? " (will be REWOUND)" : " (left alone)"}`);

  const byCollection = new Map<string, number>();
  for (const doc of plan.create) byCollection.set(doc.path, (byCollection.get(doc.path) ?? 0) + 1);
  if (byCollection.size) {
    console.log("\nWould restore:");
    for (const [collection, count] of byCollection) console.log(`  ${collection.padEnd(38)} ${count}`);
  }

  if (!commit) {
    console.log("\nDRY RUN — nothing written. Re-run with --commit to apply.");
    return;
  }

  // The restore itself is a write, and a wrong --overwrite is as destructive
  // as the incident it is answering. Capture where we are first.
  if (!skipSafety) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const safetyPath = path.join(__dirname, "backup", "dumps", `pre-restore-${stamp}.json`);
    console.log(`\nTaking a safety dump of the CURRENT state first…`);
    const current = await buildBackup(adminDb, scriptEnv.firebaseAdmin.projectId);
    fs.mkdirSync(path.dirname(safetyPath), { recursive: true });
    fs.writeFileSync(safetyPath, JSON.stringify(current, null, 2));
    console.log(`  ${current.totalDocs} documents → ${safetyPath}`);
  }

  console.log(`\nRestoring ${plan.create.length} missing document(s)…`);
  await writeDocs(plan.create);

  if (overwrite && plan.overwrite.length) {
    console.log(`\nRewinding ${plan.overwrite.length} existing document(s)…`);
    await writeDocs(plan.overwrite);
  }

  console.log("\nDone.");
  console.log("Now run `npm run publish:all` — Firestore is the source of truth, but the");
  console.log("public site reads the R2 projection, which is still showing the damaged state.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
