import { NextResponse } from "next/server";
import { PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { AuthError, isAdmin, requireUser, type AuthedUser } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/rate-limit.server";
import { looksLikeWebp } from "@/lib/photo-upload/staging.server";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { isOwnedKey, isReserved, ownedKey, type PhotoKind } from "@/lib/upload-keys";

// Profile photo / cover upload for the vanilla-JS frontend (portal.js's
// uploadProfileImage / uploadPhoto / deleteProfileImage). Deliberately simpler
// than the presigned-PUT staging pipeline (/api/upload/sign + /commit): the
// client already compresses to WebP with a canvas, so the whole object fits in
// a JSON body.
//
// What it does NOT do any more is let the caller choose the object key.
//
// It used to take `filename` and `mimeType` straight from the request and hand
// both to PutObject. Any signed-in student could therefore write ANY key in
// the bucket with ANY content type, and DELETE any key by name. That bucket is
// not scratch space — it holds `manifest.json` and the `index/`, `projects/`
// and `search/` shards the public site renders itself from, plus
// `staging/thesis/` PDFs that are the only copy of a book between upload and
// archive. One PUT of `manifest.json` rewrote what every visitor saw; one
// DELETE of a staging key destroyed someone's thesis. Guessing another
// student's photo key — they are published in the shards — was enough to
// overwrite their picture, and a `text/html` content type turned the public R2
// origin into a page-hosting service.
//
// So: the key is derived here from the VERIFIED uid, never from the request,
// and is returned in the response for the client to persist.

const PHOTO_MAX_BYTES = 400 * 1024;

/**
 * Legacy keys: photos uploaded before this route derived its own keys live at
 * the bucket root as bare `first-name-stamp.webp` filenames, and are still
 * referenced by live student cards. They can't be recognised by shape — only
 * by the fact that the caller's OWN record currently points at them — so that
 * is exactly the check. Anything else is somebody else's object.
 */
async function ownsLegacyKey(user: AuthedUser, key: string): Promise<boolean> {
  const snap = await adminDb.collection("students").where("ownerUid", "==", user.uid).limit(1).get();
  const student = snap.docs[0]?.data();
  if (!student) return false;
  return student.photo === key || student.cover === key;
}

async function authed(request: Request): Promise<AuthedUser | NextResponse> {
  try {
    return await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

export async function POST(request: Request) {
  const user = await authed(request);
  if (user instanceof NextResponse) return user;

  // A photo upload is a deliberate, occasional act; 30 in 10 minutes is far
  // more than editing a profile needs and far less than is useful for filling
  // a bucket someone else pays for.
  if (!(await rateLimit(`upload_${user.uid}`, 30, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many uploads. Try again in a few minutes." }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    fileBase64?: string;
    kind?: string;
    // Accepted and ignored — older clients still send them. The key comes from
    // the uid, and the content type is pinned below.
    filename?: string;
    mimeType?: string;
  };
  if (typeof body.fileBase64 !== "string" || !body.fileBase64) {
    return NextResponse.json({ error: "Missing fileBase64" }, { status: 400 });
  }
  // The only kind there is — see PhotoKind. `body.kind` is still accepted and
  // ignored so an older cached client cannot 400 on a field that no longer means
  // anything.
  const kind: PhotoKind = "photo";

  // Reject on the encoded length before allocating the decoded buffer, so an
  // oversized body is refused rather than materialised.
  if (body.fileBase64.length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 8) {
    return NextResponse.json({ error: "Photo too large — maximum is 400 KB after compression." }, { status: 413 });
  }

  const buffer = Buffer.from(body.fileBase64, "base64");
  if (buffer.length === 0) return NextResponse.json({ error: "Upload looks empty." }, { status: 400 });
  if (buffer.length > PHOTO_MAX_BYTES) {
    return NextResponse.json({ error: "Photo too large — maximum is 400 KB after compression." }, { status: 413 });
  }
  // The client compresses to WebP before sending; anything else is either a
  // broken client or someone trying to park a non-image on the public origin.
  if (!looksLikeWebp(buffer)) {
    return NextResponse.json({ error: "That upload is not a valid WebP image." }, { status: 400 });
  }

  const key = ownedKey(user.uid, kind);
  try {
    await r2Client().send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: buffer,
        // Pinned, never echoed from the request.
        ContentType: "image/webp",
      })
    );
  } catch (error) {
    console.error("upload: R2 put failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: "Could not store the photo. Try again." }, { status: 502 });
  }

  // `fileName` is the key the caller must persist on the student record — the
  // client no longer decides it, so it has to read it back from here.
  return NextResponse.json({ success: true, fileId: key, fileName: key, key });
}

export async function DELETE(request: Request) {
  const user = await authed(request);
  if (user instanceof NextResponse) return user;

  const body = (await request.json().catch(() => ({}))) as { filename?: string };
  const key = String(body.filename ?? "").trim();
  if (!key) return NextResponse.json({ error: "Missing filename" }, { status: 400 });
  if (isReserved(key)) {
    return NextResponse.json({ error: "That object is not deletable" }, { status: 403 });
  }

  const allowed =
    isOwnedKey(user.uid, key) || (await ownsLegacyKey(user, key)) || (await isAdmin(user));
  if (!allowed) return NextResponse.json({ error: "Not your file" }, { status: 403 });

  try {
    await r2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    return NextResponse.json({ success: true, deleted: key });
  } catch (error) {
    console.error("upload: R2 delete failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: "Could not remove the photo." }, { status: 502 });
  }
}
