/**
 * Repair the membership denormalizations on every project doc.
 *
 * Three fields have to agree for a graduation project to show up (and be
 * editable) on its members' own profiles:
 *
 *   - project.memberStudentIds — the array /api/projects/sync-membership
 *     queries with `array-contains` when a freshly-claimed account asks to be
 *     stamped into its project. Projects written before that field existed
 *     don't have it, so the self-heal silently found nothing and every member
 *     who claimed their card AFTER the project was created stayed unlinked.
 *   - project.team[].uid — the claimed account behind each team entry.
 *   - project.memberUids — derived from each member's student.ownerUid; it is
 *     what firestore.rules checks on a project write, i.e. who may edit.
 *
 * It also rebuilds Student.graduationProject (the pointer lib/data/detail.server
 * reads), dropping stale pointers left behind by deleted projects.
 *
 * Idempotent and additive: it never removes a team member and never invents a
 * uid — a member who hasn't signed in yet simply stays out of memberUids until
 * they do. Run `npm run publish:all` afterwards to push the rebuilt cards to
 * R2 (or pass --publish to do it here).
 *
 *   npx tsx scripts/backfill-project-membership.ts [--dry-run] [--publish]
 */
import { adminDb } from "./lib/firebase-admin";
import { FieldValue } from "firebase-admin/firestore";
import { r2Client, R2_BUCKET } from "./lib/r2";
import { runPublish } from "../lib/publish/build";
import type { Project, ProjectTeamMember, Student } from "../lib/schema";

const dryRun = process.argv.includes("--dry-run");
const publish = process.argv.includes("--publish");

async function main() {
  const [projectSnap, studentSnap] = await Promise.all([
    adminDb.collection("projects").get(),
    adminDb.collection("students").get(),
  ]);

  const students = new Map(studentSnap.docs.map((d) => [d.id, d.data() as Student]));
  console.log(`${projectSnap.size} project(s), ${studentSnap.size} student(s)\n`);

  // studentId -> the project pointer its doc should carry.
  const wantPointer = new Map<string, { id: string; name: string; category: string; icon: string | null }>();
  let projectsChanged = 0;

  for (const doc of projectSnap.docs) {
    const project = doc.data() as Project;
    const team = project.team ?? [];

    const nextTeam: ProjectTeamMember[] = team.map((m) => {
      const ownerUid = m.studentId ? students.get(m.studentId)?.ownerUid : undefined;
      // Only ever ADD a uid. An entry whose stored uid disagrees with the card's
      // current owner is left alone: that's a claim/transfer question for a
      // human, not something a backfill should decide.
      return ownerUid && !m.uid ? { ...m, uid: ownerUid } : m;
    });

    const memberStudentIds = nextTeam.map((m) => m.studentId).filter(Boolean);
    const memberUids: Record<string, true> = {};
    for (const m of nextTeam) {
      const ownerUid = m.studentId ? students.get(m.studentId)?.ownerUid : undefined;
      if (ownerUid) memberUids[ownerUid] = true;
    }

    for (const id of memberStudentIds) {
      wantPointer.set(id, {
        id: doc.id,
        name: project.name ?? "",
        category: project.category ?? "",
        icon: project.icon ?? null,
      });
    }

    const uidsAdded = nextTeam.filter((m, i) => m.uid && !team[i]?.uid).map((m) => m.name);
    const memberUidsChanged =
      JSON.stringify(Object.keys(project.memberUids ?? {}).sort()) !==
      JSON.stringify(Object.keys(memberUids).sort());
    const idsChanged =
      JSON.stringify(project.memberStudentIds ?? null) !== JSON.stringify(memberStudentIds);

    if (!uidsAdded.length && !memberUidsChanged && !idsChanged) {
      console.log(`= ${project.name} — already consistent`);
      continue;
    }

    projectsChanged++;
    console.log(`~ ${project.name}`);
    if (idsChanged) console.log(`    memberStudentIds: ${project.memberStudentIds ? "stale" : "MISSING"} → ${memberStudentIds.length} id(s)`);
    if (uidsAdded.length) console.log(`    team uid stamped: ${uidsAdded.join(", ")}`);
    if (memberUidsChanged) console.log(`    memberUids: ${Object.keys(project.memberUids ?? {}).length} → ${Object.keys(memberUids).length}`);

    if (!dryRun) {
      await doc.ref.update({
        team: nextTeam,
        memberStudentIds,
        memberUids,
        updatedAt: Date.now(),
      });
    }
  }

  // Student.graduationProject: set it for every current member, and clear the
  // ones pointing at a project that no longer lists them (or no longer exists).
  let pointersSet = 0;
  let pointersCleared = 0;
  for (const [id, student] of students) {
    const want = wantPointer.get(id);
    const have = student.graduationProject ?? null;
    if (want) {
      if (have && have.id === want.id && have.name === want.name && have.category === want.category) continue;
      pointersSet++;
      console.log(`+ ${student.name}: graduationProject → ${want.name}`);
      if (!dryRun) await adminDb.collection("students").doc(id).update({ graduationProject: want, updatedAt: Date.now() });
    } else if (have) {
      pointersCleared++;
      console.log(`- ${student.name}: stale graduationProject "${have.name}" (${have.id}) removed`);
      if (!dryRun) {
        await adminDb.collection("students").doc(id).update({
          graduationProject: FieldValue.delete(),
          updatedAt: Date.now(),
        });
      }
    }
  }

  console.log(
    `\n${dryRun ? "[dry run] would change" : "changed"}: ${projectsChanged} project(s), ` +
    `${pointersSet} pointer(s) set, ${pointersCleared} stale pointer(s) cleared`
  );

  if (publish && !dryRun) {
    console.log("\nRepublishing every cohort to R2…");
    const result = await runPublish({ db: adminDb, r2: r2Client(), bucket: R2_BUCKET }, "all");
    console.log(`Published ${result.scopesProcessed.length} scope(s).`);
  } else if (!dryRun) {
    console.log("\nRun `npm run publish:all` to push the rebuilt project cards to R2.");
  }
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exitCode = 1;
});
