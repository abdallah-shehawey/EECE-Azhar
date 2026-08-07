/**
 * /api/projects/[id]/update — what a team member's own edit may and may not do.
 *
 * This route is the one a STUDENT uses (their teammate's editor, not the admin
 * panel), and it writes with the Admin SDK, so firestore.rules never sees it:
 * the handler is the whole boundary. It shipped taking the `team` array from
 * the request verbatim, which meant the editor's cohort-scoped member picker
 * was the only thing stopping a hand-built request from naming any student on
 * the site — and syncTeamDenormalization then stamped this project onto that
 * student's card, replacing the graduation project they were actually on.
 *
 * Each case below is written as the thing a person can actually do.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

let caller: { uid: string; email?: string } = { uid: "nobody" };
let callerIsAdmin = false;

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
  // The real one admits an admin, or a uid in projects/{id}.memberUids.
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

const { POST: updateProject } = await import("@/app/api/projects/[id]/update/route");

const req = (body: unknown = {}) =>
  new Request("http://test.local/api", { method: "POST", body: JSON.stringify(body) });

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function seedStudent(id: string, over: Record<string, unknown> = {}) {
  db.seed("students", id, {
    name: `Student ${id}`,
    gender: "male",
    department: "ece",
    classYear: "2026",
    tracks: [],
    skills: [],
    social: {},
    slug: id,
    sortOrder: 1,
    claimed: true,
    ownerUid: `${id}-uid`,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });
  return id;
}

/** A project with two ece/2026 members, the first of them the leader. */
function seedProject(id = "proj-1", over: Record<string, unknown> = {}) {
  seedStudent("alice");
  seedStudent("bob");
  db.seed("projects", id, {
    name: "Ad Hoc Networks",
    slug: "ad-hoc-networks",
    category: "Networks",
    gender: "male",
    department: "ece",
    classYear: "2026",
    tracks: [],
    description: "original",
    sortOrder: 1,
    team: [
      { studentId: "alice", name: "Student alice", leader: true, uid: "alice-uid" },
      { studentId: "bob", name: "Student bob", leader: false, uid: "bob-uid" },
    ],
    memberUids: { "alice-uid": true, "bob-uid": true },
    memberStudentIds: ["alice", "bob"],
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });
  // Both cards point back at it, the way syncTeamDenormalization leaves them.
  seedStudent("alice", { graduationProject: { id, name: "Ad Hoc Networks", category: "Networks" } });
  seedStudent("bob", { graduationProject: { id, name: "Ad Hoc Networks", category: "Networks" } });
  return id;
}

async function project(id = "proj-1") {
  return (await db.collection("projects").doc(id).get()).data() as Record<string, unknown>;
}

async function student(id: string) {
  return (await db.collection("students").doc(id).get()).data() as Record<string, unknown>;
}

const teamIds = (p: Record<string, unknown>) =>
  ((p.team ?? []) as { studentId: string }[]).map((m) => m.studentId);

beforeEach(() => {
  db.reset();
  publishScopeInline.mockClear();
  caller = { uid: "bob-uid", email: "bob@example.com" };
  callerIsAdmin = false;
});

describe("who may edit at all", () => {
  it("refuses someone who is not on the team", async () => {
    seedProject();
    caller = { uid: "stranger-uid", email: "stranger@example.com" };
    const { status } = await json(await updateProject(req({ description: "mine now" }), params("proj-1")));
    expect(status).toBe(403);
    expect((await project()).description).toBe("original");
  });

  it("lets a plain member — not just the leader — edit the content", async () => {
    seedProject();
    const { status } = await json(
      await updateProject(req({ name: "Ad Hoc Networks", description: "rewritten" }), params("proj-1"))
    );
    expect(status).toBe(200);
    expect((await project()).description).toBe("rewritten");
  });

  it("publishes the edit immediately instead of waiting for the cron", async () => {
    seedProject();
    await updateProject(req({ description: "rewritten" }), params("proj-1"));
    expect(publishScopeInline).toHaveBeenCalled();
  });
});

