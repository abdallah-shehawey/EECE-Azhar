import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { syncTeamDenormalization, resolveMemberUids } from "@/lib/projects/team-sync.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import type { Gender, Project, ProjectTeamMember } from "@/lib/schema";

// Admin-only — mirrors the old portal.js behaviour ("isNew is admin-only").
// Students don't create projects; an admin creates the card, and team
// members (once linked) edit it via /api/projects/[id]/update.
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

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

  if (!body.name || !body.gender || !body.department || !body.classYear) {
    return NextResponse.json({ error: "Missing name, gender, department or classYear" }, { status: 400 });
  }

  const team = body.team ?? [];
  const memberUids = await resolveMemberUids(team);
  const now = Date.now();

  const project: Project = {
    name: body.name,
    slug: body.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
    category: body.category ?? "",
    icon: body.icon,
    gender: body.gender,
    classYear: body.classYear,
    department: body.department,
    tracks: body.tracks ?? [],
    sortOrder: now,
    description: body.description ?? "",
    repo: body.repo,
    supervisor: body.supervisor,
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
    icon: project.icon,
    previousTeam: [],
    nextTeam: team,
  });

  await markDirty({ gender: project.gender, classYear: project.classYear, department: project.department });

  // Only an admin can reach this route, so the actor's role is settled.
  await appendProjectAudit({
    projectId: ref.id,
    actor: await resolveActor(admin, true),
    action: "create",
    changes: [{ field: "Name", from: "", to: project.name }],
  });

  return NextResponse.json({ success: true, projectId: ref.id });
}
