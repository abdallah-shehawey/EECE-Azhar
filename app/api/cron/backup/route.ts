import { NextResponse } from "next/server";
import { env } from "@/lib/env.server";
import { adminDb } from "@/lib/firebase/admin";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { buildBackup } from "@/lib/backup/dump";
import { listAllObjects, type AssetInventory } from "@/lib/backup/assets";

/**
 * The nightly backup endpoint. GitHub Actions calls it
 * (.github/workflows/backup.yml) and commits the JSON into a PRIVATE repo.
 *
 * Why the dump is produced here rather than by the workflow talking to
 * Firestore itself: the deployed function already holds the service-account
 * credentials, so the backup job needs no copy of them. The only secret GitHub
 * gets is a token for the backup repo — which means the credentials that can
 * WRITE the site and the credentials that can reach the BACKUPS are disjoint.
 * Whoever holds one set cannot destroy what the other set protects, and that
 * separation is the entire point of taking backups at all.
 *
 * Auth is the same shared CRON_SECRET the publish cron uses. Note what this
 * route hands anyone who has it: every student's email address and ownerUid.
 * It is a read of the whole database, so treat the secret as one.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!env.cronSecret || auth !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backup = await buildBackup(adminDb, env.firebaseAdmin.projectId);

  // The binary assets (photos, covers) live in R2 and their BYTES are not in
  // this file — inlining them would blow past the response limit within a
  // term's uploads. What ships instead is the inventory: every key with its
  // size, etag, and the public base URL they can be fetched from. The backup
  // workflow uses that to download the files themselves in a second pass, so
  // the photos are really kept and not merely listed.
  //
  // Best-effort on purpose: R2 being unreachable must not cost us the night's
  // database backup, which is the part that cannot be reconstructed at all.
  let assets: AssetInventory | null = null;
  let assetsError: string | null = null;
  try {
    assets = await listAllObjects(
      r2Client(),
      R2_BUCKET,
      process.env.NEXT_PUBLIC_R2_PUBLIC_BASE ?? ""
    );
  } catch (err) {
    assetsError = (err as Error)?.message ?? "unknown error";
    console.error("backup: R2 inventory failed", err);
  }

  return NextResponse.json({ ...backup, assets, assetsError });
}

// A backup that reads a cached copy of the database is not a backup.
export const dynamic = "force-dynamic";
export const revalidate = 0;
// The dump walks every collection plus a listCollections() per document. At
// this size that is comfortably under a second on a warm function, but the
// default ceiling leaves no room once a term's audit entries land.
export const maxDuration = 60;
