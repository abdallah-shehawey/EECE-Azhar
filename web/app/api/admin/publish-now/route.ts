import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { runPublish } from "@/lib/publish/build";
import { requireAdmin, AuthError } from "@/lib/auth/require-admin.server";
import { readDirtyScopes, clearDirtyScopes } from "@/lib/publish-queue.server";
import { scopeKey, type CohortScope } from "@/lib/manifest";

// The admin panel's "Publish now" button — §5.5's escape hatch for when
// someone doesn't want to wait for the debounced publisher. Body is either
// {} (flush whatever's currently dirty), { scope: "all" } (full rebuild —
// the recovery path, safe to run any time), or { scope: {gender, classYear,
// department} } (republish one cohort right now, e.g. right after approving
// a student).
export async function POST(request: Request) {
  try {
    await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const body = (await request.json().catch(() => ({}))) as { scope?: "all" | CohortScope };
  const deps = { db: adminDb, r2: r2Client(), bucket: R2_BUCKET };

  if (body.scope === "all") {
    const result = await runPublish(deps, "all");
    const dirty = await readDirtyScopes();
    await clearDirtyScopes(dirty.map((d) => d.id)); // a full rebuild supersedes every pending marker
    return NextResponse.json({
      processed: result.scopesProcessed.length,
      skipped: result.scopesSkipped,
    });
  }

  const dirty = await readDirtyScopes();
  const targetScopes = body.scope ? [body.scope] : dirty.map((d) => d.scope);
  if (targetScopes.length === 0) {
    return NextResponse.json({ processed: 0, skipped: [] });
  }

  const result = await runPublish(deps, targetScopes);

  const handledKeys = new Set([
    ...result.scopesProcessed.map(scopeKey),
    ...result.scopesSkipped.map((s) => scopeKey(s.scope)),
  ]);
  const idsToClear = dirty.filter((d) => handledKeys.has(scopeKey(d.scope))).map((d) => d.id);
  await clearDirtyScopes(idsToClear);

  return NextResponse.json({
    processed: result.scopesProcessed.length,
    skipped: result.scopesSkipped,
  });
}
