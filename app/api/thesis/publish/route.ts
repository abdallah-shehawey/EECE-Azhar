import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireProjectMember } from "@/lib/auth/require-admin.server";
import { del, getObjectStream, isStagingKey } from "@/lib/thesis/r2-staging.server";
import { patchProjectDoc, getProject as getProjectDoc } from "@/lib/thesis/project-doc.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import { publishToZenodo } from "@/lib/thesis/zenodo.server";
import { publishToArchive, ArchiveContentRejected } from "@/lib/thesis/archive.server";
import { asKind, KIND_LABEL, isPublishInFlight } from "@/lib/thesis/constants";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import type { Project, ProjectDocument } from "@/lib/schema";

// There is no admin approval gate: a team publishes its own book/proposal,
// and the browser calls this itself the moment /commit succeeds. The
// defences that remain are /commit's (real PDF, size bounds, project
// membership) plus /reject, which is a cleanup tool rather than a gate.
//
// ONE destination per invocation, deliberately:
//  1. Vercel functions cap at ~60s; streaming a 100 MB file to Zenodo and
//     then to IA in one call does not reliably fit.
//  2. Each destination gets its own retry — re-running only the IA half
//     after it fails is a click, not a re-upload.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    kind?: string;
    target?: "zenodo" | "ia";
  };
  const { projectId, target } = body;
  const kind = asKind(body.kind);
  const label = KIND_LABEL[kind];
  if (!projectId || (target !== "zenodo" && target !== "ia")) {
    return NextResponse.json({ error: "Missing projectId or target" }, { status: 400 });
  }

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const project = auth.project as Project;
  const doc = project[kind] as ProjectDocument | undefined;
  if (!doc?.r2Key || !isStagingKey(doc.r2Key)) {
    return NextResponse.json({ error: `No staged ${label} for this project` }, { status: 400 });
  }
  if (isPublishInFlight(doc)) {
    return NextResponse.json({ error: "Already publishing — wait for it to finish or fail." }, { status: 409 });
  }
  if (target === "zenodo" && doc.doi) {
    return NextResponse.json(
      { error: "Already on Zenodo. Use Replace to publish a new version." },
      { status: 409 }
    );
  }
  if (target === "ia" && doc.archiveUrl) {
    return NextResponse.json({ error: "Already mirrored on archive.org." }, { status: 409 });
  }
  // The IA item embeds the DOI as a cross-reference — mirroring before it
  // exists produces a record that points nowhere.
  if (target === "ia" && !doc.doi) {
    return NextResponse.json(
      { error: "Publish to Zenodo first — the mirror links back to the DOI." },
      { status: 409 }
    );
  }

  // Claim the job — a second click now gets the 409 above instead of
  // starting a duplicate upload to a public archive. The claim is STAMPED so
  // it can expire: this function can be killed (Vercel stops at 60s) between
  // here and either exit below, and an unstamped claim would then hold the
  // document hostage forever.
  await patchProjectDoc(projectId, kind, {
    status: "publishing",
    publishingSince: Date.now(),
    error: "",
    approvedByUid: doc.approvedByUid || auth.user.uid,
    approvedAt: doc.approvedAt || Date.now(),
  });

  try {
    const { body: stream, size } = await getObjectStream(doc.r2Key);

    if (target === "zenodo") {
      const result = await publishToZenodo({ project, doc, kind, stream, size });
      await patchProjectDoc(projectId, kind, {
        doi: result.doi,
        zenodoUrl: result.zenodoUrl,
        zenodoRecordId: result.zenodoRecordId,
        downloadUrl: result.downloadUrl,
        // Zenodo alone is "partial": live and citable, mirror outstanding.
        status: "partial",
        publishingSince: 0, // claim released
        error: "",
      });
    } else {
      const result = await publishToArchive({ project, projectId, doc, kind, stream, size });
      await patchProjectDoc(projectId, kind, {
        archiveIdentifier: result.archiveIdentifier,
        archiveUrl: result.archiveUrl,
        archiveDownloadUrl: result.archiveDownloadUrl,
        status: "published",
        publishingSince: 0, // claim released
        error: "",
      });
      // Both destinations hold a copy now — the ONLY place a staged file is
      // deleted on success.
      try {
        await del(doc.r2Key);
      } catch (e) {
        console.warn("staging cleanup failed:", e instanceof Error ? e.message : e);
      }
      await patchProjectDoc(projectId, kind, { r2Key: "" });
    }

    await appendProjectAudit({
      projectId,
      actor: await resolveActor(auth.user, await isAdmin(auth.user)),
      action: `${kind}-publish`,
      changes: [
        {
          field: `${label[0].toUpperCase()}${label.slice(1)}`,
          from: "",
          to: target === "zenodo" ? "published to Zenodo" : "mirrored on archive.org",
        },
      ],
    });

    // Card badges (content-plan.md §4.6) and the manifest's book state are
    // derived R2 projections — never published directly from here (§5.5).
    // Flushed inline too: a team publishes its own book, so the author is
    // watching for the badge to appear rather than waiting on the cron.
    const scope = { gender: project.gender, classYear: project.classYear, department: project.department };
    await markDirty(scope);
    await publishScopeInline(scope);

    const fresh = await getProjectDoc(projectId);
    return NextResponse.json({ success: true, kind, doc: fresh?.[kind] ?? null });
  } catch (e) {
    console.error(`thesis/publish (${target}) error:`, e instanceof Error ? e.message : e);
    // Roll back to something actionable and KEEP the staged file — deleting
    // it here would force a re-upload, the single worst outcome this
    // feature has.
    await patchProjectDoc(projectId, kind, {
      status: doc.doi ? "partial" : "failed",
      publishingSince: 0, // claim released
      error: String(e instanceof Error ? e.message : "Publish failed").slice(0, 300),
      // archive.org read the file and refused it: record that, so neither the
      // scheduled job nor the editor's retry button offers the same bytes again.
      ...(e instanceof ArchiveContentRejected ? { mirrorRejected: true } : {}),
    });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Publish failed" }, { status: 502 });
  }
}
