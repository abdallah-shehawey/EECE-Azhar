import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { del, isStagingKey } from "@/lib/thesis/r2-staging.server";
import { getProject, setProjectDoc, appendProjectAudit } from "@/lib/thesis/project-doc.server";
import { asKind, KIND_LABEL } from "@/lib/thesis/constants";
import type { ProjectDocument } from "@/lib/schema";

// ADMIN ONLY. The admin looked at the staged PDF and it isn't acceptable —
// deletes the staging object and resets the record so the team can upload
// again. Refuses once anything has been published: at that point an archive
// holds a copy and clearing the record here would only orphan the link.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    kind?: string;
    reason?: string;
  };
  const { projectId, reason } = body;
  const kind = asKind(body.kind);
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

  const project = await getProject(projectId);
  const doc = project?.[kind] as ProjectDocument | undefined;
  if (!project || !doc) return NextResponse.json({ error: "Nothing to reject" }, { status: 404 });

  if (doc.doi || doc.archiveUrl) {
    return NextResponse.json(
      { error: `This ${KIND_LABEL[kind]} is already published to a public archive and cannot be un-published from here.` },
      { status: 409 }
    );
  }
  if (doc.status === "publishing") {
    return NextResponse.json({ error: "Publishing in progress — wait for it to finish or fail." }, { status: 409 });
  }

  if (doc.r2Key && isStagingKey(doc.r2Key)) {
    try {
      await del(doc.r2Key);
    } catch (e) {
      console.warn("reject cleanup failed:", e instanceof Error ? e.message : e);
    }
  }

  // Reset to the empty/"none" state (ProjectDocument's default shape) but
  // keep the reason visible — the team needs to see WHY when they reopen
  // the editor, or a silently emptied field just looks like a bug.
  await setProjectDoc(projectId, kind, {
    status: "",
    doi: "",
    zenodoUrl: "",
    zenodoRecordId: "",
    archiveUrl: "",
    archiveIdentifier: "",
    downloadUrl: "",
    r2Key: "",
    fileName: "",
    sizeBytes: 0,
    error: String(reason || "Rejected by the admin.").slice(0, 300),
  });

  await appendProjectAudit(projectId, {
    uid: user.uid,
    action: kind === "thesis" ? "thesis-reject" : "proposal-reject",
    to: { reason: String(reason || "rejected").slice(0, 200) },
  });

  return NextResponse.json({ success: true });
}
