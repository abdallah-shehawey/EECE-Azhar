/**
 * /api/admin/students/delete — deleting a card must not leave wreckage behind.
 *
 * The client used to do this with two deleteDoc() calls and never touched the
 * project teams the person was on. That left a dead studentId in `team`, and
 * the next save to that project failed outright (update() on a missing
 * document is NOT_FOUND, and it was batched with the rest), so the team lost
 * the ability to edit their own project.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

let caller: { uid: string; email?: string } = { uid: "admin-uid", email: "admin@example.com" };
let callerIsAdmin = true;

class TestAuthError extends Error {
  constructor(
    public status: 401 | 403,
    message: string
  ) {
    super(message);
  }
}

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: db,
  getAdminAuth: async () => {
    throw new Error("not used in these tests");
  },
}));

vi.mock("firebase-admin/firestore", () => ({ FieldValue: FakeFieldValue }));

vi.mock("@/lib/auth/require-admin.server", () => ({
  AuthError: TestAuthError,
  requireUser: async () => caller,
  isAdmin: async () => callerIsAdmin,
  requireAdmin: async () => {
    if (!callerIsAdmin) throw new TestAuthError(403, "Admin access required");
    return caller;
  },
  // Needed by the update route, which the last case drives to prove the
  // project is still editable once a member's card has been deleted.
  requireProjectMember: async (_req: Request, projectId: string) => {
    const snap = await db.collection("projects").doc(projectId).get();
    if (!snap.exists) throw new TestAuthError(403, "You are not on this project");
    const project = snap.data() as Record<string, unknown>;
    if (callerIsAdmin) return { user: caller, project };
    if ((project.memberUids as Record<string, boolean>)?.[caller.uid] === true) return { user: caller, project };
    throw new TestAuthError(403, "You are not on this project");
  },
}));

const publishScopeInline = vi.fn(async () => true);
vi.mock("@/lib/publish/inline.server", () => ({ publishScopeInline: () => publishScopeInline() }));

const { POST: deleteStudent } = await import("@/app/api/admin/students/delete/route");
const { POST: updateProject } = await import("@/app/api/projects/[id]/update/route");

const req = (body: unknown = {}) => new Request("http://test.local/api", { method: "POST", body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function seedStudent(id: string, over: Record<string, unknown> = {}) {
  db.seed("students", id, {
    name: `Student ${id}`,
    gender: "male", department: "ece", classYear: "2026",
    tracks: [], skills: [], social: {}, slug: id, sortOrder: 1,
    claimed: true, ownerUid: `${id}-uid`, createdAt: 1, updatedAt: 1,
    ...over,
  });
  return id;
}

function seedProject(id: string, team: { studentId: string; leader?: boolean }[], over: Record<string, unknown> = {}) {
  db.seed("projects", id, {
    name: `Project ${id}`, slug: id, category: "Networks",
    gender: "male", department: "ece", classYear: "2026",
    tracks: [], description: "d", sortOrder: 1,
    team: team.map((m) => ({ studentId: m.studentId, name: `Student ${m.studentId}`, leader: !!m.leader, uid: `${m.studentId}-uid` })),
    memberUids: Object.fromEntries(team.map((m) => [`${m.studentId}-uid`, true])),
    memberStudentIds: team.map((m) => m.studentId),
    createdAt: 1, updatedAt: 1,
    ...over,
  });
  return id;
}

const project = async (id: string) => (await db.collection("projects").doc(id).get()).data() as Record<string, unknown>;
const teamIds = (p: Record<string, unknown>) => ((p.team ?? []) as { studentId: string }[]).map((m) => m.studentId);

beforeEach(() => {
  db.reset();
  publishScopeInline.mockClear();
  caller = { uid: "admin-uid", email: "admin@example.com" };
  callerIsAdmin = true;
  db.seed("profiles", "admin-uid", { uid: "admin-uid", isAdmin: true });
});

describe("who may delete", () => {
  it("refuses a non-admin", async () => {
    seedStudent("alice");
    callerIsAdmin = false;
    const { status } = await json(await deleteStudent(req({ studentId: "alice" })));
    expect(status).toBe(403);
    expect((await db.collection("students").doc("alice").get()).exists).toBe(true);
  });

  it("404s on a card that is already gone", async () => {
    const { status } = await json(await deleteStudent(req({ studentId: "ghost" })));
    expect(status).toBe(404);
  });
});

describe("what the delete takes with it", () => {
  it("removes the card and the account pointer", async () => {
    seedStudent("alice");
    db.seed("profiles", "alice-uid", { uid: "alice-uid", studentId: "alice" });
    const { status } = await json(await deleteStudent(req({ studentId: "alice" })));
    expect(status).toBe(200);
    expect((await db.collection("students").doc("alice").get()).exists).toBe(false);
    expect((await db.collection("profiles").doc("alice-uid").get()).exists).toBe(false);
  });

  it("takes the person off every project team they were on", async () => {
    seedStudent("alice");
    seedStudent("bob");
    seedProject("p1", [{ studentId: "alice", leader: true }, { studentId: "bob" }]);
    seedProject("p2", [{ studentId: "bob", leader: true }]);

    const { status, body } = await json(await deleteStudent(req({ studentId: "alice" })));
    expect(status).toBe(200);
    expect((body.projectsUpdated as unknown[]).length).toBe(1);

    const p1 = await project("p1");
    expect(teamIds(p1)).toEqual(["bob"]);
    expect(p1.memberStudentIds).toEqual(["bob"]);
    expect(p1.memberUids).toEqual({ "bob-uid": true });
    // untouched
    expect(teamIds(await project("p2"))).toEqual(["bob"]);
  });

  it("hands the leadership on when the deleted student held it", async () => {
    seedStudent("alice");
    seedStudent("bob");
    seedProject("p1", [{ studentId: "alice", leader: true }, { studentId: "bob" }]);
    await deleteStudent(req({ studentId: "alice" }));
    const team = (await project("p1")).team as { studentId: string; leader: boolean }[];
    expect(team.filter((m) => m.leader)).toHaveLength(1);
    expect(team[0].studentId).toBe("bob");
  });

  it("reports a team it emptied, so the admin is told", async () => {
    seedStudent("solo");
    seedProject("p1", [{ studentId: "solo", leader: true }]);
    const { body } = await json(await deleteStudent(req({ studentId: "solo" })));
    expect(body.emptiedProjects).toEqual(["Project p1"]);
    expect(teamIds(await project("p1"))).toEqual([]);
  });

  it("records the removal on each project's audit trail", async () => {
    seedStudent("alice");
    seedStudent("bob");
    seedProject("p1", [{ studentId: "alice", leader: true }, { studentId: "bob" }]);
    await deleteStudent(req({ studentId: "alice" }));
    const entries = await db.collection("projectAudit").doc("p1").collection("entries").get();
    expect(entries.size).toBe(1);
    const entry = entries.docs[0] as { data: () => Record<string, unknown> } | undefined;
    expect(entry?.data().action).toBe("member-remove");
  });

  it("republishes the student's cohort AND any project's cohort that differs", async () => {
    seedStudent("alice");
    seedStudent("bob", { department: "mech" });
    // An admin filed this project in another department from alice's card.
    seedProject("p1", [{ studentId: "alice", leader: true }, { studentId: "bob" }], { department: "mech" });
    await deleteStudent(req({ studentId: "alice" }));
    expect(publishScopeInline).toHaveBeenCalledTimes(2);
  });
});

describe("the project stays usable afterwards", () => {
  it("its team can still edit it — the regression this route exists to stop", async () => {
    seedStudent("alice");
    seedStudent("bob");
    seedProject("p1", [{ studentId: "alice", leader: true }, { studentId: "bob" }]);

    await deleteStudent(req({ studentId: "alice" }));

    // Now bob, a plain member, saves the project.
    caller = { uid: "bob-uid", email: "bob@example.com" };
    callerIsAdmin = false;
    const { status } = await json(await updateProject(req({ description: "still works" }), params("p1")));
    expect(status).toBe(200);
    expect((await project("p1")).description).toBe("still works");
  });
});
