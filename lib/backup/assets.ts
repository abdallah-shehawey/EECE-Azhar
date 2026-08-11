import { ListObjectsV2Command, type S3Client } from "@aws-sdk/client-s3";

export interface AssetEntry {
  key: string;
  size: number;
  etag: string;
  modified: string;
}

export interface AssetInventory {
  bucket: string;
  takenAt: string;
  count: number;
  totalBytes: number;
  /** A truncated inventory is still useful, but the caller must know. */
  complete: boolean;
  /**
   * Where these objects can be fetched without credentials. The bucket is
   * already public — it is what the site serves photos from — so the backup
   * job downloads the bytes straight from here and needs no R2 key of its
   * own. Carried in the dump so the workflow does not need it configured
   * separately, which would be one more thing to get wrong or forget.
   */
  publicBase: string;
  objects: AssetEntry[];
}

/**
 * Every object in the bucket, with the etag that identifies its CONTENT.
 *
 * The etag is why this stores an inventory rather than a bare key list: after
 * a restore it answers "is this the same photo, or a placeholder someone
 * re-uploaded over it?" without downloading anything.
 *
 * `maxObjects` is not a paging limit — the loop pages correctly — it is a
 * refusal to let a runaway bucket turn a nightly backup into an unbounded job.
 * At this site's size the real count is in the hundreds; `complete: false`
 * coming back is itself the finding.
 */
export async function listAllObjects(
  client: S3Client,
  bucket: string,
  publicBase = "",
  maxObjects = 20_000
): Promise<AssetInventory> {
  const objects: AssetEntry[] = [];
  let token: string | undefined;
  let complete = true;

  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 })
    );

    for (const obj of page.Contents ?? []) {
      if (!obj.Key) continue;
      objects.push({
        key: obj.Key,
        size: obj.Size ?? 0,
        etag: (obj.ETag ?? "").replace(/"/g, ""),
        modified: obj.LastModified?.toISOString() ?? "",
      });
    }

    token = page.IsTruncated ? page.NextContinuationToken : undefined;
    if (objects.length >= maxObjects && token) {
      complete = false;
      break;
    }
  } while (token);

  return {
    bucket,
    takenAt: new Date().toISOString(),
    count: objects.length,
    totalBytes: objects.reduce((sum, o) => sum + o.size, 0),
    complete,
    publicBase,
    objects,
  };
}
