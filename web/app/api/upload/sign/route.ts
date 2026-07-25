import { NextResponse } from "next/server";
import { AuthError, requirePendingOwner, requireStudentOwner } from "@/lib/auth/require-admin.server";
import { presignPhotoPut, stagingKey, permanentKey } from "@/lib/photo-upload/staging.server";
import { SIGN_URL_TTL, type PhotoSize } from "@/lib/photo-upload/constants";

type Body =
  | { scope: "pending"; pendingId: string; sizes: PhotoSize[] }
  | { scope: "student"; studentId: string; sizes: PhotoSize[] };

// Presigned PUTs for a photo — Rewrite-architecture-plan.md §5.3. Two shapes:
//  - scope "pending": a brand-new submission with no student doc yet. Lands
//    in staging/photos/{pendingId}/ and is copied to its permanent home only
//    when an admin approves (app/api/admin/approve/route.ts).
//  - scope "student": a self-edit on an already-live, claimed record. Lands
//    DIRECTLY at its permanent img/{studentId}/ key — deterministic per
//    (studentId, size), so replacing a photo is just an overwrite, no
//    orphaned old object to track or clean up.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Partial<Body>;
  if (!body.scope || !Array.isArray(body.sizes) || body.sizes.some((s) => s !== "thumb" && s !== "full")) {
    return NextResponse.json({ error: "Missing scope or invalid sizes" }, { status: 400 });
  }

  let keyFor: (size: PhotoSize) => string;
  try {
    if (body.scope === "pending") {
      if (!body.pendingId) return NextResponse.json({ error: "Missing pendingId" }, { status: 400 });
      await requirePendingOwner(request, body.pendingId);
      keyFor = (size) => stagingKey(body.pendingId as string, size);
    } else if (body.scope === "student") {
      if (!body.studentId) return NextResponse.json({ error: "Missing studentId" }, { status: 400 });
      await requireStudentOwner(request, body.studentId);
      keyFor = (size) => permanentKey(body.studentId as string, size);
    } else {
      return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const uploads = await Promise.all(
    body.sizes.map(async (size) => {
      const key = keyFor(size);
      const uploadUrl = await presignPhotoPut(key, SIGN_URL_TTL);
      return { size, key, uploadUrl };
    })
  );

  return NextResponse.json({ success: true, uploads, expiresIn: SIGN_URL_TTL });
}
