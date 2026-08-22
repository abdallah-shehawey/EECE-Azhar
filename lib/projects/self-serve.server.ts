import "server-only";

// The authorization boundary for the two things a STUDENT can do to a
// graduation project on their own: create one, or join one that already
// exists in their cohort. Both are gated on settings/site.autoApprove — with
// it off, projects are the admin's alone and these paths refuse outright,
// which is the behaviour the site shipped with.
//
// Kept in one module because create and join must agree on every clause. They
// are the same permission asked two ways, and the failure mode of letting
// them drift is a student getting in through whichever one was updated last.
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { getSiteSettings } from "@/lib/settings.server";
import type { AuthedUser } from "@/lib/auth/require-admin.server";
import type { Project, ProjectTeamMember, Student } from "@/lib/schema";

export class SelfServeError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409,
    message: string
  ) {
    super(message);
  }
}

export interface SelfServeActor {
  studentId: string;
  student: Student;
}

/**
 * The caller's own claimed yearbook card, plus proof that self-service project
 * actions are open right now. Throws SelfServeError with a message written for
 * the student, not for a log.
 */
export async function requireSelfServeStudent(user: AuthedUser): Promise<SelfServeActor> {
  const settings = await getSiteSettings();
  if (!settings.autoApprove) {
    throw new SelfServeError(
      403,
      "Graduation projects are added by an admin. Ask them to add yours — once it's added you'll be able to edit it yourself."
    );
  }
  const snap = await adminDb.collection("students").where("ownerUid", "==", user.uid).limit(1).get();
  const doc = snap.docs[0];
  if (!doc) {
    throw new SelfServeError(403, "Create your profile first — a graduation project is attached to your yearbook card.");
  }
  return { studentId: doc.id, student: doc.data() as Student };
}

/**
 * One graduation project per student, on the self-service paths only.
 *
 * This is not a policy invented here — it is a schema invariant.
 * Student.graduationProject (lib/schema.ts) is ONE object, and
 * syncTeamDenormalization overwrites it wholesale, so a student on two
 * projects has a profile that shows whichever was saved last and a
 * /api/projects/sync-membership (which does `limit(1)`) that self-heals them
 * into an arbitrary one of the two. An admin may still put someone on a
 * second project — that path is unchanged, and an admin who does it can see
 * and undo it. A student doing it to themselves by accident cannot.
 *
 * Checked two independent ways because either index can be behind: the
 * membership array is the query the rest of the system trusts, and the
 * denormalized field on the card is what a project write leaves behind.
 */
export async function assertNoExistingProject(actor: SelfServeActor): Promise<void> {
  const already = "You're already on a graduation project. Ask a teammate or the admin to remove you from it first.";
  const pointer = actor.student.graduationProject?.id;
  if (pointer) {
    // Trust the pointer only as far as the document it names. A card can
    // outlive its project — /api/admin/projects/delete did not used to clear
    // this field — and a stale pointer here is indistinguishable from a real
    // membership to everything downstream, so it locked the student out of
    // creating OR joining anything, permanently, with a message telling them
    // to ask a teammate they no longer have. Clearing it costs one read on a
    // path that already does several, and it is the only place that sees the
    // contradiction: sync-membership never looks, because no project lists
    // them.
    const still = await adminDb.collection("projects").doc(pointer).get();
    if (still.exists) throw new SelfServeError(409, already);
    await adminDb.collection("students").doc(actor.studentId).update({
      graduationProject: FieldValue.delete(),
      updatedAt: Date.now(),
    });
    delete actor.student.graduationProject;
  }
  const snap = await adminDb
    .collection("projects")
    .where("memberStudentIds", "array-contains", actor.studentId)
    .limit(1)
    .get();
  if (!snap.empty) throw new SelfServeError(409, already);
}

export interface Cohort {
  gender: string;
  department: string;
  classYear: string;
}

export function cohortOf(rec: Pick<Project | Student, "gender" | "department" | "classYear">): Cohort {
  return {
    gender: String(rec.gender ?? ""),
    department: String(rec.department ?? ""),
    classYear: String(rec.classYear ?? ""),
  };
}

export function sameCohort(a: Cohort, b: Cohort): boolean {
  return a.gender === b.gender && a.department === b.department && a.classYear === b.classYear;
}

/**
 * Every team member a self-serve caller names must be a real student in the
 * caller's own cohort — Faculty-scope-spec.md §5, enforced here rather than
 * only in the picker. The picker already scopes its list, but the picker is
 * the client: without this a hand-built request could put anyone on the
 * faculty, on either campus, into a team.
 *
 * Returns the resolved student docs keyed by id so the caller can build team
 * entries from stored names rather than request-supplied ones.
 */
