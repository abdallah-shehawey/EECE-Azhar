import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireProjectMember } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { syncTeamDenormalization, resolveMemberUids } from "@/lib/projects/team-sync.server";
import { appendProjectAudit, diffProject, resolveActor } from "@/lib/projects/audit.server";
import { SelfServeError, cohortOf, resolveTeamForUpdate } from "@/lib/projects/self-serve.server";
import { PROJECT_LIMITS, cleanBody, cleanLine, cleanRepos, cleanTracks } from "@/lib/projects/content";
import type { Gender, Project, ProjectRepo, ProjectTeamMember } from "@/lib/schema";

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
    gender?: Gender;
    department?: string;
    classYear?: string;
    tracks?: string[];
    description?: string;
    repo?: string;
    repos?: ProjectRepo[];
    supervisor?: string;
    team?: ProjectTeamMember[];
  };

  // The team is the one field a request cannot simply assert. An admin's is
  // taken as written (they pick the scope and the team, and can see and undo
  // what they did); a member's is re-read from Firestore and cohort-checked,
  // exactly as /api/projects/create does — see resolveTeamForUpdate for what
  // taking it verbatim allowed.
  let nextTeam: ProjectTeamMember[];
  if (callerIsAdmin) {
    nextTeam = body.team ?? existing.team ?? [];
  } else {
    try {
      nextTeam = await resolveTeamForUpdate(body.team, existing.team ?? [], cohortOf(existing));
    } catch (err) {
      if (err instanceof SelfServeError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
  }
  const memberUids = await resolveMemberUids(nextTeam);

  // The code links. A request that carries `repos` owns the whole list; one
  // that only carries the old single `repo` is speaking the pre-list shape, so
  // it is read as a one-row list rather than being dropped on the floor.
  // `repo` is written either way as a mirror of the first row — every shard
  // published before this field existed is still read through it (lib/schema.ts).
  const repos =
    body.repos !== undefined
      ? cleanRepos(body.repos)
      : body.repo !== undefined
        ? cleanRepos(body.repo)
        : (existing.repos ?? cleanRepos(existing.repo));

  // `?? existing` keeps a field the request didn't mention; a field it DID
  // mention is bounded before it is stored, because all of these are copied
  // into the public cohort shard (lib/projects/content.ts).
  const updates: Partial<Project> = {
    name: body.name === undefined ? existing.name : cleanLine(body.name, PROJECT_LIMITS.name) || existing.name,
    category: body.category === undefined ? existing.category : cleanLine(body.category, PROJECT_LIMITS.category),
    tracks: body.tracks === undefined ? existing.tracks : cleanTracks(body.tracks),
    description:
      body.description === undefined ? existing.description : cleanBody(body.description, PROJECT_LIMITS.description),
    repo: repos[0]?.url ?? "",
    repos,
    supervisor:
      body.supervisor === undefined ? existing.supervisor : cleanLine(body.supervisor, PROJECT_LIMITS.supervisor),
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
    previousTeam: existing.team ?? [],
    nextTeam,
  });

  const newScope = {
    gender: updates.gender ?? existing.gender,
    classYear: updates.classYear ?? existing.classYear,
    department: updates.department ?? existing.department,
  };
  await markDirty(newScope);
  // The old scope also needs a recompute if it changed — otherwise its
  // shard keeps advertising a project that just moved out of it.
  const scopeChanged =
    (updates.gender && updates.gender !== existing.gender) ||
    (updates.department && updates.department !== existing.department) ||
    (updates.classYear && updates.classYear !== existing.classYear);
  const oldScope = { gender: existing.gender, classYear: existing.classYear, department: existing.department };
  if (scopeChanged) await markDirty(oldScope);

  // Publish inline rather than waiting for the cron. A team member editing
  // their own project is the one case that used to sit behind the debounced
  // publisher — the admin's own edits already flushed immediately, so the
  // same edit appeared instantly for the admin and up to a day later for a
  // student. Best-effort: markDirty above stands if this fails.
  const published = await publishScopeInline(newScope);
  if (scopeChanged) await publishScopeInline(oldScope);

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

  return NextResponse.json({ success: true, published });
}
