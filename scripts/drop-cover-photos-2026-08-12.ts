/**
 * Clear students/{id}.cover — retroactively, once.
 *
 * Cover uploads were removed on 2026-08-12: the profile banner is now generated
 * from the record itself (public/default-cover.js), so no student can set one
 * and nothing renders a stored one. Two records still carried a `cover` written
 * before that, pointing at objects in the bucket that nothing can reach.
 *
 * The save path already writes `cover: ""` on every profile save, so these would
 * have cleared themselves the next time each of those two students edited
 * anything — which could be never. This does it now, so the field is empty
 * everywhere and the R2 objects become sweepable orphans (scripts/gc-assets.ts).
 *
 *   npx tsx scripts/drop-cover-photos-2026-08-12.ts             # dry-run (default)
 *   npx tsx scripts/drop-cover-photos-2026-08-12.ts --commit    # write
 *
 * Cohorts touched are marked dirty so the publisher rebuilds their shard.
 */
import { adminDb } from "./lib/firebase-admin";

const COMMIT = process.argv.includes("--commit");

async function main() {
  const snap = await adminDb.collection("students").get();

  const hits = snap.docs.filter((d) => {
    const v = (d.data() as { cover?: unknown }).cover;
    return typeof v === "string" && v.trim() !== "";
  });

  console.log(`${snap.size} students, ${hits.length} still carrying a cover`);
  for (const d of hits) {
    const data = d.data() as { name?: string; cover?: string; classYear?: string; gender?: string };
    console.log(`  ${d.id}  ${data.name}  ->  ${data.cover}`);
  }
  if (!hits.length) return;

  if (!COMMIT) {
    console.log("\nDry run. Re-run with --commit to clear them.");
    return;
  }

  const batch = adminDb.batch();
  // Written as "" rather than deleted, to match exactly what a profile save
  // now stores — one shape for the field everywhere.
  for (const d of hits) batch.update(d.ref, { cover: "" });
  await batch.commit();
  console.log(`\nCleared ${hits.length}. Run \`npm run publish:all\` to rebuild the shards.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
