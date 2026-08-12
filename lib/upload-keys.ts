// The R2 key namespace for user-uploaded profile photos.
//
// Pure string logic, no clients and no `server-only` guard, so the rules that
// decide which objects a request may touch can be unit-tested directly
// (tests/unit/upload-keys.test.ts) rather than only through a live route.
// app/api/upload/route.ts is the sole caller.
//
// The reason this is its own module: these predicates ARE the authorization
// boundary for the bucket. /api/upload used to take the object key straight
// from the request body, so any signed-in student could overwrite
// `manifest.json` — the file the entire public site renders itself from — or
// delete another team's staged thesis PDF. Keeping the rules in one small
// place with tests around them is what stops that from being reintroduced by
// a change that "just" adds a new upload shape.

import crypto from "node:crypto";

// Covers are generated from the record, never uploaded (public/default-cover.js),
// so a profile photo is the only image a student can put in the bucket. Narrowed
// from "photo" | "cover" when cover uploads were removed: the route derived the
// key's prefix from this, so leaving "cover" in would have kept a writable
// object shape that nothing can ever reference.
export type PhotoKind = "photo";

/** Every key this route writes lives under one prefix, partitioned by uid. */
export const OWNED_PREFIX = "u/";

/**
 * The published R2 projection (Rewrite-architecture-plan.md §5.1) and the
 * thesis staging area. Written exclusively by the publish pipeline and the
 * thesis routes; never reachable from a photo upload, admin included.
 */
export const RESERVED_PREFIXES = ["manifest.json", "index/", "projects/", "search/", "staging/"];

export function ownedKey(uid: string, kind: PhotoKind): string {
  return `${OWNED_PREFIX}${uid}/${kind}-${crypto.randomUUID()}.webp`;
}

/** True only for a key inside the caller's OWN namespace. */
export function isOwnedKey(uid: string, key: string): boolean {
  if (!uid || !key) return false;
  if (key.includes("..")) return false;
  const prefix = `${OWNED_PREFIX}${uid}/`;
  // A bare prefix with nothing after it is not an object.
  return key.startsWith(prefix) && key.length > prefix.length;
}

export function isReserved(key: string): boolean {
  return RESERVED_PREFIXES.some((p) => key === p || key.startsWith(p));
}

/**
 * May this caller persist `key` as the photo/cover on a record they own?
 *
 * Uploading and REFERENCING are two separate authorizations, and only the
 * first one used to be checked. /api/upload hands back a key inside the
 * caller's own namespace, but the value that reaches the student card comes
 * from the request body on the next call — so a card could be pointed at
 * another student's object, at a published shard, or (since the renderers
 * pass an absolute URL straight through) at an image on someone else's
 * server. With an admin reviewing every submission that was merely rude;
 * with auto-approve it publishes unreviewed. Same predicate, applied at the
 * moment the key is written down.
 */
export function isPersistableImageKey(uid: string, key: string): boolean {
  return isOwnedKey(uid, key) && !isReserved(key);
}
