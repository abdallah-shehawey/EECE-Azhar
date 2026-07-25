import "server-only";

// Fixed-window rate limit stored in Firestore — ported from the RTDB version
// (api/_lib/db.js::rateLimit). Fixed window (not sliding) is a deliberate
// simplification: the worst case is a caller getting ~2x quota across a
// window boundary, which for "stop someone farming presigned URLs" is fine
// and costs one read + one write per call.
import { adminDb } from "@/lib/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";

export async function rateLimit(bucketKey: string, max: number, windowMs: number): Promise<boolean> {
  const ref = adminDb.collection("rateLimits").doc(bucketKey);
  const now = Date.now();
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data() as { start: number; count: number } | undefined;
    if (!cur || now - cur.start > windowMs) {
      tx.set(ref, { start: now, count: 1 });
      return true;
    }
    if (cur.count >= max) return false;
    tx.update(ref, { count: FieldValue.increment(1) });
    return true;
  });
}
