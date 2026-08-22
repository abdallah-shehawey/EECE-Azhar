/**
 * The auto-approve feature, tested at the route level.
 *
 * settings/site.autoApprove changes who may publish a student profile and who
 * may create or join a graduation project. None of that is expressible in
 * firestore.rules — every one of these routes writes with the Admin SDK, which
 * bypasses rules entirely — so the route handlers ARE the security boundary
 * and this file is where it is checked.
 *
 * Each case is written as the thing a person (or a hand-built request) can
 * actually do, not as a call to an internal function.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

/** Whoever the next request is from. Set per test. */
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
  requireUser: async () => {
    if (!caller.uid) throw new TestAuthError(401, "Missing bearer token");
    return caller;
  },
  requireAdmin: async () => {
    if (!caller.uid) throw new TestAuthError(401, "Missing bearer token");
    if (!callerIsAdmin) throw new TestAuthError(403, "Admin access required");
    return caller;
  },
  isAdmin: async () => callerIsAdmin,
  requireProjectMember: async () => {
    throw new Error("not used in these tests");
  },
}));

// The publish pipeline needs R2 credentials and a live bucket. It is
// best-effort in production too (every caller swallows its failure), so
// stubbing it tests the same control flow the real thing produces on a bad
// day — and keeps this suite from ever touching a bucket.
const publishScopeInline = vi.fn(async () => true);
vi.mock("@/lib/publish/inline.server", () => ({ publishScopeInline: () => publishScopeInline() }));

const { POST: settingsPost, GET: settingsGet } = await import("@/app/api/settings/route");
const { POST: selfSubmit } = await import("@/app/api/students/self-submit/route");
const { POST: createProject } = await import("@/app/api/projects/create/route");
const { POST: joinProject } = await import("@/app/api/projects/[id]/join/route");

/* ── helpers ────────────────────────────────────────────────────────── */

const req = (body: unknown = {}) =>
  new Request("http://test.local/api", { method: "POST", body: JSON.stringify(body) });

async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function as(uid: string, email: string, admin = false) {
  caller = { uid, email };
  callerIsAdmin = admin;
}

const ADMIN = () => as("admin-uid", "shehawey9@gmail.com", true);

async function setAutoApprove(on: boolean) {
  const keep = { caller, callerIsAdmin };
  ADMIN();
  const res = await settingsPost(req({ autoApprove: on }));
  expect(res.status).toBe(200);
  caller = keep.caller;
  callerIsAdmin = keep.callerIsAdmin;
}

const PROFILE = {
  name: "Alice Student",
  gender: "male",
  department: "ece",
  classYear: "2026",
  tracks: ["Embedded Systems"],
  skills: ["C"],
  social: { github: "https://github.com/alice" },
};

/** A live card, as /api/students/self-submit would have written it. */
function seedStudent(id: string, over: Record<string, unknown> = {}) {
  db.seed("students", id, {
    name: "Seeded Student",
    gender: "male",
    department: "ece",
    classYear: "2026",
    tracks: [],
    skills: [],
    social: {},
    slug: id,
    sortOrder: 1,
    claimed: true,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });
  return id;
}

beforeEach(async () => {
  db.reset();
  publishScopeInline.mockClear();
  // Two departments, so "wrong campus" and "wrong cohort" are testable.
  db.seed("departments", "ece", {
    id: "ece",
    nameEn: "Electronics and Communications Engineering",
    genders: ["male", "female"],
    active: true,
    order: 10,
  });
  db.seed("departments", "mech", {
    id: "mech",
    nameEn: "Mechanical Engineering",
    genders: ["male"], // boys-only, like the real faculty
    active: true,
    order: 70,
  });
  as("nobody", "nobody@example.com");
});

/* ── the switch itself ──────────────────────────────────────────────── */

