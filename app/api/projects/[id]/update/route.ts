import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireProjectMember } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { syncTeamDenormalization, resolveMemberUids } from "@/lib/projects/team-sync.server";
import { appendProjectAudit, diffProject, resolveActor } from "@/lib/projects/audit.server";
import type { Gender, Project, ProjectTeamMember } from "@/lib/schema";

// Any team member OR the admin may call this — requireProjectMember is the
// same boundary the thesis routes use. Structural fields (gender/department/
// classYear) only apply for an admin caller; a non-admin member's request
// silently keeps the existing scope, same as firestore.rules' onlyChanges
// list already enforces for the direct-client-write path elsewhere.
//
// Faculty-scope-spec.md §4: changing scope never silently drops team members
// who no longer match it — that's a data-loss trap. This route doesn't
// implement the "flag mismatched members" UI nicety yet; it just never
// removes anyone on a scope change alone.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const existing = auth.project as Project;
  const callerIsAdmin = await isAdmin(auth.user);

  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    category?: string;
    icon?: string;
    gender?: Gender;
    department?: string;
    classYear?: string;
    tracks?: string[];
    description?: string;
    repo?: string;
    supervisor?: string;
    team?: ProjectTeamMember[];
  };

  const nextTeam = body.team ?? existing.team ?? [];
  const memberUids = await resolveMemberUids(nextTeam);

  const updates: Partial<Project> = {
    name: body.name ?? existing.name,
    category: body.category ?? existing.category,
    icon: body.icon ?? existing.icon,
    tracks: body.tracks ?? existing.tracks,
    description: body.description ?? existing.description,
    repo: body.repo ?? existing.repo,
    supervisor: body.supervisor ?? existing.supervisor,
    team: nextTeam,
    memberUids,
    memberStudentIds: nextTeam.map((m) => m.studentId),
    updatedAt: Date.now(),
  };
  if (callerIsAdmin) {
    if (body.gender) updates.gender = body.gender;
    if (body.department) updates.department = body.department;
    if (body.classYear) updates.classYear = body.classYear;
  }

  await adminDb.collection("projects").doc(projectId).update(updates);

  await syncTeamDenormalization({
    projectId,
    name: updates.name!,
    category: updates.category!,
    icon: updates.icon,
    previousTeam: existing.team ?? [],
    nextTeam,
  });

  await markDirty({
    gender: updates.gender ?? existing.gender,
    classYear: updates.classYear ?? existing.classYear,
    department: updates.department ?? existing.department,
  });
  // The old scope also needs a recompute if it changed — otherwise its
  // shard keeps advertising a project that just moved out of it.
  if (
    (updates.gender && updates.gender !== existing.gender) ||
    (updates.department && updates.department !== existing.department) ||
    (updates.classYear && updates.classYear !== existing.classYear)
  ) {
    await markDirty({ gender: existing.gender, classYear: existing.classYear, department: existing.department });
  }

  // The trail records WHAT changed and WHO changed it — a bare "edit" by a
  // bare uid is what made the history pane unreadable. A save that changed
  // nothing appends nothing, so the log doesn't fill up with no-op entries.
  const changes = diffProject(existing, updates);
  if (changes.length) {
    await appendProjectAudit({
      projectId,
      actor: await resolveActor(auth.user, callerIsAdmin),
      action: "edit",
      changes,
    });
  }

  return NextResponse.json({ success: true });
}
