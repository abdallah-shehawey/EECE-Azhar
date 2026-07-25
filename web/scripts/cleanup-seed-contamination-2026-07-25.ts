/**
 * One-time incident cleanup — 2026-07-25.
 *
 * `npm run seed` ran against production Firestore instead of the emulator
 * (root cause: ESM import hoisting defeated the inline env-forcing seed.ts
 * used to do — fixed by scripts/lib/force-emulator-env.ts). This wrote 42
 * fixture students and 14 "Sample Project N" fixture projects into the real
 * eece-azhar-6f18d project, discovered during the Phase 9 cutover spot-check
 * in Rewrite-architecture-plan.md §9.1.
 *
 * This script:
 *   1. Backs up every doc it is about to touch to scripts/backup/<ts>/.
 *   2. Deletes the 42 fixture students (shape signature: no photo/email/
 *      social/ownerUid — real migrated students always have at least one).
 *   3. Deletes the 14 fixture projects (description === "Seeded fixture project.").
 *   4. Patches the 2 real migrated projects that came from RTDB without a
 *      `name` field at all (Digital_OmarAhmed, Network_MohamedSaeed — the
 *      old site never had one either; see script.js:3334, which renders no
 *      heading at all when project.name is falsy) with a real name.
 *
 *   npx tsx scripts/cleanup-seed-contamination-2026-07-25.ts              # dry-run
 *   npx tsx scripts/cleanup-seed-contamination-2026-07-25.ts --commit
 */
import fs from "node:fs";
import path from "node:path";
import { adminDb } from "./lib/firebase-admin";

const COMMIT = process.argv.includes("--commit");

const FIXTURE_STUDENT_SHAPE =
  "claimed,classYear,createdAt,department,gender,name,slug,sortOrder,tracks,updatedAt";

const NAME_FIXES: Record<string, string> = {
  "2FQYYEd6sXBDl6HmSrIa": "Digital IC Design — Omar Ahmed's Team",
  vDS9bLoNMi61i1B9X44N: "Networking — Mohamed Saeed's Team",
};

async function main() {
  const backupDir = path.join(
    __dirname,
    "backup",
    `cleanup-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );

  const studentsSnap = await adminDb.collection("students").get();
  const fixtureStudents = studentsSnap.docs.filter(
    (d) => Object.keys(d.data()).sort().join(",") === FIXTURE_STUDENT_SHAPE,
  );

  const projectsSnap = await adminDb.collection("projects").get();
  const fixtureProjects = projectsSnap.docs.filter(
    (d) => d.data().description === "Seeded fixture project.",
  );
  const nameFixDocs = projectsSnap.docs.filter((d) => d.id in NAME_FIXES);

  console.log(`Fixture students to delete: ${fixtureStudents.length}`);
  console.log(`Fixture projects to delete: ${fixtureProjects.length}`);
  console.log(`Real projects to patch with a name: ${nameFixDocs.length}`);

  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(
    path.join(backupDir, "students-deleted.json"),
    JSON.stringify(
      Object.fromEntries(fixtureStudents.map((d) => [d.id, d.data()])),
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(backupDir, "projects-deleted.json"),
    JSON.stringify(
      Object.fromEntries(fixtureProjects.map((d) => [d.id, d.data()])),
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(backupDir, "projects-patched-before.json"),
    JSON.stringify(
      Object.fromEntries(nameFixDocs.map((d) => [d.id, d.data()])),
      null,
      2,
    ),
  );
  console.log(`Backed up to ${backupDir}`);

  const realStudentCount = studentsSnap.size - fixtureStudents.length;
  const realProjectCount = projectsSnap.size - fixtureProjects.length;
  console.log(
    `After cleanup: ${realStudentCount} real students, ${realProjectCount} real projects.`,
  );

  if (!COMMIT) {
    console.log("\nDry run only. Re-run with --commit to apply.");
    return;
  }

  let batch = adminDb.batch();
  let ops = 0;
  const flush = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = adminDb.batch();
    ops = 0;
  };

  for (const d of fixtureStudents) {
    batch.delete(d.ref);
    ops++;
    if (ops >= 450) await flush();
  }
  for (const d of fixtureProjects) {
    batch.delete(d.ref);
    ops++;
    if (ops >= 450) await flush();
  }
  for (const d of nameFixDocs) {
    batch.update(d.ref, { name: NAME_FIXES[d.id] });
    ops++;
    if (ops >= 450) await flush();
  }
  await flush();

  console.log("Committed.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