describe("/api/settings", () => {
  it("defaults to OFF when the document has never been written", async () => {
    const { body } = await json(await settingsGet());
    expect(body.autoApprove).toBe(false);
  });

  it("only an admin can flip it", async () => {
    as("alice", "alice@example.com");
    const denied = await json(await settingsPost(req({ autoApprove: true })));
    expect(denied.status).toBe(403);
    expect((await json(await settingsGet())).body.autoApprove).toBe(false);

    ADMIN();
    expect((await settingsPost(req({ autoApprove: true }))).status).toBe(200);
    expect((await json(await settingsGet())).body.autoApprove).toBe(true);
  });

  it("refuses a non-boolean rather than coercing it", async () => {
    ADMIN();
    // "false" is truthy. A route that coerced would turn auto-approve ON here.
    const res = await json(await settingsPost(req({ autoApprove: "false" })));
    expect(res.status).toBe(400);
    expect((await json(await settingsGet())).body.autoApprove).toBe(false);
  });

  it("records who changed it", async () => {
    ADMIN();
    await settingsPost(req({ autoApprove: true }));
    expect(db.peek("settings", "site")?.updatedByUid).toBe("admin-uid");
  });
});

/* ── registration ───────────────────────────────────────────────────── */

describe("registration with auto-approve OFF", () => {
  beforeEach(() => setAutoApprove(false));

  it("queues the submission and publishes nothing", async () => {
    as("alice", "Alice@Example.com");
    const { status, body } = await json(await selfSubmit(req(PROFILE)));
    expect(status).toBe(200);
    expect(body.live).toBe(false);
    expect(db.all("students")).toHaveLength(0);
    expect(publishScopeInline).not.toHaveBeenCalled();

    const pending = db.peek("pending", body.pendingId as string)!;
    expect(pending.status).toBe("pending");
    expect(pending.submittedByUid).toBe("alice");
    // The claim address is what /api/admin/approve copies onto the card, so it
    // is normalized here rather than stored as the account happens to spell it.
    expect(pending.submittedByEmail).toBe("alice@example.com");
    expect(pending.payload.name).toBe("Alice Student");
  });

  it("revising a queued submission rewrites it instead of stacking a second", async () => {
    as("alice", "alice@example.com");
    const first = await json(await selfSubmit(req(PROFILE)));
    const second = await json(await selfSubmit(req({ ...PROFILE, name: "Alice Renamed" })));

    expect(second.body.pendingId).toBe(first.body.pendingId);
    expect(db.all("pending")).toHaveLength(1);
    expect(db.peek("pending", first.body.pendingId as string)!.payload.name).toBe("Alice Renamed");
  });

  it("keeps createdAt from the first submission, so the queue stays in order", async () => {
    as("alice", "alice@example.com");
    const first = await json(await selfSubmit(req(PROFILE)));
    const createdAt = db.peek("pending", first.body.pendingId as string)!.createdAt;
    await selfSubmit(req({ ...PROFILE, name: "Alice Renamed" }));
    expect(db.peek("pending", first.body.pendingId as string)!.createdAt).toBe(createdAt);
  });
});

describe("registration with auto-approve ON", () => {
  beforeEach(() => setAutoApprove(true));

  it("creates a live, claimed card and publishes its cohort", async () => {
    as("alice", "Alice@Example.com");
    const { status, body } = await json(await selfSubmit(req(PROFILE)));
    expect(status).toBe(200);
    expect(body.live).toBe(true);

    const card = db.peek("students", body.studentId as string)!;
    expect(card.name).toBe("Alice Student");
    expect(card.ownerUid).toBe("alice");
    expect(card.claimed).toBe(true);
    expect(card.email).toBe("alice@example.com");
    expect(card.slug).toBeTruthy();
    expect(db.peek("profiles", "alice")?.studentId).toBe(body.studentId);
    // Queued only, and the site would show nothing until the daily cron.
    expect(publishScopeInline).toHaveBeenCalled();
    expect(db.peek("publishQueue", "male_2026_ece")).toBeTruthy();
  });

  it("gives two students with the same name different profile URLs", async () => {
    as("alice", "alice@example.com");
    const a = await json(await selfSubmit(req(PROFILE)));
    as("alice2", "alice2@example.com");
    const b = await json(await selfSubmit(req(PROFILE)));

    const slugA = db.peek("students", a.body.studentId as string)!.slug;
    const slugB = db.peek("students", b.body.studentId as string)!.slug;
    expect(slugA).not.toBe(slugB);
  });

  it("resolves a submission the student had already queued", async () => {
    as("alice", "alice@example.com");
    await setAutoApprove(false);
    const queued = await json(await selfSubmit(req(PROFILE)));
    await setAutoApprove(true);
    await selfSubmit(req(PROFILE));

    // Otherwise the admin is left reviewing someone who is already live.
    expect(db.peek("pending", queued.body.pendingId as string)!.status).toBe("approved");
  });
});

