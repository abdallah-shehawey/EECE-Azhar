import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { syncTeamDenormalization, resolveMemberUids } from "@/lib/projects/team-sync.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import {
  SelfServeError,
  assertNoExistingProject,
  cohortOf,
  requireSelfServeStudent,
  sameCohort,
} from "@/lib/projects/self-serve.server";
import type { Project, ProjectTeamMember } from "@/lib/schema";

/**
 * "Add me to this project" — the self-service half of team membership, open
 * only while settings/site.autoApprove is on.
 *
 * Note what is NOT in the request body: no name, no student id, no role. The
 * caller names a project and nothing else; everything about WHO joins comes
 * from the verified token via their own claimed card. That is what makes this
 * safe to expose to every signed-in student — the worst a hand-built request
 * can do is add the caller to a project they were already allowed to join.
 *
 * They join as a plain member, never the leader: the leader is a claim about
 * an existing team, and the team can hand it over from the editor afterwards.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;

  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  try {
    const actor = await requireSelfServeStudent(user);

    if (!(await rateLimit(`projectJoin_${user.uid}`, 10, 60 * 60 * 1000))) {
      return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
    }

    const ref = adminDb.collection("projects").doc(projectId);
    const snap = await ref.get();
    if (!snap.exists) throw new SelfServeError(404, "That project doesn't exist any more.");
    const project = snap.data() as Project;

    const existingTeam: ProjectTeamMember[] = project.team ?? [];
    // Already on it — answer success rather than an error. A double-tap on the
    // Join button, or a retry after a timeout the write actually survived,
    // should land the student in the editor, not on a scary message.
    if (existingTeam.some((m) => m.studentId === actor.studentId)) {
      return NextResponse.json({ success: true, projectId, alreadyMember: true });
    }

    await assertNoExistingProject(actor);

    // Faculty-scope-spec.md §5 — a team is one campus, one department, one
    // class year. The picker only ever offers in-cohort projects; this is what
    // makes that true rather than merely displayed.
    if (!sameCohort(cohortOf(project), cohortOf(actor.student))) {
      throw new SelfServeError(400, "That project belongs to a different cohort, so you can't join it.");
    }

    const nextTeam: ProjectTeamMember[] = [
      ...existingTeam,
      {
        studentId: actor.studentId,
        name: actor.student.name,
        leader: false,
        ...(actor.student.ownerUid ? { uid: actor.student.ownerUid } : {}),
      },
    ];
    const memberUids = await resolveMemberUids(nextTeam);
    const now = Date.now();

    await ref.update({
      team: nextTeam,
      memberUids,
      memberStudentIds: nextTeam.map((m) => m.studentId),
      updatedAt: now,
    });

    // Stamps students/{id}.graduationProject so their profile's project tab
    // renders off the same read that fetched the card.
    await syncTeamDenormalization({
      projectId,
      name: project.name,
      category: project.category,
      previousTeam: existingTeam,
      nextTeam,
    });

    const scope = { gender: project.gender, classYear: project.classYear, department: project.department };
    await markDirty(scope);
    // memberUids is what the published shard carries and what the UI reads to
    // decide whether to draw "Edit project". Queued-only, that unlocks on the
    // next cron run — once a day on Hobby — so the student who just joined
    // would look at their own project with no way in.
    const published = await publishScopeInline(scope);

    await appendProjectAudit({
      projectId,
      actor: await resolveActor(user, false),
      action: "member-add",
      changes: [{ field: "Team", from: "", to: `${actor.student.name} joined` }],
    });

    return NextResponse.json({ success: true, projectId, published });
  } catch (err) {
    if (err instanceof SelfServeError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
