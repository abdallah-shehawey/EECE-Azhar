import "server-only";

// Finishes the archive.org half of any document left at "partial".
//
// Publishing is two legs: Zenodo (mints the DOI) then archive.org (the
// mirror, which embeds that DOI). The IA leg is the one that fails on its
// own — it rate-limits — and when it does, the document sits at "partial":
// live and citable, mirror outstanding.
//
// Nothing server-side used to retry that. The ONLY thing that finished a
// stalled mirror was a browser: public/thesis-upload.js fires one retry when
// somebody opens that project's editor and happens to see "partial". Two
// consequences, both bad. A project nobody opens stays half-archived
// indefinitely. And the retry runs as whoever opened the page, so the edit
// history credits the mirror to an unrelated person who was only looking —
// the site owner kept appearing as the publisher of other teams' documents.
//
// Running it here fixes both: it completes on a schedule with no human
// involved, and the audit entry it writes is attributed to the system rather
// than to a passer-by.
import { adminDb } from "@/lib/firebase/admin";
import { getObjectStream, isStagingKey, del } from "./r2-staging.server";
import { patchProjectDoc } from "./project-doc.server";
import { publishToArchive, ArchiveContentRejected } from "./archive.server";
import { appendProjectAudit } from "@/lib/projects/audit.server";
import { markDirty } from "@/lib/publish-queue.server";
import { KIND_LIST, KIND_LABEL, isPublishClaimStale, type ThesisKind } from "./constants";
import type { Project, ProjectDocument } from "@/lib/schema";

export interface MirrorResult {
  projectId: string;
  kind: ThesisKind;
  ok: boolean;
  error?: string;
}

/** The actor recorded for work no human triggered. Distinct from any real
 * uid so the history pane can never imply a person did this. */
const SYSTEM_ACTOR = {
  uid: "system",
  email: "",
  name: "Automatic backup",
  role: "admin" as const,
};

/**
 * `limit` is ONE by default, and that is not conservatism for its own sake:
 * a single IA upload streams the whole PDF through the function and can use
 * most of Vercel's 60s budget on its own — which is exactly why
 * /api/thesis/publish does one destination per invocation. Two in a row
 * would routinely time out, and a timeout mid-upload leaves the document
 * back at "partial" having burned the whole window.
 *
 * One per run is plenty: the scheduled caller fires every ~5 minutes
 * (.github/workflows/publish-cron.yml), so a backlog drains at ~288/day
 * against a faculty that produces a few dozen documents a year.
 */
export async function finishPendingMirrors(limit = 1): Promise<MirrorResult[]> {
  const snap = await adminDb.collection("projects").get();
  const jobs: { projectId: string; project: Project; kind: ThesisKind; doc: ProjectDocument }[] = [];

  for (const d of snap.docs) {
    const project = d.data() as Project;
    for (const kind of KIND_LIST) {
      const doc = project[kind] as ProjectDocument | undefined;
      // "partial" + a DOI + a staged file still present is exactly the state
      // the IA leg can resume from. Anything else is either finished, never
      // started, or mid-flight in another request.
      //
      // A STALE "publishing" claim counts as resumable too. It is what a run
      // killed mid-mirror leaves behind (the rollback below never got to
      // execute), and without this the document is invisible to the very job
      // that exists to finish it — the mirror would only ever resume if a
      // human noticed and clicked retry.
      if (!doc || (doc.status !== "partial" && !isPublishClaimStale(doc))) continue;
      if (!doc.doi || !doc.r2Key || !isStagingKey(doc.r2Key)) continue;
      // archive.org has already read this exact file and refused it. Re-offering
      // it every run streams a whole PDF out to earn the same 400 — and, before
      // this, overwrote the explanation the reader needs with an identical one
      // forever. It resumes on its own once Replace puts different bytes in
      // (setProjectDoc writes a fresh map, so the flag goes with the old file).
      if (doc.mirrorRejected) continue;
      jobs.push({ projectId: d.id, project, kind, doc });
    }
  }

  const results: MirrorResult[] = [];
  // Sequential and capped: each leg streams a whole PDF out, and archive.org
  // rate-limits — firing them all at once is what gets the account throttled.
  for (const job of jobs.slice(0, limit)) {
    const { projectId, project, kind, doc } = job;
    try {
      await patchProjectDoc(projectId, kind, { status: "publishing", publishingSince: Date.now(), error: "" });
      const { body: stream, size } = await getObjectStream(doc.r2Key!);
      const result = await publishToArchive({ project, projectId, doc, kind, stream, size });
      await patchProjectDoc(projectId, kind, {
        archiveIdentifier: result.archiveIdentifier,
        archiveUrl: result.archiveUrl,
        archiveDownloadUrl: result.archiveDownloadUrl,
        status: "published",
        publishingSince: 0, // claim released
        error: "",
      });
      // The public card is an R2 projection of this document, and Firestore
      // alone changes nothing there. /api/thesis/publish has always marked its
      // cohort dirty; this path did not, so a mirror finished HERE stayed
      // invisible — the card kept saying "mirror pending" until some unrelated
      // edit happened to republish the same cohort. Marking it before the
      // caller reads the queue means the very same cron run publishes it
      // (app/api/cron/publish: mirrors first, dirty scopes after).
      await markDirty({
        gender: project.gender,
        classYear: project.classYear,
        department: project.department,
      });
      try {
        await del(doc.r2Key!);
        await patchProjectDoc(projectId, kind, { r2Key: "" });
      } catch (e) {
        console.warn("staging cleanup failed:", e instanceof Error ? e.message : e);
      }
      await appendProjectAudit({
        projectId,
        actor: SYSTEM_ACTOR,
        action: `${kind}-publish`,
        changes: [
          {
            field: `${KIND_LABEL[kind][0].toUpperCase()}${KIND_LABEL[kind].slice(1)}`,
            from: "",
            to: "mirrored on archive.org",
          },
        ],
        via: "auto-retry",
      });
      results.push({ projectId, kind, ok: true });
    } catch (e) {
      const error = e instanceof Error ? e.message : "Mirror failed";
      // Back to "partial", never "failed": the DOI is live, so the only
      // outstanding work is still just the mirror — and the next run retries.
      // Unless archive.org rejected the file itself, in which case the next run
      // must NOT retry: flag it so the loop above skips it from here on.
      await patchProjectDoc(projectId, kind, {
        status: "partial",
        publishingSince: 0,
        error: error.slice(0, 300),
        ...(e instanceof ArchiveContentRejected ? { mirrorRejected: true } : {}),
      });
      results.push({ projectId, kind, ok: false, error });
    }
  }
  return results;
}
