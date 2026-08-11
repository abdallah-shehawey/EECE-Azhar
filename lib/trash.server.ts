import "server-only";

// The Admin-SDK bindings of lib/trash.ts, for API routes. The logic lives in
// the un-guarded module so scripts/trash.ts (which cannot import anything
// "server-only" — see scripts/lib/env.ts) runs exactly the same restore.
import { adminDb } from "@/lib/firebase/admin";
import {
  moveToTrash as moveToTrashWith,
  restoreFromTrash as restoreFromTrashWith,
  purgeExpiredTrash as purgeExpiredTrashWith,
  type TrashEntry,
} from "@/lib/trash";

export type { TrashedDoc, TrashEntry, RestoreResult } from "@/lib/trash";
export { TRASH_RETENTION_MS } from "@/lib/trash";

export function moveToTrash(entry: Omit<TrashEntry, "deletedAt">): Promise<string> {
  return moveToTrashWith(adminDb, entry);
}

export function restoreFromTrash(trashId: string) {
  return restoreFromTrashWith(adminDb, trashId);
}

export function purgeExpiredTrash(limit?: number): Promise<number> {
  return purgeExpiredTrashWith(adminDb, limit);
}
