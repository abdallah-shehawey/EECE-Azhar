import "server-only";

// Keeps Student.graduationProject (lib/schema.ts) in sync with a project's
// team — the denormalization that lets a profile page render its GP tab off
// one Firestore read (Rewrite-architecture-plan.md §10 acceptance). Called
// by every route that can change a project's team, name, category or icon.
import { adminDb } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import type { ProjectTeamMember } from "@/lib/schema";

export async function syncTeamDenormalization(params: {
  projectId: string;
  name: string;
  category: string;
  icon?: string;
  previousTeam: ProjectTeamMember[];
  nextTeam: ProjectTeamMember[];
}): Promise<void> {
  const { projectId, name, category, icon, previousTeam, nextTeam } = params;
  const prevIds = new Set(previousTeam.map((m) => m.studentId));
  const nextIds = new Set(nextTeam.map((m) => m.studentId));
  if (prevIds.size === 0 && nextIds.size === 0) return;

  const batch = adminDb.batch();
  for (const id of nextIds) {
    batch.update(adminDb.collection("students").doc(id), {
      graduationProject: { id: projectId, name, category, icon: icon ?? null },
      updatedAt: Date.now(),
    });
  }
  for (const id of prevIds) {
    if (!nextIds.has(id)) {
      batch.update(adminDb.collection("students").doc(id), {
        graduationProject: FieldValue.delete(),
        updatedAt: Date.now(),
      });
    }
  }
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
