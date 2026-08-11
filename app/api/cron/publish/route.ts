import { NextResponse } from "next/server";
import { env } from "@/lib/env.server";
import { adminDb } from "@/lib/firebase/admin";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { runPublish } from "@/lib/publish/build";
import { readDirtyScopes, clearDirtyScopes } from "@/lib/publish-queue.server";
import { finishPendingMirrors } from "@/lib/thesis/finish-mirrors.server";
import { sweepExpiredRateLimits } from "@/lib/rate-limit-sweep.server";
import { purgeExpiredTrash } from "@/lib/trash.server";
import { scopeKey } from "@/lib/manifest";

// The debounced publisher — Rewrite-architecture-plan.md §5.5. Vercel Hobby
// only allows DAILY cron schedules (confirmed against Vercel's current
// limits while wiring this up — Hobby rejects any expression more frequent
// than once/day at deploy time), which is too slow for the "~5 minutes"
// this route is designed around. vercel.json still registers this daily as
// a safety net that guarantees at least one flush a day even if nothing
// else calls it. For the real ~5-minute cadence, point a free external
// scheduler (GitHub Actions on a cron trigger, cron-job.org, etc.) at this
// same URL with the same Authorization header — Vercel's limit only
// applies to its own built-in cron feature, not to routes hit externally.
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!env.cronSecret || auth !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Finish any archive.org mirror still outstanding. This runs BEFORE the
  // early return below, and independently of whether anything is dirty: a
  // stalled mirror has nothing to do with a cohort needing a rebuild, and it
  // used to depend on a human opening the right project page to complete at
  // all (see lib/thesis/finish-mirrors.server.ts).
  const mirrors = await finishPendingMirrors().catch((err) => {
    console.error("cron: mirror retry failed", err);
    return [];
  });

  // Expired rate-limit windows, swept here for the same reason as the mirrors
  // above: it must not depend on anything being dirty. Firestore's own TTL
  // would be the right mechanism and is unavailable on this project's plan —
  // see lib/rate-limit-sweep.server.ts for the 403 that proves it.
  const rateLimitsSwept = await sweepExpiredRateLimits().catch((err) => {
    console.error("cron: rate-limit sweep failed", err);
    return 0;
  });

  // Deleted records age out of the trash here, and for the same reason as the
  // sweep above: Firestore's TTL policies are Blaze-only, so anything that
  // expires on this project has to be expired by something that runs whether
  // or not a human visits. A failure is logged and ignored — trash that lives
  // too long costs storage; a cron that dies here would also stop publishing.
  const trashPurged = await purgeExpiredTrash().catch((err) => {
    console.error("cron: trash purge failed", err);
    return 0;
  });

  const dirty = await readDirtyScopes();
  if (dirty.length === 0) {
    return NextResponse.json({ processed: 0, skipped: [], mirrors, rateLimitsSwept, trashPurged });
  }

  const result = await runPublish(
    { db: adminDb, r2: r2Client(), bucket: R2_BUCKET },
    dirty.map((d) => d.scope)
  );

  // Only clear markers runPublish actually handled (published or found
  // invalid) — anything it didn't get to (e.g. it threw partway through)
  // stays dirty so the next run retries it. §5.5.
  const handledKeys = new Set([
    ...result.scopesProcessed.map(scopeKey),
    ...result.scopesSkipped.map((s) => scopeKey(s.scope)),
  ]);
  const idsToClear = dirty.filter((d) => handledKeys.has(scopeKey(d.scope))).map((d) => d.id);
  await clearDirtyScopes(idsToClear);

  return NextResponse.json({
    processed: result.scopesProcessed.length,
    skipped: result.scopesSkipped,
    mirrors,
    rateLimitsSwept,
    trashPurged,
  });
}

export const dynamic = "force-dynamic";
