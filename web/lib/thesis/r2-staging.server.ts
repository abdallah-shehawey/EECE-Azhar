import "server-only";

// R2 helpers for the thesis/proposal staging area — ported from the shipped
// vanilla-JS implementation (api/_lib/r2.js) onto the Next.js R2 client.
// R2 here is a BUFFER, not storage: a file lives under staging/thesis/ for
// hours at most (until Zenodo + Internet Archive both have a copy), then is
// deleted. Nothing on this site ever serves a thesis from R2.
import { Readable } from "node:stream";
import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";

export const STAGING_PREFIX = "staging/thesis/";

// A presigned PUT the browser uploads to directly — the whole reason a
// 60 MB book never hits Vercel's 4.5 MB function body limit. ContentType is
// pinned into the signature (signableHeaders), so the uploader MUST send
// exactly `Content-Type: application/pdf` or R2 answers 403.
export async function presignPut(key: string, expiresIn = 600): Promise<string> {
  const cmd = new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: "application/pdf" });
  return getSignedUrl(r2Client(), cmd, { expiresIn, signableHeaders: new Set(["content-type"]) });
}

// A short-lived GET so an admin/member can read the PDF before it's published.
export async function presignGet(key: string, expiresIn = 900): Promise<string> {
  const cmd = new GetObjectCommand({ Bucket: R2_BUCKET, Key: key });
  return getSignedUrl(r2Client(), cmd, { expiresIn });
}

// Real size, straight from R2 — the client's claimed size in /sign is only a
// hint for fast feedback; this is the number that gets enforced.
export async function head(key: string): Promise<{ size: number; contentType: string }> {
  const out = await r2Client().send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  return { size: out.ContentLength ?? 0, contentType: out.ContentType ?? "" };
}

// First N bytes only — a ranged GET, so validating a 90 MB file costs 5
// bytes of transfer instead of 90 MB.
export async function readHeadBytes(key: string, n = 8): Promise<Buffer> {
  const out = await r2Client().send(
    new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, Range: `bytes=0-${n - 1}` })
  );
  const chunks: Buffer[] = [];
  const body = out.Body as AsyncIterable<Buffer>;
  for await (const c of body) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

// A readable stream of the object, for piping into an archive upload —
// streamed, never buffered (a 100 MB Buffer in a serverless function risks
// the memory ceiling). fetch()'s body wants a web ReadableStream; the AWS
// SDK hands back a Node Readable in the Node runtime, hence the conversion.
export async function getObjectStream(key: string): Promise<{ body: ReadableStream; size: number }> {
  const out = await r2Client().send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  const nodeStream = out.Body as Readable;
  return { body: Readable.toWeb(nodeStream) as unknown as ReadableStream, size: out.ContentLength ?? 0 };
}

export async function del(key: string): Promise<void> {
  await r2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
}

// %PDF- is the PDF magic number. The extension proves nothing — an attacker
// renames anything to .pdf in one second. This reads what the bytes actually are.
export function looksLikePdf(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-";
}

// Guards every endpoint that accepts an r2Key from the client — without this,
// a crafted key could point a delete/read at something outside the staging
// area (e.g. a student's profile photo).
export function isStagingKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    key.startsWith(STAGING_PREFIX) &&
    !key.includes("..") &&
    /^staging\/thesis\/[a-f0-9-]{36}\.pdf$/.test(key)
  );
}