export async function resolveCohortMembers(
  studentIds: string[],
  cohort: Cohort
): Promise<Map<string, Student>> {
  const unique = [...new Set(studentIds.filter(Boolean))];
  const snaps = await Promise.all(unique.map((id) => adminDb.collection("students").doc(id).get()));
  const out = new Map<string, Student>();
  for (const snap of snaps) {
    if (!snap.exists) throw new SelfServeError(400, "One of the team members isn't on the yearbook any more.");
    const student = snap.data() as Student;
    if (!sameCohort(cohortOf(student), cohort)) {
      throw new SelfServeError(
        400,
        `${student.name} isn't in your cohort — a team is one campus, one department and one class year.`
      );
    }
    out.set(snap.id, student);
  }
  return out;
}

/**
 * The team a non-admin member's edit is allowed to produce.
 *
 * /api/projects/create resolves its team this way already; /api/projects/[id]/
 * update used to take `team` from the request verbatim, which made the editor's
 * cohort-scoped member picker a client-side courtesy rather than a rule. A
 * hand-built update could name any studentId on the site with any display
 * name, and syncTeamDenormalization would then stamp that project onto the
 * named student's card — overwriting the graduation project they are actually
 * on. Same permission, same enforcement, so the two cannot drift.
 *
 * Two deliberate asymmetries with create:
 *
 *  - The cohort checked against is the PROJECT's, not the caller's. A member
 *    edits the team of the project they are on, wherever an admin filed it.
 *  - Only NEWLY added members are cohort-checked. Faculty-scope-spec.md §4:
 *    an edit must never silently drop a member who no longer matches the
 *    scope, and refusing the whole save would be worse — it would freeze a
 *    team an admin had legitimately assembled across cohorts, or one whose
 *    scope was moved after the fact. Existing members are kept as stored.
 *
 * Names and uids always come from the stored student docs, never the request.
 */
export async function resolveTeamForUpdate(
  requested: ProjectTeamMember[] | undefined,
  existingTeam: ProjectTeamMember[],
  cohort: Cohort
): Promise<ProjectTeamMember[]> {
  if (!Array.isArray(requested)) return existingTeam;

  const existingById = new Map(existingTeam.map((m) => [m.studentId, m]));
  const wanted: string[] = [];
  for (const m of requested) {
    const id = String(m?.studentId ?? "");
    if (id && !wanted.includes(id)) wanted.push(id);
  }

  // memberUids is derived from the team, so a team of nobody is a project no
  // one — not even the person who just did it — can open the editor on again;
  // only an admin could undo it. The editor refuses this client-side already
  // ("Add at least one team member"), which is exactly why the server has to.
  if (wanted.length === 0) {
    throw new SelfServeError(400, "A project needs at least one team member.");
  }

  const snaps = await Promise.all(wanted.map((id) => adminDb.collection("students").doc(id).get()));
  const resolved = new Map<string, ProjectTeamMember>();

  for (const [i, snap] of snaps.entries()) {
    const id = wanted[i];
    const wasOnTeam = existingById.has(id);

    // The card is gone. Someone already on the team keeps their entry — their
    // name on this project is the last true thing known about them, and an
    // admin deleting a card must not make the team unable to save. A NEW
    // member with no card is simply not a person this site knows.
    if (!snap.exists) {
      if (wasOnTeam) {
        resolved.set(id, existingById.get(id)!);
        continue;
      }
      throw new SelfServeError(400, "One of the team members isn't on the yearbook any more.");
    }

    const student = snap.data() as Student;
    if (!wasOnTeam && !sameCohort(cohortOf(student), cohort)) {
      throw new SelfServeError(
        400,
        `${student.name} isn't in this project's cohort — a team is one campus, one department and one class year.`
      );
    }

    resolved.set(id, {
      studentId: id,
      name: student.name,
      leader: false,
      ...(student.ownerUid ? { uid: student.ownerUid } : {}),
    });
  }

  // Exactly one leader: the one this request named if they are on the resulting
  // team, else whoever already held it, else the first member. A team that
  // drops its own leader must not end up with none.
  const requestedLeader = requested.find((m) => m?.leader && resolved.has(String(m.studentId)))?.studentId;
  const keptLeader = existingTeam.find((m) => m.leader && resolved.has(m.studentId))?.studentId;
  const leaderId = String(requestedLeader ?? keptLeader ?? wanted[0] ?? "");

  return wanted.map((id) => ({ ...resolved.get(id)!, leader: id === leaderId }));
}
