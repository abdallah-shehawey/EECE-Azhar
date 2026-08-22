import "server-only";

// Dropping the profile photo a save just replaced.
//
// public/script.js already fires /api/upload DELETE for the old key after a
// successful save, and that is kept — but it cannot be relied on alone,
// because the key it sends comes from the client's copy of the record. That
// copy is the published R2 projection, whose manifest is served with
// `max-age=60` (lib/publish/r2-json.ts), so an editor opened within a minute
// of the previous save carries the PREVIOUS photo value — often an empty one
// for a card that had just got its first picture. The cleanup is then skipped
// by its own `oldPhoto &&` guard and the object is stranded. (Observed exactly
// once across a full verification run, which is what a 60-second window looks
// like.) A fire-and-forget fetch also dies with the tab.
//
// The server has no such doubt: it read the stored record to build the update,
// so it knows the key being replaced. Deleting from here is best-effort by
// design — a stranded object is a few KB that scripts/gc-assets.ts sweeps,
// while a save that fails because a bucket call did is a student who cannot
// edit their profile.
import { isPersistableImageKey } from "@/lib/upload-keys";

/**
 * Delete `previous` if this save replaced it with something else.
 *
 * Deliberately narrow: only an object under THIS uid's own prefix is ever
 * touched (`isPersistableImageKey` is the same predicate that decides whether a
 * key may be written to a card in the first place), so a record still carrying
 * a pre-`u/{uid}/` bucket-root key, an absolute URL, or — the one that matters —
 * somebody else's key cannot be deleted through here. Never throws.
 */
export async function dropReplacedPhoto(uid: string, previous: string | undefined, next: string | undefined): Promise<void> {
  const old = String(previous ?? "").trim();
  if (!old || old === String(next ?? "").trim()) return;
  if (!isPersistableImageKey(uid, old)) return;
  try {
    // Imported here rather than at the top: lib/r2.server.ts reads its bucket
    // name from lib/env.server.ts at module scope, which THROWS when the R2
    // variables are absent. A static import would therefore make merely
    // importing /api/students/self-submit require R2 credentials — which broke
    // tests/unit/auto-approve-routes.test.ts, and would equally take the whole
    // profile-save route down in any environment configured without a bucket.
    // Nothing about deleting a superseded photo deserves that reach.
    const [{ DeleteObjectCommand }, { r2Client, R2_BUCKET }] = await Promise.all([
      import("@aws-sdk/client-s3"),
      import("@/lib/r2.server"),
    ]);
    await r2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: old }));
  } catch (err) {
    console.warn("dropReplacedPhoto: R2 delete failed:", err instanceof Error ? err.message : err);
  }
}
