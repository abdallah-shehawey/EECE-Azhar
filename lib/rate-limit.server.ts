import "server-only";

// Fixed-window rate limit stored in Firestore — ported from the RTDB version
// (api/_lib/db.js::rateLimit). Fixed window (not sliding) is a deliberate
// simplification: the worst case is a caller getting ~2x quota across a
// window boundary, which for "stop someone farming presigned URLs" is fine
// and costs one read + one write per call.
import { adminDb } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import { bucketDocId } from "@/lib/rate-limit-key";

export async function rateLimit(bucketKey: string, max: number, windowMs: number): Promise<boolean> {
  const ref = adminDb.collection("rateLimits").doc(bucketDocId(bucketKey));
  const now = Date.now();
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data() as { start: number; count: number } | undefined;
    if (!cur || now - cur.start > windowMs) {
      // `expiresAt` is what makes a finished window collectable. The field
      // alone deletes nothing — Firestore's own TTL would, but that is a
      // Blaze-only feature and this project runs on Spark ("403: Project
      // eece-azhar-6f18d has billing disabled"), so the cron sweeps the
      // collection instead: lib/rate-limit-sweep.server.ts. Without either,
      // this collection only ever grows: one document per IP that has ever
      // touched the public contact form, kept forever to enforce a ten-minute
      // window.
      tx.set(ref, { start: now, count: 1, expiresAt: new Date(now + windowMs * 2) });
      return true;
    }
    if (cur.count >= max) return false;
    tx.update(ref, { count: FieldValue.increment(1) });
    return true;
  });
}
