import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { markDirty } from "@/lib/publish-queue.server";
import { resolveMemberUids } from "@/lib/projects/team-sync.server";
import { adminDb } from "@/lib/firebase/admin";
import type { Project, ProjectTeamMember } from "@/lib/schema";

// Self-heal for a real ordering gap: a project can be created/edited (team
// entries reference students by id/name) before every member has claimed
// their own account, so a member's uid isn't in memberUids yet. The old
// RTDB rules let a freshly-claimed user stamp themselves in directly; the
// Firestore rules ported over don't (updating memberUids requires already
// being a member — see firestore.rules), so this route is the equivalent
// self-heal, done server-side instead of as a client rule loophole. Any
// signed-in user may call it: it only recomputes membership from Firestore
// truth for the ONE project their OWN claimed student record belongs to —
// nothing about the request body is trusted.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const allowed = await rateLimit(`syncMembership_${user.uid}`, 20, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const studentSnap = await adminDb.collection("students").where("ownerUid", "==", user.uid).limit(1).get();
  const studentDoc = studentSnap.docs[0];
  if (!studentDoc) return NextResponse.json({ success: true, updated: false });
  const studentId = studentDoc.id;

  const projectSnap = await adminDb
    .collection("projects")
    .where("memberStudentIds", "array-contains", studentId)
    .limit(1)
    .get();
  const projectDoc = projectSnap.docs[0];
  if (!projectDoc) return NextResponse.json({ success: true, updated: false });

  const project = projectDoc.data() as Project;
  const alreadyMember = project.memberUids?.[user.uid] === true;
  const team = project.team ?? [];
  const entry = team.find((m) => m.studentId === studentId);
  const uidAlreadyOnEntry = entry?.uid === user.uid;
  if (alreadyMember && uidAlreadyOnEntry) return NextResponse.json({ success: true, updated: false });

  const nextTeam: ProjectTeamMember[] = team.map((m) =>
    m.studentId === studentId ? { ...m, uid: user.uid } : m
  );
  const memberUids = await resolveMemberUids(nextTeam);

  await projectDoc.ref.update({
    team: nextTeam,
    memberUids,
    updatedAt: Date.now(),
  });
  await markDirty({ gender: project.gender, classYear: project.classYear, department: project.department });

  return NextResponse.json({ success: true, updated: true });
}
