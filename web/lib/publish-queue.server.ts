import "server-only";

import { adminDb } from "./firebase/admin";
import { scopeKey, type CohortScope } from "./manifest";

const QUEUE_COLLECTION = "publishQueue";

/**
 * Marks one cohort dirty. Rewrite-architecture-plan.md §5.5: this is what
 * every mutation (approve/edit/delete on a student or project) must call
 * INSTEAD OF publishing directly — a thousand approvals in the same cohort
 * collapse into one document here, not a thousand manifest rebuilds.
 */
export async function markDirty(scope: CohortScope): Promise<void> {
  await adminDb
    .collection(QUEUE_COLLECTION)
    .doc(scopeKey(scope))
    .set(
      {
        gender: scope.gender,
        classYear: scope.classYear,
        department: scope.department,
        dirtyAt: Date.now(),
      },
      { merge: true }
    );
}

export async function readDirtyScopes(): Promise<{ id: string; scope: CohortScope }[]> {
  const snap = await adminDb.collection(QUEUE_COLLECTION).get();
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      scope: { gender: data.gender, classYear: data.classYear, department: data.department } as CohortScope,
    };
  });
}

/** Only clears markers the caller actually finished publishing — a failed
 * publish must leave its cohort dirty so the next run retries it (§5.5). */
export async function clearDirtyScopes(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const batch = adminDb.batch();
  for (const id of ids) batch.delete(adminDb.collection(QUEUE_COLLECTION).doc(id));
  await batch.commit();
}
