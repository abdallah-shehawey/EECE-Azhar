import "server-only";

// Keeps Student.graduationProject (lib/schema.ts) in sync with a project's
// team — the denormalization that lets a profile page render its GP tab off
// one Firestore read (Rewrite-architecture-plan.md §10 acceptance). Called
// by every route that can change a project's team, name or category.
import { adminDb } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import type { ProjectTeamMember } from "@/lib/schema";

export async function syncTeamDenormalization(params: {
  projectId: string;
  name: string;
  category: string;
  previousTeam: ProjectTeamMember[];
  nextTeam: ProjectTeamMember[];
}): Promise<void> {
  const { projectId, name, category, previousTeam, nextTeam } = params;
  const prevIds = new Set(previousTeam.map((m) => m.studentId));
  const nextIds = new Set(nextTeam.map((m) => m.studentId));
  if (prevIds.size === 0 && nextIds.size === 0) return;

  // Which of these cards still exist. `update()` on a missing document is a
  // NOT_FOUND error, and one failure fails the whole batch — so a single team
  // member whose card an admin deleted made every later write to that project
  // answer 500, and the team could no longer edit their own project at all.
  // (adminDeleteStudent in public/portal.js deletes students/{id} and
  // profiles/{uid}; it does not take the person off the teams they are on, so
  // this state is ordinary rather than exotic.) Skipping them is right in both
  // directions: there is no card left to stamp, and none left to clear.
  const ids = [...new Set([...nextIds, ...prevIds])];
  const snaps = await Promise.all(ids.map((id) => adminDb.collection("students").doc(id).get()));
  const alive = new Set(snaps.filter((s) => s.exists).map((s) => s.id));

  const batch = adminDb.batch();
  let writes = 0;
  for (const id of nextIds) {
    if (!alive.has(id)) continue;
    batch.update(adminDb.collection("students").doc(id), {
      graduationProject: { id: projectId, name, category },
      updatedAt: Date.now(),
    });
    writes++;
  }
  for (const id of prevIds) {
    if (nextIds.has(id) || !alive.has(id)) continue;
    batch.update(adminDb.collection("students").doc(id), {
      graduationProject: FieldValue.delete(),
      updatedAt: Date.now(),
    });
    writes++;
  }
  if (writes === 0) return;
  await batch.commit();
}

/** memberUids is derived from each team member's CURRENT student.ownerUid —
 * a member who hasn't claimed their card yet simply isn't in memberUids
 * until they do, same as the old RTDB behaviour. */
export async function resolveMemberUids(team: ProjectTeamMember[]): Promise<Record<string, true>> {
  const snaps = await Promise.all(team.map((m) => adminDb.collection("students").doc(m.studentId).get()));
  const memberUids: Record<string, true> = {};
  for (const snap of snaps) {
    const ownerUid = snap.exists ? (snap.data()?.ownerUid as string | undefined) : undefined;
    if (ownerUid) memberUids[ownerUid] = true;
  }
  return memberUids;
}