describe("what a submission may not do", () => {
  beforeEach(() => setAutoApprove(true));

  it("refuses a department that doesn't exist", async () => {
    as("alice", "alice@example.com");
    const res = await json(await selfSubmit(req({ ...PROFILE, department: "hogwarts" })));
    expect(res.status).toBe(400);
    expect(db.all("students")).toHaveLength(0);
  });

  it("refuses a department the chosen campus doesn't offer", async () => {
    // The publisher skips a cohort like this, so the card would be written,
    // charged for, and never appear anywhere.
    as("alice", "alice@example.com");
    const res = await json(await selfSubmit(req({ ...PROFILE, gender: "female", department: "mech" })));
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/girls/i);
  });

  it("refuses a class year that isn't four digits", async () => {
    as("alice", "alice@example.com");
    expect((await selfSubmit(req({ ...PROFILE, classYear: "26" }))).status).toBe(400);
  });

  it("refuses an empty name", async () => {
    as("alice", "alice@example.com");
    expect((await selfSubmit(req({ ...PROFILE, name: "   " }))).status).toBe(400);
  });

  it("cannot move an existing card to another campus, department or year", async () => {
    as("alice", "alice@example.com");
    const created = await json(await selfSubmit(req(PROFILE)));
    const id = created.body.studentId as string;

    await selfSubmit(req({ ...PROFILE, name: "Renamed", gender: "female", department: "mech", classYear: "2019" }));

    const card = db.peek("students", id)!;
    expect(card.name).toBe("Renamed"); // the parts they own DO change
    expect(card.gender).toBe("male"); // …the shard-deciding parts do not
    expect(card.department).toBe("ece");
    expect(card.classYear).toBe("2026");
  });

  it("cannot point a card at another account's photo or an off-site image", async () => {
    as("alice", "alice@example.com");
    const created = await json(await selfSubmit(req({ ...PROFILE, photo: "u/bob/photo-1.webp" })));
    const id = created.body.studentId as string;
    expect(db.peek("students", id)!.photo).toBe("");

    // …but its own upload is accepted, and survives an unrelated edit.
    await selfSubmit(req({ ...PROFILE, photo: "u/alice/photo-9.webp" }));
    expect(db.peek("students", id)!.photo).toBe("u/alice/photo-9.webp");
    await selfSubmit(req({ ...PROFILE, name: "Alice Again", photo: "u/alice/photo-9.webp" }));
    expect(db.peek("students", id)!.photo).toBe("u/alice/photo-9.webp");
  });

  it("never stores a cover, and clears one a record still carries", async () => {
    // The banner is generated from the record (public/default-cover.js), so no
    // save may set one — not another account's key, not an off-site URL, and
    // not even an object this account really did upload. The seeded record
    // stands in for the two students who had a cover before uploads were
    // removed: their next save has to drop it rather than carry it forward.
    const id = seedStudent("covered-1", { ownerUid: "alice", cover: "u/alice/cover-old.webp" });
    as("alice", "alice@example.com");

    await selfSubmit(req({ ...PROFILE, cover: "u/alice/cover-1.webp" }));
    expect(db.peek("students", id)!.cover).toBe("");

    await selfSubmit(req({ ...PROFILE, cover: "https://evil.example/tracker.png" }));
    expect(db.peek("students", id)!.cover).toBe("");
  });

  it("keeps a legacy bucket-root photo through an unrelated edit", async () => {
    // Records written before /api/upload owned the key namespace point at bare
    // filenames. Re-saving a profile must not wipe the picture.
    const id = seedStudent("legacy-1", { ownerUid: "alice", photo: "ahmed-lx8k2j.webp" });
    as("alice", "alice@example.com");
    await selfSubmit(req({ ...PROFILE, name: "Legacy Edited", photo: "ahmed-lx8k2j.webp" }));
    expect(db.peek("students", id)!.photo).toBe("ahmed-lx8k2j.webp");
  });

  it("drops unknown social platforms and keeps the known ones", async () => {
    as("alice", "alice@example.com");
    const created = await json(
      await selfSubmit(req({ ...PROFILE, social: { github: "https://github.com/a", evil: "x", linkedin: "" } }))
    );
    const social = db.peek("students", created.body.studentId as string)!.social;
    expect(social).toEqual({ github: "https://github.com/a" });
  });

  it("an already-live student stays live after the queue is switched back on", async () => {
    as("alice", "alice@example.com");
    const created = await json(await selfSubmit(req(PROFILE)));
    await setAutoApprove(false);

    const edit = await json(await selfSubmit(req({ ...PROFILE, name: "Still Live" })));
    expect(edit.body.live).toBe(true);
    expect(db.peek("students", created.body.studentId as string)!.name).toBe("Still Live");
    expect(db.all("pending")).toHaveLength(0);
  });
});

