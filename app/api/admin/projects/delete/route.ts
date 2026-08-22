import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import { syncTeamDenormalization } from "@/lib/projects/team-sync.server";
import { moveToTrash } from "@/lib/trash.server";
import { guardDelete } from "@/lib/delete-guard.server";
import { notifyAdmin } from "@/lib/notify.server";
import type { Project } from "@/lib/schema";

/**
 * Delete a graduation project.
 *
 * This used to be a bare client-side deleteDoc() in public/portal.js
 * (adminDeleteProject), permitted by a `allow delete: if isAdmin()` rule. That
 * arrangement had no place to put a copy of what was being destroyed: the
 * browser held the only version of the document, and the moment the call
 * returned there was nothing left to restore from. Whoever reached an admin
 * session reached the delete, and the delete was final.
 *
 * Moving it here is what makes it survivable — the project is copied into
 * lib/trash.server.ts before it is removed, the deletion is rate-limited, and
 * an email goes out. firestore.rules now denies client deletes on
 * /projects outright, so this route is the only way a project can be removed
 * at all.
 *
 * Uploaded documents (book/proposal on Zenodo or the Internet Archive) are NOT
 * withdrawn — those are published, citable deposits with their own lifecycle.
 * Only the site's record of the project goes away.
 */
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const guard = await guardDelete(admin.uid);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: 429 });

  const { projectId } = (await request.json().catch(() => ({}))) as { projectId?: string };
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

  const ref = adminDb.collection("projects").doc(projectId);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "That project no longer exists" }, { status: 404 });
  const project = snap.data() as Project;

  // The audit entry goes in first, while projects/{id} still exists —
  // /projectAudit is append-only and outlives the project, so the trail keeps
  // who removed it even though the document it points at is about to vanish.
  const actor = await resolveActor(admin, true);
  await appendProjectAudit({
    projectId,
    actor,
    action: "delete",
    changes: [{ field: "Project", from: project.name || projectId, to: "deleted" }],
  });

  const trashId = await moveToTrash({
    kind: "project",
    label: project.name || projectId,
    deletedBy: { uid: admin.uid, email: admin.email ?? "" },
    docs: [{ path: "projects", id: projectId, data: project }],
    notes:
      "Restoring puts the project document back exactly as it was, team and " +
      "document links included. Run `npm run publish:all` afterwards so the " +
      "public site picks it up.",
  });

  await ref.delete();

  // Take the project off every member's card. Student.graduationProject is a
  // denormalized copy, and leaving it pointing at a document that no longer
  // exists is not cosmetic: assertNoExistingProject (lib/projects/
  // self-serve.server.ts) reads that field FIRST, before it looks at the
  // projects collection, so every former member was then refused both
  // /api/projects/create and /api/projects/[id]/join with "you're already on a
  // graduation project — ask a teammate or the admin to remove you from it",
  // advice nobody could act on: there was no teammate and no project left. The
  // profile's GP tab stopped offering "Add my graduation project" too, so there
  // was no way back through the UI either.
  //
  // syncTeamDenormalization already clears the field for anyone who leaves a
  // team, so an empty next team is exactly this case — and it skips cards that
  // no longer exist, so a member the admin deleted first can't fail the delete.
  // The mirror direction has always done this (/api/admin/students/delete takes
  // the person off every team); this side simply never did.
  await syncTeamDenormalization({
    projectId,
    name: project.name ?? "",
    category: project.category ?? "",
    previousTeam: project.team ?? [],
    nextTeam: [],
  });

  const scope = {
    gender: project.gender,
    classYear: project.classYear,
    department: project.department,
  };
  if (scope.gender && scope.classYear && scope.department) {
    await markDirty(scope);
    await publishScopeInline(scope);
  }

  void notifyAdmin({
    type: "delete",
    what: `Project: ${project.name || projectId}`,
    by: admin.email ?? admin.uid,
    detail: project.team?.length ? `${project.team.length} team member(s) were on it.` : undefined,
    trashId,
  });

  return NextResponse.json({ success: true, projectId, name: project.name, trashId });
}
