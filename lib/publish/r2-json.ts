// Pure R2 JSON read/write, parameterized over an injected S3Client — no env
// or secret access of its own, so it's safe to import from both the Next.js
// app (via lib/r2.server.ts's client) and standalone scripts (via
// scripts/lib/r2.ts's client). See lib/publish/build.ts for why.
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";

async function streamToString(body: unknown): Promise<string> {
  // The Node runtime returns a Readable; the browser/edge runtime returns a
  // web ReadableStream. This project only ever runs this server-side in
  // Node, but transformToString() (available on both stream kinds in the
  // SDK's Body type) is safe: use it directly rather than hand-rolling this.
  return (body as { transformToString: () => Promise<string> }).transformToString();
}

export async function getJson<T>(
  r2: S3Client,
  bucket: string,
  key: string
): Promise<T | null> {
  try {
    const res = await r2.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const text = await streamToString(res.Body);
    return JSON.parse(text) as T;
  } catch (err: unknown) {
    const code = (err as { name?: string; Code?: string })?.name ?? (err as { Code?: string })?.Code;
    if (code === "NoSuchKey" || code === "NotFound") return null;
    throw err;
  }
}

export interface PutJsonOptions {
  /** "immutable" for rev-versioned shards, "short" for manifest.json. */
  cache: "immutable" | "short";
}

export async function putJson(
  r2: S3Client,
  bucket: string,
  key: string,
  data: unknown,
  opts: PutJsonOptions
): Promise<void> {
  const cacheControl =
    opts.cache === "immutable"
      ? "public, max-age=31536000, immutable"
      : "public, max-age=60, must-revalidate";
  await r2.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(data),
      ContentType: "application/json",
      CacheControl: cacheControl,
    })
  );
}

/**
 * Remove a shard the manifest no longer advertises.
 *
 * Deleting an object that isn't there is not an error worth propagating —
 * "make sure this key is gone" is the whole intent, and a publish must not
 * fail because a shard was already cleaned up by an earlier run.
 */
export async function deleteJson(r2: S3Client, bucket: string, key: string): Promise<void> {
  try {
    await r2.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (err: unknown) {
    const code = (err as { name?: string; Code?: string })?.name ?? (err as { Code?: string })?.Code;
    if (code === "NoSuchKey" || code === "NotFound") return;
    throw err;
  }
}
