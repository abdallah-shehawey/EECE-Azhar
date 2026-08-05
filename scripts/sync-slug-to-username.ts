/**
 * Make every students/{id}.slug equal that student's handle.
 *
 * `slug` used to be derived from the NAME and never moved again, so a student
 * who renamed themselves kept answering on the name they had given up:
 * /profile/{oldHandle} still opened them through the slug branch of
 * findStudentById, which defeats releasing the handle in the first place.
 *
 * The three routes that write a Student now mirror `username` into `slug`
 * (lib/students/identity.server.ts explains the retirement of
 * computeUniqueSlug). This fixes the records written before that.
 *
 * Dry-run by default; pass --commit to write. Safe to re-run.
 */
import { adminDb } from "./lib/firebase-admin";
import type { Student } from "../lib/schema";

const COMMIT = process.argv.includes("--commit");

async function main() {
  const snap = await adminDb.collection("students").get();
  const drift = snap.docs
    .map((d) => ({ id: d.id, ref: d.ref, s: d.data() as Student }))
    .filter((r) => r.s.username && r.s.slug !== r.s.username);

  console.log(`${snap.size} students, ${drift.length} whose slug is not their handle\n`);
  if (!drift.length) {
    console.log("Nothing to do.");
    return;
  }

  // A slug about to be freed may be the string another student is holding as
  // their handle — moving ours off it is exactly right, but say so, because it
  // means the old URL changes owner rather than going dead.
  const handles = new Map<string, string>();
  for (const d of snap.docs) {
    const u = (d.data() as Student).username;
    if (u) handles.set(u, d.id);
  }

  const dirty = new Set<string>();
  for (const r of drift) {
    const freed = r.s.slug;
    const takenBy = freed ? handles.get(freed) : undefined;
    console.log(`  ${r.s.name}`);
    console.log(`    slug  ${freed}  ->  ${r.s.username}`);
    console.log(
      `    /profile/${freed} ` +
        (takenBy && takenBy !== r.id ? "now opens whoever holds that handle" : "stops resolving to anyone")
    );
    dirty.add(JSON.stringify({ gender: r.s.gender, classYear: r.s.classYear, department: r.s.department }));
    if (COMMIT) await r.ref.update({ slug: r.s.username, updatedAt: Date.now() });
  }

  if (COMMIT) {
    // The slug rides on the published StudentCard, so every touched cohort
    // needs its shard rebuilt. Same shape markDirty() writes.
    for (const key of dirty) {
      const scope = JSON.parse(key) as { gender: string; classYear: string; department: string };
      await adminDb
        .collection("publishQueue")
        .doc(`${scope.gender}_${scope.classYear}_${scope.department}`)
        .set({ ...scope, dirtyAt: Date.now() }, { merge: true });
    }
    console.log(`\nUpdated. ${dirty.size} cohort(s) marked dirty — run scripts/publish.ts.`);
  } else {
    console.log("\nDry run — pass --commit to apply.");
  }
}

main().then(() => process.exit(0));
