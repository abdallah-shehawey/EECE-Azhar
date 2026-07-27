import "server-only";

// The ONE Firestore read the whole public site is allowed to make before a
// user opens a specific profile or project (Rewrite-architecture-plan.md
// §1.2 invariant #1, §10 acceptance: "opening a profile produces exactly one
// Firestore read"). Department display names are resolved from the R2
// manifest, not a second Firestore read — see resolveDepartmentName below.
import { adminDb } from "@/lib/firebase/admin";
import { fetchManifest } from "@/lib/client/r2-fetch";
import { COLLECTIONS, type Department, type Project, type Student } from "@/lib/schema";

export interface StudentWithId extends Student {
  id: string;
}

export interface ProjectWithId extends Project {
  id: string;
}

export async function getStudent(id: string): Promise<StudentWithId | null> {
  const snap = await adminDb.collection(COLLECTIONS.students).doc(id).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Student) };
}

export async function getProject(id: string): Promise<ProjectWithId | null> {
  const snap = await adminDb.collection(COLLECTIONS.projects).doc(id).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Project) };
}

let departmentsCache: Promise<Department[]> | null = null;

/** Department names for detail pages — sourced from the same R2 manifest the
 * public grid reads, not Firestore, so a profile/project view stays at
 * exactly one Firestore read regardless of how many detail pages render. */
async function departments(): Promise<Department[]> {
  departmentsCache ??= fetchManifest()
    .then((m) => m.departments)
    .catch(() => []);
  return departmentsCache;
}

export async function resolveDepartmentName(id: string): Promise<string> {
  const depts = await departments();
  return depts.find((d) => d.id === id)?.nameEn ?? id;
}

export interface ProfilePageData {
  profile: {
    id: string;
    name: string;
    photo?: string;
    color?: string;
    departmentName: string;
    classYear: string;
    tracks: string[];
    skills?: string[];
    social?: Student["social"];
    ownerUid?: string;
  };
  project: { id: string; name: string; category: string; icon?: string } | null;
}

/** One Firestore read total (Rewrite-architecture-plan.md §10 acceptance) —
 * the project preview comes off Student.graduationProject, a denormalized
 * field kept in sync by the team-membership route, never a second query. */
export async function loadProfilePageData(id: string): Promise<ProfilePageData | null> {
  const student = await getStudent(id);
  if (!student) return null;
  const departmentName = await resolveDepartmentName(student.department);
  return {
    profile: {
      id: student.id,
      name: student.name,
      photo: student.photo,
      color: student.color,
      departmentName,
      classYear: student.classYear,
      tracks: student.tracks ?? [],
      skills: student.skills,
      social: student.social,
      ownerUid: student.ownerUid,
    },
    project: student.graduationProject ?? null,
  };
}

export interface ProjectPageData {
  id: string;
  name: string;
  category: string;
  icon?: string;
  departmentName: string;
  classYear: string;
  tracks: string[];
  description: string;
  repo?: string;
  supervisor?: string;
  team: { studentId: string; name: string; leader: boolean }[];
  memberUids: Record<string, true>;
  thesis?: Project["thesis"];
  proposal?: Project["proposal"];
  presentation?: Project["presentation"];
}

/** One Firestore read total — the project doc already carries everything the
 * detail page needs (team member names are denormalized onto ProjectTeamMember). */
export async function loadProjectPageData(id: string): Promise<ProjectPageData | null> {
  const project = await getProject(id);
  if (!project) return null;
  const departmentName = await resolveDepartmentName(project.department);
  return {
    id: project.id,
    name: project.name,
    category: project.category,
    icon: project.icon,
    departmentName,
    classYear: project.classYear,
    tracks: project.tracks ?? [],
    description: project.description,
    repo: project.repo,
    supervisor: project.supervisor,
    team: project.team ?? [],
    memberUids: project.memberUids ?? {},
    thesis: project.thesis,
    proposal: project.proposal,
    presentation: project.presentation,
  };
}
