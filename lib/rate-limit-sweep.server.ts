import "server-only";

// Delete rate-limit windows that have already expired.
//
// `lib/rate-limit.server.ts` stamps every document with `expiresAt` for a
// Firestore TTL policy — but a field named expiresAt deletes NOTHING on its
// own. Firestore only acts on it once a TTL policy names that exact field on
// that exact collection group.
//
// That policy cannot be created on this project, and the reason is not a
// missing permission — it is the plan. Creating it answers:
//
//     403: Project eece-azhar-6f18d has billing disabled. Please enable it.
//
// TTL is a Blaze-only feature, and this site runs on Spark on purpose. The
// same 403 comes back from the service account (scripts/ttl-policy.mjs --set)
// and from the project owner's own Google account in the Cloud console, which
// is what took a while to see: the console reports it as "Missing or
// insufficient permissions" and only says the real reason behind "View
// details".
//
// So the collection is swept here instead. Deleting documents is something the
// Admin SDK is unambiguously allowed to do on any plan, it costs one indexed
// query per cron run, and it makes the cleanup visible in the repo rather than
// being a console setting nobody remembers. If the project is ever upgraded
// and a TTL policy added, this becomes harmless — it will simply find nothing,
// because Firestore will already have removed it.
import { adminDb } from "@/lib/firebase/admin";

/** One cron pass. Bounded so a backlog is drained over several runs instead of
 * one run timing out on a serverless function and achieving nothing. */
const MAX_PER_RUN = 2000;
const BATCH_SIZE = 400; // Firestore caps a batch at 500 writes.

export async function sweepExpiredRateLimits(now = Date.now()): Promise<number> {
  let deleted = 0;

  while (deleted < MAX_PER_RUN) {
    // `expiresAt` is written as a Date, so it is stored as a Firestore
    // timestamp and compares correctly against one.
    const snap = await adminDb
      .collection("rateLimits")
      .where("expiresAt", "<", new Date(now))
      .limit(BATCH_SIZE)
      .get();

    if (snap.empty) break;

    const batch = adminDb.batch();
    for (const doc of snap.docs) batch.delete(doc.ref);
    await batch.commit();
    deleted += snap.size;

    // A short page means the query is drained; going round again would only
    // buy one more empty read.
    if (snap.size < BATCH_SIZE) break;
  }

  return deleted;
}
