import "server-only";

// R2 staging for submitted photos — same shape as lib/thesis/r2-staging.server.ts:
// a pre-allocated `pending` doc id scopes the key, so authorization is "do you
// own this pending doc" rather than a free-for-all presigned URL. Committed
// (validated) staged photos are copied to their permanent img/{id}/ home only
// when an admin approves the submission (app/api/admin/approve/route.ts).
import {
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CopyObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import type { PhotoSize } from "./constants";

export const PHOTO_STAGING_PREFIX = "staging/photos/";

export function stagingKey(pendingId: string, size: PhotoSize): string {
  return `${PHOTO_STAGING_PREFIX}${pendingId}/${size}.webp`;
}

export function permanentKey(studentId: string, size: PhotoSize): string {
  return `img/${studentId}/${size}.webp`;
}

export async function presignPhotoPut(key: string, expiresIn: number): Promise<string> {
  const cmd = new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: "image/webp" });
  return getSignedUrl(r2Client(), cmd, { expiresIn, signableHeaders: new Set(["content-type"]) });
}

export async function headObject(key: string): Promise<{ size: number }> {
  const out = await r2Client().send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  return { size: out.ContentLength ?? 0 };
}

export async function readMagicBytes(key: string, n = 12): Promise<Buffer> {
  const out = await r2Client().send(
    new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, Range: `bytes=0-${n - 1}` })
  );
  const chunks: Buffer[] = [];
  const body = out.Body as AsyncIterable<Buffer>;
  for await (const c of body) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

// RIFF????WEBP — the WebP container signature. Not a full VP8/VP8L decode
// (no dimension check), a deliberate scope trim: the client-side canvas
// resize is what actually bounds dimensions in this pipeline; this check's
// job is only to prove the bytes really are a WebP container, not a renamed
// executable or HTML file.
export function looksLikeWebp(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("latin1") === "RIFF" &&
    buf.subarray(8, 12).toString("latin1") === "WEBP"
  );
}

export async function deleteObject(key: string): Promise<void> {
  await r2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
}

export async function copyObject(fromKey: string, toKey: string): Promise<void> {
  await r2Client().send(
    new CopyObjectCommand({ Bucket: R2_BUCKET, CopySource: `${R2_BUCKET}/${encodeURIComponent(fromKey)}`, Key: toKey })
  );
}

export function isPhotoStagingKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    key.startsWith(PHOTO_STAGING_PREFIX) &&
    !key.includes("..") &&
    /^staging\/photos\/[A-Za-z0-9_-]+\/(thumb|full)\.webp$/.test(key)
  );
}
