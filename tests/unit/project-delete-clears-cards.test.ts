/**
 * Deleting a graduation project must take it off the team's cards.
 *
 * This is a regression suite for a bug that was live on production: the delete
 * route removed projects/{id} and stopped there, leaving every member's
 * Student.graduationProject pointing at a document that no longer existed.
 * assertNoExistingProject reads that field BEFORE it queries the projects
 * collection, so all of those students were then refused both "create a
 * project" and "join a project" with
 *
 *     You're already on a graduation project. Ask a teammate or the admin to
 *     remove you from it first.
 *
 * — advice nobody could follow, because there was no teammate and no project
 * left to be removed from. The profile's GP tab stopped offering the button
 * too, so there was no way back through the interface either.
 *
 * Two independent guarantees are checked here, because either one alone leaves
 * somebody stuck: the delete route cleans up on the way out, and the
 * self-serve guard heals a card that was stranded before the fix shipped.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

let caller: { uid: string; email?: string } = { uid: "admin-uid", email: "shehawey9@gmail.com" };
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
  requireAdmin: async () => {
    if (!callerIsAdmin) throw new TestAuthError(403, "Admin access required");
    return caller;
  },
  isAdmin: async () => callerIsAdmin,
  requireProjectMember: async () => {
    throw new Error("not used in these tests");
  },
}));
vi.mock("@/lib/publish/inline.server", () => ({ publishScopeInline: async () => true }));
// Side effects that need credentials or a network. Each is best-effort in
// production too, so stubbing them exercises the same control flow.
vi.mock("@/lib/trash.server", () => ({ moveToTrash: async () => "trash-1" }));
vi.mock("@/lib/delete-guard.server", () => ({ guardDelete: async () => ({ ok: true }) }));
vi.mock("@/lib/notify.server", () => ({ notifyAdmin: async () => {} }));

const { POST: deleteProject } = await import("@/app/api/admin/projects/delete/route");
const { POST: createProject } = await import("@/app/api/projects/create/route");

const req = (body: unknown = {}) =>
  new Request("http://test.local/api", { method: "POST", body: JSON.stringify(body) });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

const COHORT = { gender: "male", department: "ece", classYear: "2026" };

function seedTeamProject() {
  db.seed("departments", "ece", {
    id: "ece",
    nameEn: "Electronics and Communications Engineering",
    genders: ["male", "female"],
    active: true,
    order: 10,
  });
  db.seed("settings", "site", { autoApprove: true, updatedAt: 1 });
  for (const [id, uid, name] of [
    ["stu-leader", "uid-leader", "Leader Student"],
    ["stu-member", "uid-member", "Member Student"],
  ] as const) {
    db.seed("students", id, {
      ...COHORT,
      name,
      slug: id,
      tracks: [],
      skills: [],
      social: {},
      sortOrder: 1,
      claimed: true,
      ownerUid: uid,
      createdAt: 1,
      updatedAt: 1,
      graduationProject: { id: "proj-1", name: "Old Project", category: "IoT" },
    });
  }
  db.seed("projects", "proj-1", {
    ...COHORT,
    name: "Old Project",
    category: "IoT",
    slug: "old-project",
    tracks: ["IoT"],
    description: "",
    repo: "",
    repos: [],
    supervisor: "",
    sortOrder: 1,
    team: [
      { studentId: "stu-leader", name: "Leader Student", leader: true, uid: "uid-leader" },
      { studentId: "stu-member", name: "Member Student", leader: false, uid: "uid-member" },
    ],
    memberUids: { "uid-leader": true, "uid-member": true },
    memberStudentIds: ["stu-leader", "stu-member"],
    createdAt: 1,
    updatedAt: 1,
  });
}

beforeEach(() => {
  db.reset();
  caller = { uid: "admin-uid", email: "shehawey9@gmail.com" };
  callerIsAdmin = true;
  seedTeamProject();
});

describe("deleting a project", () => {
  it("clears graduationProject from every member's card", async () => {
    const res = await json(await deleteProject(req({ projectId: "proj-1" })));
    expect(res.status).toBe(200);

    for (const id of ["stu-leader", "stu-member"]) {
      const card = (await db.collection("students").doc(id).get()).data();
      expect(card?.graduationProject, `${id} still points at the deleted project`).toBeUndefined();
    }
  });

  it("leaves the members able to create a new project afterwards", async () => {
    await deleteProject(req({ projectId: "proj-1" }));

    caller = { uid: "uid-member", email: "member@example.com" };
    callerIsAdmin = false;
    const res = await json(
      await createProject(req({ name: "A Fresh Start", category: "IoT", tracks: ["IoT"] }))
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.projectId).toBeTruthy();
  });

  it("does not fail when a member's card was already deleted", async () => {
    await db.collection("students").doc("stu-member").delete();
    const res = await json(await deleteProject(req({ projectId: "proj-1" })));
    expect(res.status).toBe(200);
    const leader = (await db.collection("students").doc("stu-leader").get()).data();
    expect(leader?.graduationProject).toBeUndefined();
  });

  it("still refuses a non-admin", async () => {
    caller = { uid: "uid-member" };
    callerIsAdmin = false;
    const res = await json(await deleteProject(req({ projectId: "proj-1" })));
    expect(res.status).toBe(403);
    expect((await db.collection("projects").doc("proj-1").get()).exists).toBe(true);
  });
});

describe("a card stranded before the fix", () => {
  it("heals itself instead of locking the student out forever", async () => {
    // Exactly the production state: the project is gone, the pointer is not.
    await db.collection("projects").doc("proj-1").delete();

    caller = { uid: "uid-member", email: "member@example.com" };
    callerIsAdmin = false;
    const res = await json(
      await createProject(req({ name: "Unstuck", category: "IoT", tracks: ["IoT"] }))
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const card = (await db.collection("students").doc("stu-member").get()).data();
    expect(card?.graduationProject?.id).toBe(res.body.projectId);
  });

  it("does NOT clear a pointer whose project is real", async () => {
    caller = { uid: "uid-member", email: "member@example.com" };
    callerIsAdmin = false;
    const res = await json(
      await createProject(req({ name: "Second Project", category: "IoT", tracks: ["IoT"] }))
    );
    expect(res.status).toBe(409);
    const card = (await db.collection("students").doc("stu-member").get()).data();
    expect(card?.graduationProject?.id).toBe("proj-1");
  });
});
