// Rewrite-architecture-plan.md §5.3 — the grid loads `thumb` only; `full` is
// the profile hero. Both caps are enforced server-side on commit, never just
// trusted from the client.
export const THUMB_MAX_BYTES = 60 * 1024;
export const FULL_MAX_BYTES = 250 * 1024;
export const SIGN_URL_TTL = 300;

export type PhotoSize = "thumb" | "full";

export function maxBytesFor(size: PhotoSize): number {
  return size === "thumb" ? THUMB_MAX_BYTES : FULL_MAX_BYTES;
}
