import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import { resolveMemberUids } from "@/lib/projects/team-sync.server";
import { releaseUsernames } from "@/lib/students/username.server";
import type { Project, ProjectTeamMember, Student } from "@/lib/schema";

/**
 * Delete a student card — and everything that pointed at it.
 *
 * This used to be three unguarded client writes in public/portal.js
 * (adminDeleteStudent): delete profiles/{ownerUid}, delete students/{id},
 * republish. What it never did was take the person off the graduation project
 * teams they were on, and that left the site in a state nothing could repair
 * on its own:
 *
 *   - The project kept a dead studentId in `team` and `memberStudentIds`, so
 *     the public card went on drawing a member who is not on the yearbook,
 *     with no photo and a profile link to nowhere.
 *   - Worse, every LATER write to that project failed. syncTeamDenormalization
 *     batches an update() onto each member's card, update() on a missing
 *     document is NOT_FOUND, and one failure fails the whole batch — so the
 *     team simply could not edit their own project any more. (That crash is
 *     also defended at the other end now, in team-sync.server.ts, because a
 *     team must never be blocked by someone else's deletion. This route is
 *     what stops the state arising in the first place.)
 *
 * Doing it server-side also means the team-membership rewrite and the delete
 * are decided from the STORED documents rather than from an R2 shard card the
 * browser happened to be rendering.
 */
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const { studentId } = (await request.json().catch(() => ({}))) as { studentId?: string };
  if (!studentId) return NextResponse.json({ error: "Missing studentId" }, { status: 400 });

  const ref = adminDb.collection("students").doc(studentId);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "That card no longer exists" }, { status: 404 });
  const student = snap.data() as Student;

  // Every project this person is on. `memberStudentIds` is the indexed mirror
  // of `team` that exists for exactly this kind of question.
  const projectSnap = await adminDb
    .collection("projects")
    .where("memberStudentIds", "array-contains", studentId)
    .get();

  const actor = await resolveActor(admin, true);
  const touchedProjects: { id: string; name: string; teamLeft: number }[] = [];
  const scopes = [{ gender: student.gender, classYear: student.classYear, department: student.department }];

  for (const doc of projectSnap.docs) {
    const project = doc.data() as Project;
    const previousTeam: ProjectTeamMember[] = project.team ?? [];
    const nextTeam = previousTeam.filter((m) => m.studentId !== studentId);

    // If they held the leadership, it passes to whoever remains — a team with
    // members but no leader renders no star anywhere and cannot be repaired
    // from the editor, which only ever MOVES the marker.
    if (previousTeam.some((m) => m.studentId === studentId && m.leader) && nextTeam.length) {
      nextTeam[0] = { ...nextTeam[0], leader: true };
    }

    await doc.ref.update({
      team: nextTeam,
      memberUids: await resolveMemberUids(nextTeam),
      memberStudentIds: nextTeam.map((m) => m.studentId),
      updatedAt: Date.now(),
    });

    await appendProjectAudit({
      projectId: doc.id,
      actor,
      action: "member-remove",
      changes: [{ field: "Team", from: student.name, to: `${student.name} — card deleted` }],
    });

    touchedProjects.push({ id: doc.id, name: project.name, teamLeft: nextTeam.length });
    scopes.push({ gender: project.gender, classYear: project.classYear, department: project.department });
  }

  // The card and the account pointer go last: while they existed, everything
  // above could still be re-read and re-run if it failed halfway.
  // Every handle this card holds — its current one plus any alias it kept from
  // an earlier rename — goes back to the pool. Aliases exist to stop a shared
  // profile link resolving to the wrong person; once there is no profile left
  // behind the link, holding the name serves nobody.
  await releaseUsernames(studentId);

  const batch = adminDb.batch();
  if (student.ownerUid) batch.delete(adminDb.collection("profiles").doc(student.ownerUid));
  batch.delete(ref);
  await batch.commit();

  // Republish every cohort touched — the student's own, plus any project that
  // lost a member (a project can sit in a different cohort from a member an
  // admin added across scopes).
  const unique = new Map(scopes.map((s) => [`${s.gender}|${s.classYear}|${s.department}`, s]));
  for (const scope of unique.values()) {
    if (!scope.gender || !scope.classYear || !scope.department) continue;
    await markDirty(scope);
    await publishScopeInline(scope);
  }

  return NextResponse.json({
    success: true,
    studentId,
    name: student.name,
    projectsUpdated: touchedProjects,
    // The admin needs to hear about this one: an empty team is a project no
    // student can open the editor on again.
    emptiedProjects: touchedProjects.filter((p) => p.teamLeft === 0).map((p) => p.name),
  });
}
