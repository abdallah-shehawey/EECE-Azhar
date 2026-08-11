/**
 * Sweep R2 objects that nothing in the database points at any more.
 *
 *   npm run gc:assets                      # dry run — prints, deletes nothing
 *   npm run gc:assets -- --commit          # download a copy, then delete
 *   npm run gc:assets -- --min-age-days=30 # be even more cautious
 *
 * Why this exists at all: the client already deletes a photo it replaces
 * (portal.js / script.js), but that only covers the save that succeeds. An
 * upload happens BEFORE the save that records its key, so a save that fails
 * validation, a double-clicked button, or a closed tab each strand an object
 * that nothing will ever refer to and nothing will ever remove. Measured on
 * production: 25 such objects, 1.7 MB, 42% of the image bytes in the bucket.
 * No amount of "remember to delete it" logic catches a tab that closed.
 *
 * The safety rules live in lib/backup/orphans.ts with unit tests. This file is
 * the part that talks to the network, and it adds three more guards of its own:
 *
 *  1. It refuses to run if the database read comes back empty. An empty
 *     reference set makes EVERY object look like an orphan, which is the one
 *     way this script could delete the whole bucket.
 *  2. It downloads every object into scripts/backup/ before deleting it, so a
 *     mistake is recoverable from the local disk without waiting on the
 *     nightly backup.
 *  3. It prints what it is KEEPING and why, not just what it is removing.
 */
import fs from "node:fs";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { adminDb } from "./lib/firebase-admin";
import { r2Client, R2_BUCKET } from "./lib/r2";
import { scriptEnv } from "./lib/env";
import { buildBackup } from "../lib/backup/dump";
import { listAllObjects } from "../lib/backup/assets";
import {
  collectReferences,
  collectStrings,
  decideSweep,
  isGenerated,
  DEFAULT_MIN_AGE_DAYS,
} from "../lib/backup/orphans";

function mb(bytes: number): string {
  return `${(bytes / 1e6).toFixed(2)} MB`;
}

async function main() {
  const args = process.argv.slice(2);
  const commit = args.includes("--commit");
  const ageArg = args.find((a) => a.startsWith("--min-age-days="));
  const minAgeDays = ageArg ? Number(ageArg.slice("--min-age-days=".length)) : DEFAULT_MIN_AGE_DAYS;
  if (!Number.isFinite(minAgeDays) || minAgeDays < 1) {
    console.error("--min-age-days must be a number >= 1");
    process.exit(1);
  }

  console.log(`Reading ${scriptEnv.firebaseAdmin.projectId}…`);
  const db = await buildBackup(adminDb, scriptEnv.firebaseAdmin.projectId);

  // Guard 1. Without references, everything is an orphan.
  if (db.totalDocs === 0) {
    console.error(
      "\nRefusing to sweep: the database read returned NO documents.\n" +
        "With no references to check against, every object in the bucket would look\n" +
        "unused. Check the credentials and which project they point at."
    );
    process.exit(1);
  }

  const refs = collectReferences(db.collections);
  console.log(`  ${db.totalDocs} documents, ${refs.size} distinct strings to check against`);

  console.log(`Listing ${R2_BUCKET}…`);
  const inventory = await listAllObjects(r2Client(), R2_BUCKET, scriptEnv.r2PublicBase);

  // Firestore is the source of truth, but it is NOT what the public site
  // renders — the browser reads the published shards on R2, and those are only
  // rebuilt when something publishes them. So a shard can still be pointing at
  // a photo Firestore has already moved on from, and deleting that object
  // would blank a face on the live site until the next publish ran.
  //
  // Whether that gap is open right now is a matter of timing, which is not
  // something to rely on: the shards are read too, and everything they mention
  // counts as referenced. (Checked by hand the first time this ran — none of
  // the 25 candidates appeared in a shard — but the check belongs here, not in
  // someone's memory of one afternoon.)
  const generatedKeys = inventory.objects.filter((o) => isGenerated(o.key)).map((o) => o.key);
  if (generatedKeys.length && inventory.publicBase) {
    let scanned = 0;
    for (const key of generatedKeys) {
      try {
        const res = await fetch(`${inventory.publicBase}/${key}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        collectStrings(await res.json(), refs);
        scanned++;
      } catch (err) {
        // A shard we cannot read is a shard whose references we cannot rule
        // out. Stop rather than sweep half-informed.
        console.error(`\nRefusing to sweep: could not read ${key} (${(err as Error).message}).`);
        console.error("Its contents might reference an object this run would delete.");
        process.exit(1);
      }
    }
    console.log(`  ${scanned} published shard(s) also scanned → ${refs.size} strings total`);
  }

  if (!inventory.complete) {
    console.error("\nRefusing to sweep: the bucket listing was truncated, so some");
    console.error("references may not have been seen.");
    process.exit(1);
  }
  console.log(`  ${inventory.count} objects, ${mb(inventory.totalBytes)}\n`);

  const { orphans, referenced, tooRecent, generated } = decideSweep(
    inventory.objects,
    refs,
    minAgeDays
  );

  console.log(`KEEPING:`);
  console.log(`  ${String(referenced.length).padStart(4)} referenced by a record   ${mb(referenced.reduce((s, o) => s + o.size, 0))}`);
  console.log(`  ${String(generated.length).padStart(4)} generated by the site     ${mb(generated.reduce((s, o) => s + o.size, 0))}`);
  console.log(`  ${String(tooRecent.length).padStart(4)} newer than ${minAgeDays} days        ${mb(tooRecent.reduce((s, o) => s + o.size, 0))}`);
  for (const o of tooRecent) console.log(`         ${o.modified.slice(0, 10)}  ${o.key}`);

  console.log(`\nUNREFERENCED and older than ${minAgeDays} days — ${orphans.length} object(s), ${mb(orphans.reduce((s, o) => s + o.size, 0))}:`);
  for (const o of orphans.sort((a, b) => a.modified.localeCompare(b.modified))) {
    console.log(`  ${o.modified.slice(0, 10)}  ${String(Math.round(o.size / 1024)).padStart(5)} KB  ${o.key}`);
  }

  if (!orphans.length) {
    console.log("\nNothing to sweep.");
    return;
  }

  if (!commit) {
    console.log("\nDRY RUN — nothing deleted. Re-run with --commit to apply.");
    return;
  }

  // Guard 2. A local copy before anything is destroyed.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const saveDir = path.join(__dirname, "backup", `swept-${stamp}`);
  console.log(`\nSaving a copy of each object to ${saveDir} first…`);
  const client = r2Client();
  for (const o of orphans) {
    const body = await client.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: o.key }));
    const bytes = Buffer.from(await body.Body!.transformToByteArray());
    const dest = path.join(saveDir, o.key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
  }
  console.log(`  ${orphans.length} object(s) saved.`);

  console.log("Deleting…");
  let done = 0;
  for (const o of orphans) {
    await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: o.key }));
    done++;
  }
  console.log(`\nDeleted ${done} object(s), ${mb(orphans.reduce((s, o) => s + o.size, 0))} freed.`);
  console.log(`Recoverable from ${saveDir} (npm run restore:assets -- <dir> --commit),`);
  console.log("and from the nightly backup repo's assets/ folder.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