describe("the project's code links", () => {
  it("stores the list, and mirrors the first one onto the old `repo` field", async () => {
    seedProject("proj-1", { repo: "https://github.com/team/old" });
    await updateProject(
      req({
        repos: [
          { url: "https://github.com/team/app", label: "Mobile app" },
          { url: "https://github.com/team/api" },
        ],
      }),
      params("proj-1")
    );
    const p = await project();
    expect(p.repos).toEqual([
      { url: "https://github.com/team/app", label: "Mobile app" },
      { url: "https://github.com/team/api" },
    ]);
    // Every shard published before `repos` existed is read through this.
    expect(p.repo).toBe("https://github.com/team/app");
  });

  it("still understands a caller that only knows the single `repo`", async () => {
    seedProject();
    await updateProject(req({ repo: "https://github.com/team/only" }), params("proj-1"));
    const p = await project();
    expect(p.repos).toEqual([{ url: "https://github.com/team/only" }]);
    expect(p.repo).toBe("https://github.com/team/only");
  });

  it("leaves the links alone when the request doesn't mention them", async () => {
    seedProject("proj-1", { repo: "https://github.com/team/old" });
    await updateProject(req({ description: "rewritten" }), params("proj-1"));
    expect((await project()).repo).toBe("https://github.com/team/old");
  });

  it("clears them when the team empties the block", async () => {
    seedProject("proj-1", { repo: "https://github.com/team/old" });
    await updateProject(req({ repos: [] }), params("proj-1"));
    const p = await project();
    expect(p.repos).toEqual([]);
    expect(p.repo).toBe("");
  });
});

describe("what a member's edit may do to the team", () => {
  it("adds a cohort-mate the picker offered", async () => {
    seedProject();
    seedStudent("carol");
    const { status } = await json(
      await updateProject(
        req({ team: [{ studentId: "alice", leader: true }, { studentId: "bob" }, { studentId: "carol" }] }),
        params("proj-1")
      )
    );
    expect(status).toBe(200);
    const p = await project();
    expect(teamIds(p)).toEqual(["alice", "bob", "carol"]);
    expect((p.memberStudentIds as string[])).toEqual(["alice", "bob", "carol"]);
    expect((p.memberUids as Record<string, boolean>)["carol-uid"]).toBe(true);
    // and the new member's card now points at this project
    expect((await student("carol")).graduationProject).toMatchObject({ id: "proj-1" });
  });

  it("removes a member, and clears the project off their card", async () => {
    seedProject();
    const { status } = await json(
      await updateProject(req({ team: [{ studentId: "alice", leader: true }] }), params("proj-1"))
    );
    expect(status).toBe(200);
    expect(teamIds(await project())).toEqual(["alice"]);
    expect((await student("bob")).graduationProject).toBeUndefined();
  });

  it("hands the leadership to another member", async () => {
    seedProject();
    await updateProject(
      req({ team: [{ studentId: "alice" }, { studentId: "bob", leader: true }] }),
      params("proj-1")
    );
    const team = (await project()).team as { studentId: string; leader: boolean }[];
    expect(team.find((m) => m.leader)?.studentId).toBe("bob");
    expect(team.filter((m) => m.leader)).toHaveLength(1);
  });

  it("keeps exactly one leader when the team drops the one it had", async () => {
    seedProject();
    await updateProject(req({ team: [{ studentId: "bob" }] }), params("proj-1"));
    const team = (await project()).team as { studentId: string; leader: boolean }[];
    expect(team.filter((m) => m.leader)).toHaveLength(1);
    expect(team[0].leader).toBe(true);
  });

  it("leaves the team alone when the request doesn't mention it", async () => {
    seedProject();
    await updateProject(req({ description: "text only" }), params("proj-1"));
    expect(teamIds(await project())).toEqual(["alice", "bob"]);
  });
});

