import { describe, expect, it } from "vitest";
import { bucketDocId } from "@/lib/rate-limit-key";

// The bucket key reaches Firestore as a document id. `notify_${ip}` is built
// from the x-forwarded-for header, so an id Firestore refuses is something a
// caller can send — and the throw lands as a 500 on the endpoint the limiter
// is supposed to be protecting.

const ILLEGAL = [
  "notify_1.2.3.4/../../etc", // a slash makes it a PATH, not an id
  "notify_.",
  "notify_..",
  "..",
  ".",
  "__proto__",
  "__id__",
  `notify_${"x".repeat(2000)}`, // past Firestore's id length cap
  "notify_a b",
  "notify_ip\n",
  "",
];

describe("bucketDocId", () => {
  it("passes ordinary keys through untouched", () => {
    for (const key of ["notify_1.2.3.4".replace(/\./g, "-"), "upload_abc123", "thesisSign_UID-9_x"]) {
      expect(bucketDocId(key)).toBe(key);
    }
  });

  it("never returns an id Firestore would reject", () => {
    for (const key of ILLEGAL) {
      const id = bucketDocId(key);
      expect(id).not.toBe("");
      expect(id).not.toContain("/");
      expect(id).not.toBe(".");
      expect(id).not.toBe("..");
      expect(id.length).toBeLessThanOrEqual(180);
      expect(/^__.*__$/.test(id)).toBe(false);
      expect(/^[A-Za-z0-9_-]+$/.test(id)).toBe(true);
    }
  });

  it("keeps distinct keys in distinct buckets", () => {
    // The tempting fix — strip the bad characters — would map these onto one
    // id, so two unrelated callers would share a single allowance and one
    // could exhaust the other's quota.
    const a = bucketDocId("notify_1.2.3.4/x");
    const b = bucketDocId("notify_1.2.3.4_x");
    const c = bucketDocId("notify_1-2-3-4/x");
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("is stable, so a window is not reset by re-deriving its id", () => {
    expect(bucketDocId("notify_a/b")).toBe(bucketDocId("notify_a/b"));
  });

  it("does not collide a hashed key with a legal literal one", () => {
    // Hashed ids are prefixed, so they cannot be spelled by a caller whose key
    // happens to be legal.
    expect(bucketDocId("notify_a/b").startsWith("h_")).toBe(true);
  });
});
