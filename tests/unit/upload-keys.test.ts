import { describe, expect, it } from "vitest";
import {
  OWNED_PREFIX,
  RESERVED_PREFIXES,
  isOwnedKey,
  isPersistableImageKey,
  isReserved,
  ownedKey,
} from "@/lib/upload-keys";

// These predicates are the authorization boundary for the R2 bucket that
// /api/upload writes to. Before they existed the route took its object key
// straight from the request body, so any signed-in student could PUT over
// `manifest.json` (the file the whole public site renders from) or DELETE
// another team's staged thesis. Each case below is one of those attacks.

describe("ownedKey", () => {
  it("puts the key under the caller's own namespace", () => {
    const key = ownedKey("uid-alice", "photo");
    expect(key.startsWith(`${OWNED_PREFIX}uid-alice/`)).toBe(true);
    expect(key.endsWith(".webp")).toBe(true);
  });

  it("never reuses a key, so an upload cannot clobber the previous one", () => {
    const keys = new Set(Array.from({ length: 50 }, () => ownedKey("uid-alice", "photo")));
    expect(keys.size).toBe(50);
  });

  it("distinguishes photo from cover", () => {
    expect(ownedKey("u", "photo")).toContain("/photo-");
    expect(ownedKey("u", "cover")).toContain("/cover-");
  });

  it("produces a key its own owner check accepts", () => {
    for (const kind of ["photo", "cover"] as const) {
      expect(isOwnedKey("uid-alice", ownedKey("uid-alice", kind))).toBe(true);
    }
  });
});

describe("isOwnedKey", () => {
  it("accepts the caller's own objects", () => {
    expect(isOwnedKey("alice", "u/alice/photo-123.webp")).toBe(true);
  });

  it("rejects another account's objects", () => {
    expect(isOwnedKey("alice", "u/bob/photo-123.webp")).toBe(false);
  });

  it("rejects a uid that is merely a prefix of another", () => {
    // "u/alice2/…" must not pass for uid "alice" — the trailing slash in the
    // prefix is what prevents it.
    expect(isOwnedKey("alice", "u/alice2/photo.webp")).toBe(false);
  });

  it("rejects traversal out of the namespace", () => {
    expect(isOwnedKey("alice", "u/alice/../../manifest.json")).toBe(false);
    // Rejected on the literal `..` before any decoding happens. Stricter than
    // strictly necessary — R2 would treat this as one flat key inside the
    // caller's own prefix — but "no `..` in a key we write" needs no argument
    // about which layer decodes what.
    expect(isOwnedKey("alice", "u/alice/..%2Fmanifest.json")).toBe(false);
  });

  it("rejects the bare prefix with no object after it", () => {
    expect(isOwnedKey("alice", "u/alice/")).toBe(false);
  });

  it("rejects keys outside the namespace entirely", () => {
    for (const key of ["manifest.json", "img/x/thumb.webp", "ahmed-lx8k2j.webp", ""]) {
      expect(isOwnedKey("alice", key)).toBe(false);
    }
  });

  it("rejects everything when the uid is empty", () => {
    expect(isOwnedKey("", "u//photo.webp")).toBe(false);
  });
});

describe("isReserved", () => {
  it("protects the published projection the public site reads", () => {
    // Each of these, if writable, hands an attacker the whole site's content.
    for (const key of [
      "manifest.json",
      "index/male/2026/ece.json",
      "projects/female/2026/ece.json",
      "search/male.json",
    ]) {
      expect(isReserved(key)).toBe(true);
    }
  });

  it("protects staged thesis PDFs, which have no other copy", () => {
    expect(isReserved("staging/thesis/8f3e-1a2b.pdf")).toBe(true);
    expect(isReserved("staging/photos/pending-1/thumb.webp")).toBe(true);
  });

  it("leaves ordinary photo keys alone", () => {
    expect(isReserved("u/alice/photo-1.webp")).toBe(false);
    expect(isReserved("img/student-1/thumb.webp")).toBe(false);
    expect(isReserved("ahmed-lx8k2j.webp")).toBe(false);
  });

  it("covers every declared prefix", () => {
    for (const prefix of RESERVED_PREFIXES) {
      expect(isReserved(prefix)).toBe(true);
      expect(isReserved(`${prefix}anything`)).toBe(true);
    }
  });
});

describe("isPersistableImageKey", () => {
  // Uploading an object and pointing a public card at it are two separate
  // authorizations. This one guards the second, which matters most under
  // auto-approve: nobody reviews the card before it is on the yearbook.

  it("accepts a key this account actually uploaded", () => {
    expect(isPersistableImageKey("alice", ownedKey("alice", "photo"))).toBe(true);
    expect(isPersistableImageKey("alice", ownedKey("alice", "cover"))).toBe(true);
  });

  it("refuses another student's photo", () => {
    // Photo keys are published in the R2 shards, so guessing one is trivial —
    // this is what stops a card being pointed at someone else's face.
    expect(isPersistableImageKey("alice", "u/bob/photo-123.webp")).toBe(false);
  });

  it("refuses an off-site URL", () => {
    // The renderers pass an absolute URL straight through (script.js
    // r2PhotoUrl), so an accepted one would load a third party's image — and
    // hand them a hit log of everyone viewing the yearbook.
    for (const key of [
      "https://evil.example/tracker.png",
      "//evil.example/tracker.png",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    ]) {
      expect(isPersistableImageKey("alice", key)).toBe(false);
    }
  });

  it("refuses the published projection even from its own namespace", () => {
    expect(isPersistableImageKey("alice", "manifest.json")).toBe(false);
    expect(isPersistableImageKey("alice", "index/male/2026/ece.json")).toBe(false);
  });

  it("refuses a legacy bucket-root key on its own", () => {
    // Pre-`u/{uid}/` records still point at these, so the routes accept one
    // only when it is byte-identical to what is already stored — a comparison
    // that needs the existing record and therefore lives at the call site,
    // not here.
    expect(isPersistableImageKey("alice", "ahmed-lx8k2j.webp")).toBe(false);
  });
});