describe("what a member's edit may NOT do to the team", () => {
  it("cannot add a student from another department", async () => {
    seedProject();
    seedStudent("dave", { department: "mech" });
    const { status, body } = await json(
      await updateProject(
        req({ team: [{ studentId: "alice", leader: true }, { studentId: "bob" }, { studentId: "dave" }] }),
        params("proj-1")
      )
    );
    expect(status).toBe(400);
    expect(String(body.error)).toMatch(/cohort/i);
    expect(teamIds(await project())).toEqual(["alice", "bob"]);
    // and the outsider's own card was never touched
    expect((await student("dave")).graduationProject).toBeUndefined();
  });

  it("cannot add a student from the other campus", async () => {
    seedProject();
    seedStudent("erin", { gender: "female" });
    const { status } = await json(
      await updateProject(req({ team: [{ studentId: "alice" }, { studentId: "erin" }] }), params("proj-1"))
    );
    expect(status).toBe(400);
    expect(teamIds(await project())).toEqual(["alice", "bob"]);
  });

  it("cannot add a student from another class year", async () => {
    seedProject();
    seedStudent("frank", { classYear: "2025" });
    const { status } = await json(
      await updateProject(req({ team: [{ studentId: "alice" }, { studentId: "frank" }] }), params("proj-1"))
    );
    expect(status).toBe(400);
  });

  it("cannot empty the team, which would leave the project editable by nobody", async () => {
    seedProject();
    const { status } = await json(await updateProject(req({ team: [] }), params("proj-1")));
    expect(status).toBe(400);
    expect(teamIds(await project())).toEqual(["alice", "bob"]);
  });

  it("cannot invent a member who has no yearbook card", async () => {
    seedProject();
    const { status } = await json(
      await updateProject(req({ team: [{ studentId: "alice" }, { studentId: "ghost" }] }), params("proj-1"))
    );
    expect(status).toBe(400);
  });

  it("cannot relabel a teammate with a name of its choosing", async () => {
    seedProject();
    await updateProject(
      req({ team: [{ studentId: "alice", name: "Someone Else Entirely", leader: true }, { studentId: "bob" }] }),
      params("proj-1")
    );
    const team = (await project()).team as { studentId: string; name: string }[];
    expect(team.find((m) => m.studentId === "alice")?.name).toBe("Student alice");
  });

  it("cannot move the project to another campus, department or year", async () => {
    seedProject();
    await updateProject(
      req({ gender: "female", department: "mech", classYear: "2030", description: "x" }),
      params("proj-1")
    );
    const p = await project();
    expect([p.gender, p.department, p.classYear]).toEqual(["male", "ece", "2026"]);
  });
});

describe("members who no longer match the project's scope", () => {
  it("keeps one who is already on the team, so the save is not frozen", async () => {
    // An admin filed this team across cohorts, or moved the project afterwards.
    seedProject();
    seedStudent("hana", { department: "mech" });
    await db.collection("projects").doc("proj-1").update({
      team: [
        { studentId: "alice", name: "Student alice", leader: true, uid: "alice-uid" },
        { studentId: "bob", name: "Student bob", leader: false, uid: "bob-uid" },
        { studentId: "hana", name: "Student hana", leader: false, uid: "hana-uid" },
      ],
      memberStudentIds: ["alice", "bob", "hana"],
    });
    const { status } = await json(
      await updateProject(
        req({
          description: "still editable",
          team: [{ studentId: "alice", leader: true }, { studentId: "bob" }, { studentId: "hana" }],
        }),
        params("proj-1")
      )
    );
    expect(status).toBe(200);
    expect(teamIds(await project())).toEqual(["alice", "bob", "hana"]);
    expect((await project()).description).toBe("still editable");
  });

  it("keeps a member whose card was deleted, rather than refusing the save", async () => {
    seedProject();
    await db.collection("students").doc("bob").delete();
    const { status } = await json(
      await updateProject(
        req({ description: "carry on", team: [{ studentId: "alice", leader: true }, { studentId: "bob" }] }),
        params("proj-1")
      )
    );
    expect(status).toBe(200);
    const team = (await project()).team as { studentId: string; name: string }[];
    expect(team.find((m) => m.studentId === "bob")?.name).toBe("Student bob");
  });
});

describe("the admin's own edit", () => {
  it("may still assemble a team across cohorts", async () => {
    seedProject();
    seedStudent("dave", { department: "mech" });
    callerIsAdmin = true;
    caller = { uid: "admin-uid", email: "admin@example.com" };
    const { status } = await json(
      await updateProject(
        req({ team: [{ studentId: "alice", name: "Student alice", leader: true }, { studentId: "dave", name: "Student dave" }] }),
        params("proj-1")
      )
    );
    expect(status).toBe(200);
    expect(teamIds(await project())).toEqual(["alice", "dave"]);
  });

  it("may move the project to another cohort", async () => {
    seedProject();
    callerIsAdmin = true;
    caller = { uid: "admin-uid", email: "admin@example.com" };
    await updateProject(req({ gender: "female", department: "mech", classYear: "2027" }), params("proj-1"));
    const p = await project();
    expect([p.gender, p.department, p.classYear]).toEqual(["female", "mech", "2027"]);
  });
});
