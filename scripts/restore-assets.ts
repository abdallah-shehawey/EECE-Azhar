/**
 * Re-upload backed-up files (student photos, covers) to R2.
 *
 * The companion to scripts/restore.ts: that one puts the database back, this
 * one puts the images back. A restored yearbook where every face is a broken
 * image is not a restored yearbook.
 *
 *   npx tsx scripts/restore-assets.ts <assets-dir>            # dry run
 *   npx tsx scripts/restore-assets.ts <assets-dir> --commit   # upload what is MISSING
 *   npx tsx scripts/restore-assets.ts <assets-dir> --commit --overwrite
 *
 * <assets-dir> is the `assets/` folder from the backup repo. Its layout mirrors
 * the bucket exactly (`assets/img/<id>/full.webp` → `img/<id>/full.webp`), so
 * the key is just the path relative to that directory.
 *
 * Like the database restore, the default only writes objects that are GONE.
 * A photo that exists in the bucket was either never lost or has already been
 * replaced by its owner, and in both cases the live one wins.
 */
import fs from "node:fs";
import path from "node:path";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { r2Client, R2_BUCKET } from "./lib/r2";

// Content-Type is not cosmetic here: R2 serves these straight to browsers, and
// an image stored as application/octet-stream downloads instead of rendering.
const CONTENT_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".json": "application/json",
};

function walk(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    // .etags.json is the backup job's own bookkeeping, not a bucket object.
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) out.push(...walk(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
}

async function exists(key: string): Promise<boolean> {
  try {
    await r2Client().send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--"));
  if (!dir) {
    console.error("Usage: npx tsx scripts/restore-assets.ts <assets-dir> [--commit] [--overwrite]");
    process.exit(1);
  }
  const root = path.resolve(dir);
  if (!fs.existsSync(root)) {
    console.error(`No such directory: ${root}`);
    process.exit(1);
  }

  const commit = args.includes("--commit");
  const overwrite = args.includes("--overwrite");

  const keys = walk(root);
  console.log(`${keys.length} file(s) in ${root}`);
  console.log(`Target bucket: ${R2_BUCKET}\n`);

  const missing: string[] = [];
  const present: string[] = [];
  for (const key of keys) ((await exists(key)) ? present : missing).push(key);

  console.log(`Missing from the bucket: ${missing.length}`);
  console.log(`Already there:           ${present.length}${overwrite ? " (will be OVERWRITTEN)" : " (left alone)"}`);

  if (!commit) {
    for (const key of missing.slice(0, 20)) console.log(`  would upload  ${key}`);
    if (missing.length > 20) console.log(`  … and ${missing.length - 20} more`);
    console.log("\nDRY RUN — nothing uploaded. Re-run with --commit to apply.");
    return;
  }

  const todo = overwrite ? keys : missing;
  let done = 0;
  for (const key of todo) {
    const body = fs.readFileSync(path.join(root, key));
    await r2Client().send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: body,
        ContentType: CONTENT_TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream",
      })
    );
    done++;
    if (done % 25 === 0 || done === todo.length) console.log(`  … ${done}/${todo.length}`);
  }

  console.log(`\nUploaded ${done} object(s).`);
  console.log("The published projection (manifest/index/search) is NOT restored here —");
  console.log("run `npm run publish:all`, which rebuilds it from Firestore.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
