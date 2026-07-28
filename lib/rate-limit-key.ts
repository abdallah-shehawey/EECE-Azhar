import { createHash } from "node:crypto";

/**
 * Turns a caller-supplied rate-limit bucket key into a legal Firestore
 * document id.
 *
 * Firestore document ids are not free-form: `/` splits the path, `.` and `..`
 * are reserved, `__foo__` is reserved, and the id caps at 1500 bytes. Bucket
 * keys are built from things like `notify_${ip}`, where the IP comes from the
 * `x-forwarded-for` header — so an id Firestore rejects is caller-reachable,
 * and the resulting throw surfaces as a 500 on the very endpoint the limit
 * exists to protect. (A limiter that can be knocked over by the request it is
 * meant to count is not a limiter.)
 *
 * Anything unusual is folded into a hash of the WHOLE key rather than having
 * its bad characters stripped: stripping would map `a/b` and `a_b` onto the
 * same document, so two unrelated callers would silently share one allowance.
 *
 * Pure, so it can be tested without Firestore (tests/unit/rate-limit-key.test.ts).
 */
export function bucketDocId(bucketKey: string): string {
  const safe = /^[A-Za-z0-9_-]{1,180}$/.test(bucketKey) && !/^__.*__$/.test(bucketKey);
  if (safe) return bucketKey;
  return `h_${createHash("sha256").update(bucketKey).digest("hex").slice(0, 40)}`;
}
