/**
 * A full, restorable snapshot of Firestore.
 *
 * This exists because the project runs on the Spark plan, where BOTH managed
 * recovery paths are unavailable: point-in-time recovery and scheduled exports
 * to Cloud Storage are Blaze-only (the console reports the refusal as
 * "Missing or insufficient permissions" and only admits `billing disabled`
 * behind View details — lib/rate-limit-sweep.server.ts hit the same wall). So
 * the site's only answer to "someone deleted everything" is a dump it takes
 * itself, kept somewhere the site's own credentials cannot reach.
 *
 * The published R2 shards are NOT that answer. They are a lossy projection —
 * lib/publish/build.ts::toStudentCard deliberately drops `email` and
 * `ownerUid`, which are exactly the fields that decide who may claim a card.
 * Restoring from R2 would hand back the yearbook and give the accounts to
 * nobody.
 *
 * Takes its Firestore client as a parameter for the same reason
 * lib/publish/build.ts does: one implementation has to run both from an API
 * route and from a standalone script, and the script cannot import anything
 * "server-only"-guarded (see scripts/lib/env.ts).
 */
import { Timestamp, GeoPoint, type Firestore, type DocumentReference } from "firebase-admin/firestore";

/** Firestore values JSON cannot round-trip, tagged so a restore can rebuild them. */
type Encoded =
  | { __t: "ts"; s: number; n: number }
  | { __t: "geo"; lat: number; lng: number }
  | { __t: "ref"; path: string }
  | { __t: "bytes"; b64: string };

export interface BackupFile {
  /** Bumped only for a shape change a restore would have to branch on. */
  version: 1;
  takenAt: string;
  projectId: string;
  /**
   * collection path -> docId -> encoded document data. Subcollections are
   * keyed by their full slash path (`projectAudit/<pid>/entries`), which is
   * what `db.collection()` accepts verbatim on the way back in.
   */
  collections: Record<string, Record<string, unknown>>;
  counts: Record<string, number>;
  totalDocs: number;
}

/**
 * Collections deliberately left out.
 *
 * `rateLimits` is a fixed-window counter the cron sweeps
 * (lib/rate-limit-sweep.server.ts). Restoring a stale window would either lock
 * a caller out of a form or hand them a fresh quota — never the state the site
 * actually wants — and the collection is pure churn otherwise.
 */
const SKIP_COLLECTIONS = new Set(["rateLimits"]);

/**
 * Depth of subcollection recursion. `projectAudit/{pid}/entries` is the only
 * nesting the schema has today (lib/projects/audit.server.ts); the limit is
 * here so an accidental deep write can never turn a backup into an unbounded
 * walk on a serverless function's clock.
 */
const MAX_DEPTH = 3;

export function encodeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;

  if (value instanceof Timestamp) {
    return { __t: "ts", s: value.seconds, n: value.nanoseconds } satisfies Encoded;
  }
  if (value instanceof Date) {
    const ts = Timestamp.fromDate(value);
    return { __t: "ts", s: ts.seconds, n: ts.nanoseconds } satisfies Encoded;
  }
  if (value instanceof GeoPoint) {
    return { __t: "geo", lat: value.latitude, lng: value.longitude } satisfies Encoded;
  }
  if (Buffer.isBuffer(value)) {
    return { __t: "bytes", b64: value.toString("base64") } satisfies Encoded;
  }
  // A DocumentReference is checked by its firestore marker rather than
  // instanceof: the latter fails across the two copies of firebase-admin a
  // bundler can end up resolving.
  if (typeof value === "object" && "firestore" in value && "path" in value) {
    return { __t: "ref", path: (value as DocumentReference).path } satisfies Encoded;
  }
  if (Array.isArray(value)) return value.map(encodeValue);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = encodeValue(v);
    return out;
  }
  return value;
}

/** Inverse of encodeValue. `db` is needed only to rebuild DocumentReferences. */
export function decodeValue(value: unknown, db: Firestore): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => decodeValue(v, db));

  const tagged = value as Partial<Encoded> & Record<string, unknown>;
  switch (tagged.__t) {
    case "ts":
      return new Timestamp(tagged.s as number, tagged.n as number);
    case "geo":
      return new GeoPoint(tagged.lat as number, tagged.lng as number);
    case "bytes":
      return Buffer.from(tagged.b64 as string, "base64");
    case "ref":
      return db.doc(tagged.path as string);
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = decodeValue(v, db);
  return out;
}

async function dumpCollection(
  ref: FirebaseFirestore.CollectionReference,
  path: string,
  into: BackupFile,
  depth: number
): Promise<void> {
  const snap = await ref.get();
  if (snap.empty) return;

  const docs: Record<string, unknown> = {};
  for (const doc of snap.docs) {
    docs[doc.id] = encodeValue(doc.data());

    if (depth < MAX_DEPTH) {
      // listCollections() per document is the only way to discover
      // subcollections — Firestore has no "list every path" call. It costs one
      // metadata request per document, which at this project's size (tens of
      // documents) is a rounding error, and it is what keeps the backup honest
      // when a new nested collection is added without anyone updating a list
      // in this file.
      for (const sub of await doc.ref.listCollections()) {
        await dumpCollection(sub, `${path}/${doc.id}/${sub.id}`, into, depth + 1);
      }
    }
  }

  into.collections[path] = docs;
  into.counts[path] = snap.size;
  into.totalDocs += snap.size;
}

/**
 * Walks every root collection and dumps it. Discovery is dynamic on purpose: a
 * hardcoded list is a backup that silently stops covering the newest
 * collection, and that gap only ever surfaces on the day it matters.
 */
export async function buildBackup(db: Firestore, projectId = ""): Promise<BackupFile> {
  const file: BackupFile = {
    version: 1,
    takenAt: new Date().toISOString(),
    projectId,
    collections: {},
    counts: {},
    totalDocs: 0,
  };

  for (const collection of await db.listCollections()) {
    if (SKIP_COLLECTIONS.has(collection.id)) continue;
    await dumpCollection(collection, collection.id, file, 1);
  }

  return file;
}