/* ── creating a project ─────────────────────────────────────────────── */

describe("creating a graduation project", () => {
  it("is refused for a student while auto-approve is OFF", async () => {
    await setAutoApprove(false);
    seedStudent("alice-card", { ownerUid: "alice" });
    as("alice", "alice@example.com");

    const res = await json(await createProject(req({ name: "Sneaky", gender: "male", department: "ece", classYear: "2026" })));
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toMatch(/admin/i);
    expect(db.all("projects")).toHaveLength(0);
  });

  it("is still allowed for the admin while auto-approve is OFF", async () => {
    await setAutoApprove(false);
    ADMIN();
    const res = await json(
      await createProject(req({ name: "Admin Project", gender: "male", department: "ece", classYear: "2026", team: [] }))
    );
    expect(res.status).toBe(200);
    expect(db.peek("projects", res.body.projectId as string)!.name).toBe("Admin Project");
  });

  it("is refused for an account with no yearbook card", async () => {
    await setAutoApprove(true);
    as("ghost", "ghost@example.com");
    const res = await json(await createProject(req({ name: "No Card" })));
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toMatch(/profile/i);
  });

  it("files a student's project under their OWN cohort, whatever the request claims", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice", name: "Alice Real Name" });
    as("alice", "alice@example.com");

    const res = await json(
      await createProject(
        req({
          name: "Autonomous Delivery Robot",
          category: "Robotics",
          tracks: ["Embedded Systems"],
          // All four of these are lies the route must ignore.
          gender: "female",
          department: "mech",
          classYear: "2019",
          team: [{ studentId: "alice-card", name: "Someone Else Entirely", leader: true }],
        })
      )
    );
    expect(res.status).toBe(200);

    const project = db.peek("projects", res.body.projectId as string)!;
    expect(project.gender).toBe("male");
    expect(project.department).toBe("ece");
    expect(project.classYear).toBe("2026");
    // The team label is what the card and profile render — it comes from the
    // stored card, so a request cannot caption someone else's tile.
    expect(project.team).toHaveLength(1);
    expect(project.team[0].name).toBe("Alice Real Name");
    expect(project.team[0].uid).toBe("alice");
    expect(project.memberUids).toEqual({ alice: true });
    expect(project.memberStudentIds).toEqual(["alice-card"]);
    // The profile's project tab reads this, not a second query.
    expect(db.peek("students", "alice-card")!.graduationProject.id).toBe(res.body.projectId);
    expect(publishScopeInline).toHaveBeenCalled();
  });

  it("adds the creator to the team even if they left themselves off it", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice" });
    as("alice", "alice@example.com");
    const res = await json(await createProject(req({ name: "Solo", category: "X", tracks: ["AI"], team: [] })));
    expect(db.peek("projects", res.body.projectId as string)!.memberStudentIds).toEqual(["alice-card"]);
  });

  it("refuses a teammate from a different cohort", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice" });
    seedStudent("outsider-card", { ownerUid: "outsider", name: "Other Cohort", classYear: "2025" });
    as("alice", "alice@example.com");

    const res = await json(
      await createProject(req({ name: "Mixed", team: [{ studentId: "outsider-card", name: "x", leader: false }] }))
    );
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/cohort/i);
    expect(db.all("projects")).toHaveLength(0);
  });

  it("refuses a teammate who isn't on the yearbook at all", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice" });
    as("alice", "alice@example.com");
    const res = await json(
      await createProject(req({ name: "Ghost Team", team: [{ studentId: "nope", name: "x", leader: false }] }))
    );
    expect(res.status).toBe(400);
    expect(db.all("projects")).toHaveLength(0);
  });

  it("refuses a second project for a student already on one", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice" });
    as("alice", "alice@example.com");
    await createProject(req({ name: "First", category: "X", tracks: ["AI"] }));

    const res = await json(await createProject(req({ name: "Second", category: "X", tracks: ["AI"] })));
    expect(res.status).toBe(409);
    expect(db.all("projects")).toHaveLength(1);
  });

  it("writes an audit entry naming the creator", async () => {
    await setAutoApprove(true);
    seedStudent("alice-card", { ownerUid: "alice", name: "Alice Real Name" });
    db.seed("profiles", "alice", { uid: "alice", studentId: "alice-card" });
    as("alice", "alice@example.com");
    const res = await json(await createProject(req({ name: "Logged", category: "X", tracks: ["AI"] })));

    const entries = db.all(`projectAudit/${res.body.projectId}/entries`);
    expect(entries).toHaveLength(1);
    expect(entries[0][1].action).toBe("create");
    expect(entries[0][1].uid).toBe("alice");
    expect(entries[0][1].role).toBe("member");
    expect(entries[0][1].name).toBe("Alice Real Name");
  });
});

