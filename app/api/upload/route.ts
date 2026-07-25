import { NextResponse } from "next/server";
import { PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";

// Simple flat-key photo upload for the old vanilla-JS frontend (portal.js's
// uploadProfileImage/deleteProfileImage/profileImagePath) — base64 POST /
// DELETE, same contract the old root api/upload.js served. This deliberately
// does NOT use the presigned-PUT + staging + thumb/full pipeline the new
// Next.js frontend's own upload flow uses (lib/photo-upload/staging.server.ts,
// /api/upload/sign + /api/upload/commit): the Student schema's `photo` field
// is documented as "R2 key (bucket-relative) OR a bare filename at bucket
// root" (lib/schema.ts), so a flat deterministic filename here is equally
// valid and keeps the old client code (which already compresses to WebP
// client-side via canvas before base64-encoding) working unchanged.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  void user; // any signed-in member may upload — same boundary as the old endpoint

  const body = (await request.json().catch(() => ({}))) as {
    fileBase64?: string;
    filename?: string;
    mimeType?: string;
  };
  if (!body.fileBase64 || !body.filename) {
    return NextResponse.json({ error: "Missing fileBase64 or filename" }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(body.fileBase64, "base64");
    await r2Client().send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: body.filename,
        Body: buffer,
        ContentType: body.mimeType || "image/webp",
      })
    );
    return NextResponse.json({ success: true, fileId: body.filename, fileName: body.filename });
  } catch (error) {
    return NextResponse.json({ success: false, error: (error as Error).message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  void user;

  const body = (await request.json().catch(() => ({}))) as { filename?: string };
  if (!body.filename) return NextResponse.json({ error: "Missing filename" }, { status: 400 });

  try {
    await r2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: body.filename }));
    return NextResponse.json({ success: true, deleted: body.filename });
  } catch (error) {
    return NextResponse.json({ success: false, error: (error as Error).message }, { status: 500 });
  }
}
