import "server-only";

// "Publish this cohort right now, and don't fail the caller if you can't."
//
// The public site renders from a static R2 projection, not from Firestore, so
// a Firestore write is invisible until a publisher run rebuilds that shard.
// The debounced cron is the general answer (Rewrite-architecture-plan.md
// §5.5) — but on Vercel Hobby its floor is once a DAY, and a change nobody
// sees for a day reads as a change that didn't save.
//
// Admin mutations already flushed inline (approve, delete, admin card save).
// The actions a STUDENT takes did not: their own project edit, and publishing
// their book/proposal/presentation. Those are exactly the writes whose author
// is standing there watching for the result, so they get the same treatment.
//
// markDirty() must already have been called by the caller: if this throws,
// the marker stands and the cron picks the cohort up, which is why every
// failure here is swallowed rather than propagated. The write it follows has
// already committed — failing the request over a slow projection rebuild
// would tell the user their save didn't happen when it did.
import { adminDb } from "@/lib/firebase/admin";
import { r2Client, R2_BUCKET } from "@/lib/r2.server";
import { runPublish } from "@/lib/publish/build";
import { readDirtyScopes, clearDirtyScopes } from "@/lib/publish-queue.server";
import { scopeKey, type CohortScope } from "@/lib/manifest";

export async function publishScopeInline(scope: CohortScope): Promise<boolean> {
  if (!scope?.gender || !scope?.classYear || !scope?.department) return false;
  try {
    const result = await runPublish({ db: adminDb, r2: r2Client(), bucket: R2_BUCKET }, [scope]);
    const published = result.scopesProcessed.length > 0;
    if (published) {
      const key = scopeKey(scope);
      const dirty = await readDirtyScopes();
      await clearDirtyScopes(dirty.filter((d) => scopeKey(d.scope) === key).map((d) => d.id));
    }
    return published;
  } catch (err) {
    console.error("inline publish failed, leaving the cohort dirty for the cron", err);
    return false;
  }
}