/* ── joining a project ──────────────────────────────────────────────── */

describe("joining an existing graduation project", () => {
  async function seedProject(over: Record<string, unknown> = {}) {
    db.seed("projects", "proj-1", {
      name: "Autonomous Delivery Robot",
      slug: "autonomous-delivery-robot",
      category: "Robotics",
      gender: "male",
      department: "ece",
      classYear: "2026",
      tracks: ["Embedded Systems"],
      description: "",
      sortOrder: 1,
      team: [{ studentId: "alice-card", name: "Alice", leader: true, uid: "alice" }],
      memberUids: { alice: true },
      memberStudentIds: ["alice-card"],
      createdAt: 1,
      updatedAt: 1,
      ...over,
    });
    seedStudent("alice-card", { ownerUid: "alice", name: "Alice" });
  }

  it("is refused while auto-approve is OFF", async () => {
    await setAutoApprove(false);
    await seedProject();
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob" });
    as("bob", "bob@example.com");

    const res = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(res.status).toBe(403);
    expect(db.peek("projects", "proj-1")!.team).toHaveLength(1);
  });

  it("adds the caller as a plain member and unlocks editing", async () => {
    await setAutoApprove(true);
    await seedProject();
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob Teammate" });
    as("bob", "bob@example.com");

    const res = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(res.status).toBe(200);

    const project = db.peek("projects", "proj-1")!;
    expect(project.team).toHaveLength(2);
    expect(project.team[1].name).toBe("Bob Teammate");
    // Leadership is a claim about an existing team — joining never takes it.
    expect(project.team[1].leader).toBe(false);
    expect(project.team[0].leader).toBe(true);
    // memberUids is what both firestore.rules and the published shard use to
    // decide whether "Edit project" appears.
    expect(project.memberUids).toEqual({ alice: true, bob: true });
    expect(project.memberStudentIds).toEqual(["alice-card", "bob-card"]);
    expect(db.peek("students", "bob-card")!.graduationProject.id).toBe("proj-1");
    // Without an immediate publish the joiner stares at their own project with
    // no way in until the next cron — once a day on Hobby.
    expect(publishScopeInline).toHaveBeenCalled();
  });

  it("is idempotent — a double tap is success, not an error", async () => {
    await setAutoApprove(true);
    await seedProject();
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob" });
    as("bob", "bob@example.com");

    await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) });
    const again = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(again.status).toBe(200);
    expect(again.body.alreadyMember).toBe(true);
    expect(db.peek("projects", "proj-1")!.team).toHaveLength(2);
  });

  it("refuses a student from another cohort", async () => {
    await setAutoApprove(true);
    await seedProject();
    seedStudent("carol-card", { ownerUid: "carol", name: "Carol", classYear: "2025" });
    as("carol", "carol@example.com");

    const res = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/cohort/i);
    expect(db.peek("projects", "proj-1")!.team).toHaveLength(1);
  });

  it("refuses a student already on a different project", async () => {
    await setAutoApprove(true);
    await seedProject();
    // The other project has to actually exist. The pointer alone is no longer
    // proof of membership: a card can outlive its project (that is what
    // /api/admin/projects/delete used to leave behind), and assertNoExistingProject
    // now confirms the document before it refuses anyone — see
    // tests/unit/project-delete-clears-cards.test.ts.
    db.seed("projects", "other", {
      name: "Other",
      slug: "other",
      category: "X",
      gender: "male",
      department: "ece",
      classYear: "2026",
      tracks: [],
      description: "",
      sortOrder: 1,
      team: [{ studentId: "bob-card", name: "Bob", leader: true, uid: "bob" }],
      memberUids: { bob: true },
      memberStudentIds: ["bob-card"],
      createdAt: 1,
      updatedAt: 1,
    });
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob", graduationProject: { id: "other", name: "Other", category: "X" } });
    as("bob", "bob@example.com");

    const res = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(res.status).toBe(409);
    expect(db.peek("projects", "proj-1")!.team).toHaveLength(1);
  });

  it("lets in a student whose old project was deleted out from under them", async () => {
    await setAutoApprove(true);
    await seedProject();
    // Same shape as above, minus the project — the state an admin delete left
    // on every team member's card. It used to be indistinguishable from real
    // membership, so it refused them here AND at /api/projects/create, forever.
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob", graduationProject: { id: "gone", name: "Gone", category: "X" } });
    as("bob", "bob@example.com");

    const res = await json(await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(db.peek("projects", "proj-1")!.team).toHaveLength(2);
    expect(db.peek("students", "bob-card")!.graduationProject.id).toBe("proj-1");
  });

  it("refuses an account with no card, and a project that isn't there", async () => {
    await setAutoApprove(true);
    await seedProject();

    as("ghost", "ghost@example.com");
    expect((await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) })).status).toBe(403);

    seedStudent("bob-card", { ownerUid: "bob" });
    as("bob", "bob@example.com");
    expect((await joinProject(req(), { params: Promise.resolve({ id: "missing" }) })).status).toBe(404);
  });

  it("logs the join on the project's audit trail", async () => {
    await setAutoApprove(true);
    await seedProject();
    seedStudent("bob-card", { ownerUid: "bob", name: "Bob Teammate" });
    db.seed("profiles", "bob", { uid: "bob", studentId: "bob-card" });
    as("bob", "bob@example.com");

    await joinProject(req(), { params: Promise.resolve({ id: "proj-1" }) });
    const entries = db.all("projectAudit/proj-1/entries");
    expect(entries).toHaveLength(1);
    expect(entries[0][1].action).toBe("member-add");
    expect(entries[0][1].uid).toBe("bob");
  });
});
