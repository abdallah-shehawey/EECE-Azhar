import "server-only";

// Reader for settings/site (lib/schema.ts SiteSettings) — the switch that
// decides whether a student's own submission publishes itself or waits for
// the admin.
//
// Every route that can publish something on a student's behalf reads this
// FRESH. There is deliberately no memo: the admin flipping the toggle has to
// take effect on the next submission, and a per-instance cache on a
// serverless runtime makes "when does it apply?" depend on which lambda the
// request lands in. One document get, on the few paths that need it, is not
// a cost worth that confusion.
import { adminDb } from "@/lib/firebase/admin";
import { COLLECTIONS, type SiteSettings } from "@/lib/schema";

export const SETTINGS_DOC_ID = "site";

export const DEFAULT_SITE_SETTINGS: SiteSettings = { autoApprove: false, updatedAt: 0 };

/**
 * Fails CLOSED. A missing document, a malformed one, or a Firestore error all
 * resolve to `autoApprove: false` — the review queue. The asymmetry is the
 * point: a submission held for review when it needn't have been is one click
 * of the admin's time, while an unreviewed profile published because a read
 * timed out is already on the public yearbook by the time anyone knows.
 */
export async function getSiteSettings(): Promise<SiteSettings> {
  try {
    const snap = await adminDb.collection(COLLECTIONS.settings).doc(SETTINGS_DOC_ID).get();
    if (!snap.exists) return { ...DEFAULT_SITE_SETTINGS };
    const data = snap.data() as Partial<SiteSettings> | undefined;
    return {
      // `=== true`, never truthiness: a stray string in this field must not
      // read as "publish everything without review".
      autoApprove: data?.autoApprove === true,
      updatedAt: Number(data?.updatedAt) || 0,
      updatedByUid: typeof data?.updatedByUid === "string" ? data.updatedByUid : undefined,
    };
  } catch (err) {
    console.error("settings/site read failed — falling back to the review queue", err);
    return { ...DEFAULT_SITE_SETTINGS };
  }
}

export async function setAutoApprove(autoApprove: boolean, updatedByUid: string): Promise<SiteSettings> {
  const next: SiteSettings = { autoApprove, updatedAt: Date.now(), updatedByUid };
  await adminDb.collection(COLLECTIONS.settings).doc(SETTINGS_DOC_ID).set(next, { merge: true });
  return next;
}
