import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { clearDirtyScopes, markDirty, readDirtyScopes } from "@/lib/publish-queue.server";
import { resolveMemberUids } from "@/lib/projects/team-sync.server";
import { adminDb } from "@/lib/firebase/admin";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { runPublish } from "@/lib/publish/build";
import { scopeKey } from "@/lib/manifest";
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
  if (!studentDoc) return NextResponse.json({ success: true, updated: false, projectId: null });
  const studentId = studentDoc.id;

  const projectSnap = await adminDb
    .collection("projects")
    .where("memberStudentIds", "array-contains", studentId)
    .limit(1)
    .get();
  const projectDoc = projectSnap.docs[0];
  if (!projectDoc) return NextResponse.json({ success: true, updated: false, projectId: null });

  const project = projectDoc.data() as Project;
  const alreadyMember = project.memberUids?.[user.uid] === true;
  const team = project.team ?? [];
  const entry = team.find((m) => m.studentId === studentId);
  const uidAlreadyOnEntry = entry?.uid === user.uid;
  // `projectId` goes back on EVERY answer, including this no-op one: the
  // client uses it as the authoritative "this is the project I may edit",
  // independent of what the published shard currently says about memberUids.
  if (alreadyMember && uidAlreadyOnEntry) {
    return NextResponse.json({ success: true, updated: false, projectId: projectDoc.id });
  }

  const nextTeam: ProjectTeamMember[] = team.map((m) =>
    m.studentId === studentId ? { ...m, uid: user.uid } : m
  );
  const memberUids = await resolveMemberUids(nextTeam);

  await projectDoc.ref.update({
    team: nextTeam,
    memberUids,
    updatedAt: Date.now(),
  });
  const scope = { gender: project.gender, classYear: project.classYear, department: project.department };
  await markDirty(scope);

  // …and then publish that cohort right now, rather than only queueing it.
  //
  // Every other markDirty caller can wait for the debounced publisher, because
  // nothing breaks in the meantime — the change simply appears later. This one
  // is different: memberUids is what the public site reads to decide whether
  // to draw "Edit project", so a stamp that lives only in Firestore leaves the
  // student staring at their own project with no way in until the cron next
  // runs. On Hobby that is once a DAY. It is the single most-reported bug on
  // this site, and it lands on every new student the first time they sign in.
  //
  // Cost is bounded: the early return above means this runs at most once per
  // account, on the one sign-in that actually stamps them. If it throws, the
  // markDirty marker above still stands and the cron picks the cohort up — the
  // membership write has already committed either way, so the request is a
  // success regardless.
  let published = false;
  try {
    const result = await runPublish({ db: adminDb, r2: r2Client(), bucket: R2_BUCKET }, [scope]);
    published = result.scopesProcessed.length > 0;
    if (published) {
      const key = scopeKey(scope);
      const dirty = await readDirtyScopes();
      await clearDirtyScopes(dirty.filter((d) => scopeKey(d.scope) === key).map((d) => d.id));
    }
  } catch (err) {
    console.error("sync-membership: inline publish failed, leaving the cohort dirty for the cron", err);
  }

  return NextResponse.json({ success: true, updated: true, published, projectId: projectDoc.id });
}
