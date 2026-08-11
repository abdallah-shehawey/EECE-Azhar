/**
 * Take a backup by hand: `npm run backup`.
 *
 * The nightly one runs itself (.github/workflows/backup.yml → /api/cron/backup
 * → a private repo). This is the copy you take BEFORE doing something
 * frightening — a migration with --commit, a bulk delete, a schema change —
 * and it lands on your own disk, where no credential the site holds can reach
 * it.
 *
 *   npm run backup                     → scripts/backup/dumps/<timestamp>.json
 *   npm run backup -- --out=/tmp/x.json
 *   npm run backup -- --no-assets      → skip the R2 inventory (faster)
 */
import fs from "node:fs";
import path from "node:path";
import { adminDb } from "./lib/firebase-admin";
import { r2Client, R2_BUCKET } from "./lib/r2";
import { scriptEnv } from "./lib/env";
import { buildBackup } from "../lib/backup/dump";
import { listAllObjects, type AssetInventory } from "../lib/backup/assets";

async function main() {
  const args = process.argv.slice(2);
  const outArg = args.find((a) => a.startsWith("--out="));
  const withAssets = !args.includes("--no-assets");

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = outArg
    ? path.resolve(outArg.slice("--out=".length))
    : path.join(__dirname, "backup", "dumps", `${stamp}.json`);

  console.log(`Dumping Firestore (${scriptEnv.firebaseAdmin.projectId})…`);
  const backup = await buildBackup(adminDb, scriptEnv.firebaseAdmin.projectId);

  let assets: AssetInventory | null = null;
  if (withAssets) {
    try {
      console.log("Listing R2 objects…");
      assets = await listAllObjects(r2Client(), R2_BUCKET, scriptEnv.r2PublicBase);
    } catch (err) {
      // Same call as the route: the database dump is the part that matters,
      // and R2 being unreachable must not lose it.
      console.warn(`R2 inventory failed (continuing): ${(err as Error).message}`);
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ...backup, assets, assetsError: null }, null, 2));

  console.log("");
  for (const [collection, count] of Object.entries(backup.counts)) {
    console.log(`  ${collection.padEnd(38)} ${String(count).padStart(5)}`);
  }
  console.log(`\n${backup.totalDocs} documents → ${outPath}`);
  if (assets) console.log(`${assets.count} R2 objects inventoried (${(assets.totalBytes / 1e6).toFixed(1)} MB)`);
  if (backup.totalDocs === 0) {
    // A zero-document dump is either an empty database or credentials pointed
    // somewhere unexpected. Either way it must not pass for a good backup.
    console.error("\nWARNING: the dump is EMPTY. Check which project these credentials point at.");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
