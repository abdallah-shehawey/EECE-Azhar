import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireUser } from "@/lib/auth/require-admin.server";
import { PROJECT_LIMITS, cleanBody, cleanLine, cleanRepos, cleanTracks } from "@/lib/projects/content";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { syncTeamDenormalization, resolveMemberUids } from "@/lib/projects/team-sync.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import {
  SelfServeError,
  assertNoExistingProject,
  cohortOf,
  requireSelfServeStudent,
  resolveCohortMembers,
} from "@/lib/projects/self-serve.server";
import type { Gender, Project, ProjectRepo, ProjectTeamMember } from "@/lib/schema";

// Two callers, one route.
//
//   ADMIN — unchanged. They pick the scope and the team; the request is taken
//           as written, exactly as it always was.
//   STUDENT — only when settings/site.autoApprove is on (lib/schema.ts
//           SiteSettings). With it off this answers 403 and the site behaves
//           the way it shipped: "an admin creates the card, and team members
//           (once linked) edit it via /api/projects/[id]/update".
//
// A student's request is not trusted for the fields that decide WHERE the
// project lives or WHO is on it. The scope is taken from their own yearbook
// card, not the body, and every team member is re-read from Firestore and
// checked against that same cohort. What the body actually contributes for a
// student caller is the content: name, category, tracks, description, repo,
// supervisor.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  const callerIsAdmin = await isAdmin(user);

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

  // Bounded before anything is stored — every one of these lands in the public
  // cohort shard (lib/projects/content.ts).
  const name = cleanLine(body.name, PROJECT_LIMITS.name);
  if (!name) return NextResponse.json({ error: "Missing name" }, { status: 400 });

  let gender: Gender | undefined = body.gender;
  let department = body.department;
  let classYear = body.classYear;
  let team = body.team ?? [];

  if (!callerIsAdmin) {
    try {
      const actor = await requireSelfServeStudent(user);
      await assertNoExistingProject(actor);
      if (!(await rateLimit(`projectCreate_${user.uid}`, 5, 60 * 60 * 1000))) {
        return NextResponse.json({ error: "Too many projects created. Try again later." }, { status: 429 });
      }

      // The scope is theirs, full stop — a student cannot file a project on
      // the other campus, in another department, or in another class year,
      // whatever the body says.
      const cohort = cohortOf(actor.student);
      gender = actor.student.gender;
      department = cohort.department;
      classYear = cohort.classYear;

      // Names come from the STORED student docs, not the request: the team
      // entry's `name` is what the project card and the profile's team grid
      // render, and a request-supplied one could label someone else's card
      // with any text at all.
      const wanted = (body.team ?? []).map((m) => String(m?.studentId ?? "")).filter(Boolean);
      // The creator is always on their own project, and is the leader unless
      // the request already named one among the members it sent.
      if (!wanted.includes(actor.studentId)) wanted.unshift(actor.studentId);
      const members = await resolveCohortMembers(wanted, cohort);
      const leaderId =
        (body.team ?? []).find((m) => m?.leader && members.has(String(m.studentId)))?.studentId ?? actor.studentId;
      team = wanted.map((id) => ({
        studentId: id,
        name: members.get(id)!.name,
        leader: id === leaderId,
        ...(members.get(id)!.ownerUid ? { uid: members.get(id)!.ownerUid! } : {}),
      }));
    } catch (err) {
      if (err instanceof SelfServeError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
  }

  if (!gender || !department || !classYear) {
    return NextResponse.json({ error: "Missing name, gender, department or classYear" }, { status: 400 });
  }

  const memberUids = await resolveMemberUids(team);
  const repos = cleanRepos(body.repos !== undefined ? body.repos : body.repo);
  const now = Date.now();

  const project: Project = {
    name,
    slug: name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
    category: cleanLine(body.category, PROJECT_LIMITS.category),
    gender,
    classYear,
    department,
    tracks: cleanTracks(body.tracks),
    sortOrder: now,
    description: cleanBody(body.description, PROJECT_LIMITS.description),
    // The list is the field; `repo` is its first row, kept for every reader
    // still on the single-link shape (lib/schema.ts). `repos` wins when both
    // are sent — an old caller that only knows `repo` still works.
    repo: repos[0]?.url ?? "",
    repos,
    supervisor: cleanLine(body.supervisor, PROJECT_LIMITS.supervisor),
    team,
    memberUids,
    memberStudentIds: team.map((m) => m.studentId),
    createdAt: now,
    updatedAt: now,
  };

  const ref = adminDb.collection("projects").doc();
  await ref.set(project);

  await syncTeamDenormalization({
    projectId: ref.id,
    name: project.name,
    category: project.category,
    previousTeam: [],
    nextTeam: team,
  });

  await markDirty({ gender: project.gender, classYear: project.classYear, department: project.department });
  // Publish inline here rather than leaving it to the caller. The admin's
  // editor follows a save with its own /api/admin/publish-now, but a student
  // creating their own project can't call that route at all (it is admin-only)
  // — so without this their project would sit invisible until the cron, which
  // on Vercel Hobby is once a DAY. Best-effort: the dirty marker above stands
  // if it fails.
  const published = await publishScopeInline({
    gender: project.gender,
    classYear: project.classYear,
    department: project.department,
  });

  await appendProjectAudit({
    projectId: ref.id,
    actor: await resolveActor(user, callerIsAdmin),
    action: "create",
    changes: [{ field: "Name", from: "", to: project.name }],
  });

  return NextResponse.json({ success: true, projectId: ref.id, published });
}
