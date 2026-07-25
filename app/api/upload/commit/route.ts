import { NextResponse } from "next/server";
import { AuthError, requirePendingOwner, requireStudentOwner } from "@/lib/auth/require-admin.server";
import {
  deleteObject,
  headObject,
  isPhotoStagingKey,
  looksLikeWebp,
  permanentKey,
  readMagicBytes,
} from "@/lib/photo-upload/staging.server";
import { maxBytesFor, type PhotoSize } from "@/lib/photo-upload/constants";

type Body =
  | { scope: "pending"; pendingId: string; keys: { size: PhotoSize; key: string }[] }
  | { scope: "student"; studentId: string; keys: { size: PhotoSize; key: string }[] };

function isValidKey(scope: "pending" | "student", entityId: string, entry: { size: PhotoSize; key: string }): boolean {
  if (scope === "pending") return isPhotoStagingKey(entry.key);
  return entry.key === permanentKey(entityId, entry.size);
}

// The browser finished PUTting to R2 — validate by magic bytes and size cap
// before trusting it (Rewrite-architecture-plan.md §5.3 steps 4-6). A
// failure deletes the object: an unreferenced file we already know is bad
// has no reason to sit in the bucket.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Partial<Body>;
  if (!body.scope || !Array.isArray(body.keys) || body.keys.length === 0) {
    return NextResponse.json({ error: "Missing scope or keys" }, { status: 400 });
  }

  let entityId: string;
  try {
    if (body.scope === "pending") {
      if (!body.pendingId) return NextResponse.json({ error: "Missing pendingId" }, { status: 400 });
      await requirePendingOwner(request, body.pendingId);
      entityId = body.pendingId;
    } else if (body.scope === "student") {
      if (!body.studentId) return NextResponse.json({ error: "Missing studentId" }, { status: 400 });
      await requireStudentOwner(request, body.studentId);
      entityId = body.studentId;
    } else {
      return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  if (body.keys.some((k) => !isValidKey(body.scope as "pending" | "student", entityId, k))) {
    return NextResponse.json({ error: "Invalid upload reference" }, { status: 400 });
  }

  for (const { size, key } of body.keys) {
    const reject = async (message: string) => {
      try {
        await deleteObject(key);
      } catch (e) {
        console.warn("upload/commit cleanup failed:", e instanceof Error ? e.message : e);
      }
      return NextResponse.json({ error: message }, { status: 400 });
    };

    let meta;
    try {
      meta = await headObject(key);
    } catch {
      return reject("Upload not found. Please try uploading again.");
    }
    if (meta.size > maxBytesFor(size)) return reject("Photo too large after resizing — try a different photo.");
    if (meta.size === 0) return reject("Upload looks empty. Please try again.");

    let magic;
    try {
      magic = await readMagicBytes(key);
    } catch {
      return reject("Could not read the uploaded photo. Please try again.");
    }
    if (!looksLikeWebp(magic)) return reject("That upload is not a valid image.");
  }

  return NextResponse.json({ success: true });
}
