import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireProjectMember } from "@/lib/auth/require-admin.server";
import { del, isStagingKey } from "@/lib/thesis/r2-staging.server";
import { getProject, deleteProjectDoc } from "@/lib/thesis/project-doc.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import { asKind, KIND_LABEL, isPublishInFlight } from "@/lib/thesis/constants";
import { markDirty } from "@/lib/publish-queue.server";
import type { Project, ProjectDocument } from "@/lib/schema";

/* Take a document off the project. Open to the TEAM, not just the admin: a
 * team owns its own book, proposal and presentation, and the alternative —
 * mailing the admin to unpick a wrong upload — is how a wrong file stays up.
 * (/reject is the admin's version and stays what it is: a refusal, with a
 * reason the team then reads.)
 *
 * What this does NOT do is un-publish. A Zenodo record cannot be deleted and
 * an archive.org item is a support request, so once a document is out there
 * the copies stay out there; this clears the project's link to it and frees
 * the staged file. The UI says exactly that before it asks.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { projectId?: string; kind?: string };
  const { projectId } = body;
  const kind = asKind(body.kind);
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const project = auth.project as Project;
  const doc = project[kind] as ProjectDocument | undefined;
  if (!doc) return NextResponse.json({ error: "Nothing to remove" }, { status: 404 });

  // Mid-publish, the staged file is being streamed to an archive right now and
  // the record is about to be rewritten by that job — removing it here would
  // race it and leave a half-published document nobody can retry.
  if (isPublishInFlight(doc)) {
    return NextResponse.json({ error: "Publishing in progress — wait for it to finish or fail." }, { status: 409 });
  }

  await deleteProjectDoc(projectId, kind);

  // Only after the record is gone: while it existed, that key was the only
  // copy of the file this site could still hand to anyone.
  if (doc.r2Key && isStagingKey(doc.r2Key)) {
    try {
      await del(doc.r2Key);
    } catch (e) {
      console.warn("remove cleanup failed:", e instanceof Error ? e.message : e);
    }
  }

  await appendProjectAudit({
    projectId,
    actor: await resolveActor(auth.user, await isAdmin(auth.user)),
    action: `${kind}-remove`,
    changes: [
      {
        field: `${KIND_LABEL[kind][0].toUpperCase()}${KIND_LABEL[kind].slice(1)}`,
        from: doc.fileName ?? "",
        to: "",
      },
    ],
  });

  // The grid card's book chip is a derived R2 projection — a removed book has
  // to stop advertising itself there too.
  await markDirty({ gender: project.gender, classYear: project.classYear, department: project.department });

  const fresh = await getProject(projectId);
  return NextResponse.json({ success: true, kind, doc: fresh?.[kind] ?? null });
}
