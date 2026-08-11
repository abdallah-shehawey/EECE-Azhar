/**
 * The undo buffer behind every destructive admin action.
 *
 * Nothing on this site is deleted straight out of Firestore any more. The
 * documents are copied here first and only then removed — so a delete that
 * turns out to be wrong (the wrong row clicked, the wrong person, or an
 * account someone else got into) is a restore rather than an incident. The
 * nightly backup covers the catastrophe; this covers the far more likely
 * Tuesday afternoon. SECURITY.md has both.
 *
 * `trash/*` is denied to every client in firestore.rules, in both directions.
 * It holds full copies of deleted student records — emails, ownerUids — so a
 * readable trash would hand out exactly what deleting the record was supposed
 * to take away. It is written only through the Admin SDK, which bypasses
 * rules, and read only by scripts/trash.ts.
 *
 * Takes its Firestore client as a parameter (like lib/publish/build.ts and
 * lib/backup/dump.ts) so the API routes and the CLI share one implementation —
 * a second copy of "put the documents back" is the last thing that should be
 * discovered to have drifted, on the day it is needed.
 */
import type { Firestore } from "firebase-admin/firestore";
import { encodeValue, decodeValue } from "./backup/dump";

export interface TrashedDoc {
  /** Collection path, e.g. `students` or `projectAudit/<pid>/entries`. */
  path: string;
  id: string;
  data: unknown;
}

export interface TrashEntry {
  kind: "student" | "project" | "profile" | "pending";
  /** Human-readable — what the admin will scan the list for. */
  label: string;
  deletedAt: number;
  deletedBy: { uid: string; email: string };
  /** Everything removed as one unit, restored as one unit. */
  docs: TrashedDoc[];
  /** Free-text context: which projects were touched, what else changed. */
  notes?: string;
  restoredAt?: number;
  expiresAt?: number;
}

/** How long a deleted record stays recoverable. Swept by the publish cron. */
export const TRASH_RETENTION_MS = 60 * 24 * 60 * 60 * 1000; // 60 days

/**
 * Copies documents into the trash and returns the entry id.
 *
 * Call this BEFORE the delete, and let a failure here abort the delete: an
 * un-backed-up delete is precisely the state this module exists to prevent, so
 * "the trash write failed, delete anyway" is never the right recovery.
 */
export async function moveToTrash(
  db: Firestore,
  entry: Omit<TrashEntry, "deletedAt">
): Promise<string> {
  const ref = db.collection("trash").doc();
  await ref.set({
    ...entry,
    // Timestamps inside a document body would come back as tagged maps a
    // restore has to decode; the codec the backup uses already does that, and
    // reusing it means there is one answer to "how is a Firestore value stored
    // outside Firestore" rather than two that can drift.
    docs: entry.docs.map((d) => ({ path: d.path, id: d.id, data: encodeValue(d.data) })),
    deletedAt: Date.now(),
    // `expiresAt` is what the sweep queries on. A plain number for the same
    // reason lib/rate-limit.server.ts uses one: Firestore's own TTL is a Blaze
    // feature and this project is on Spark.
    expiresAt: Date.now() + TRASH_RETENTION_MS,
  });
  return ref.id;
}

export interface RestoreResult {
  entry: TrashEntry;
  restored: string[];
  /** Paths left untouched because a document exists there again. */
  skipped: string[];
}

/**
 * Writes a trash entry's documents back where they came from.
 *
 * Restores only what is still MISSING. A document that exists again — the
 * admin re-created the student by hand, the student re-registered — is left
 * alone, because overwriting it would silently discard whatever has happened
 * since, which is a second incident on top of the first.
 */
export async function restoreFromTrash(db: Firestore, trashId: string): Promise<RestoreResult> {
  const snap = await db.collection("trash").doc(trashId).get();
  if (!snap.exists) throw new Error(`No trash entry ${trashId}`);
  const entry = snap.data() as TrashEntry;

  const restored: string[] = [];
  const skipped: string[] = [];
  const batch = db.batch();

  for (const doc of entry.docs) {
    const ref = db.collection(doc.path).doc(doc.id);
    if ((await ref.get()).exists) {
      skipped.push(`${doc.path}/${doc.id}`);
      continue;
    }
    batch.set(ref, decodeValue(doc.data, db) as Record<string, unknown>);
    restored.push(`${doc.path}/${doc.id}`);
  }

  if (restored.length) await batch.commit();
  await snap.ref.update({ restoredAt: Date.now() });
  return { entry, restored, skipped };
}

/**
 * Drops trash entries past their retention window. Called from the publish
 * cron next to the rate-limit sweep, for the same reason that one lives there:
 * Firestore TTL policies need Blaze, so expiry has to be swept by something
 * that runs whether or not anyone visits the site.
 */
export async function purgeExpiredTrash(db: Firestore, limit = 100): Promise<number> {
  const due = await db.collection("trash").where("expiresAt", "<", Date.now()).limit(limit).get();
  if (due.empty) return 0;

  const batch = db.batch();
  for (const doc of due.docs) batch.delete(doc.ref);
  await batch.commit();
  return due.size;
}
