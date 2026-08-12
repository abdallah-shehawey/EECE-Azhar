import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  type Firestore,
} from "firebase/firestore";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "eece-azhar-rules-test",
    firestore: {
      rules: readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"),
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

async function seed(fn: (db: Firestore) => Promise<void>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

const ADMIN_EMAIL = "shehawey9@gmail.com";

describe("departments", () => {
  it("public read works unauthenticated", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "departments/ece"), { id: "ece", active: true });
    });
    const anon = testEnv.unauthenticatedContext();
    await assertSucceeds(getDoc(doc(anon.firestore(), "departments/ece")));
  });

  it("a non-admin cannot create a department", async () => {
    const alice = testEnv.authenticatedContext("alice");
    await assertFails(
      setDoc(doc(alice.firestore(), "departments/cse"), { id: "cse", active: true })
    );
  });

  it("id is immutable on update, even for the admin", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "departments/ece"), { id: "ece", active: true, order: 1 });
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertFails(
      updateDoc(doc(admin.firestore(), "departments/ece"), { id: "ece-renamed" })
    );
    await assertSucceeds(
      updateDoc(doc(admin.firestore(), "departments/ece"), { order: 2 })
    );
  });

  it("has no delete rule at all — not even for the admin", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "departments/ece"), { id: "ece", active: true });
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertFails(deleteDoc(doc(admin.firestore(), "departments/ece")));
  });
});

describe("projects", () => {
  const projectFixture = {
    name: "V2X",
    gender: "male",
    department: "ece",
    classYear: "2026",
    memberUids: { "member-uid": true },
    thesis: { status: "published", doi: "10.5281/zenodo.1" },
  };

  it("a non-member cannot write to a project they are not on", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const outsider = testEnv.authenticatedContext("outsider-uid");
    await assertFails(
      updateDoc(doc(outsider.firestore(), "projects/v2x"), { description: "hijacked" })
    );
  });

  it("a team member can edit allowed fields", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertSucceeds(
      updateDoc(doc(member.firestore(), "projects/v2x"), { description: "updated by a member" })
    );
  });

  it("projects/{id}/thesis rejects a client write, even from a team member", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertFails(
      updateDoc(doc(member.firestore(), "projects/v2x"), {
        thesis: { status: "published", doi: "10.5281/zenodo.HIJACKED" },
      })
    );
  });

  it("the admin may write thesis", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertSucceeds(
      updateDoc(doc(admin.firestore(), "projects/v2x"), {
        thesis: { status: "published", doi: "10.5281/zenodo.2" },
      })
    );
  });

  // proposal and presentation ride the same pipeline as the book and need the
  // same guard. The presentation one is the newer field, and the case that
  // matters most is a member ADDING one where the project has none: the rule
  // compares against a missing key, not an existing map.
  it("projects/{id}/proposal and /presentation reject a client write from a team member", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), {
        ...projectFixture,
        proposal: { status: "published", doi: "10.5281/zenodo.3" },
        presentation: { status: "published", doi: "10.5281/zenodo.4" },
      });
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertFails(
      updateDoc(doc(member.firestore(), "projects/v2x"), {
        proposal: { status: "published", doi: "10.5281/zenodo.HIJACKED" },
      })
    );
    await assertFails(
      updateDoc(doc(member.firestore(), "projects/v2x"), {
        presentation: { status: "published", doi: "10.5281/zenodo.HIJACKED" },
      })
    );
  });

  it("a team member cannot invent a presentation on a project that has none", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertFails(
      updateDoc(doc(member.firestore(), "projects/v2x"), {
        presentation: { status: "published", doi: "10.5281/zenodo.FORGED" },
      })
    );
  });

  it("the admin may write presentation", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), projectFixture);
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertSucceeds(
      updateDoc(doc(admin.firestore(), "projects/v2x"), {
        presentation: { status: "published", doi: "10.5281/zenodo.5" },
      })
    );
  });
});

// A student doc carries `email` and `ownerUid`; the published R2 shards
// deliberately carry neither. `allow read: if true` therefore let any
// anonymous caller run one query and walk off with every student's Gmail
// address. Reading ONE profile is public by design — enumerating the roster
// is not.
describe("students / profiles — a single doc is public, the collection is not", () => {
  beforeEach(async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), {
        name: "Ahmed",
        email: "ahmed@gmail.com",
        ownerUid: "uid-ahmed",
        claimed: true,
      });
      await setDoc(doc(db, "students/s2"), { name: "Mona", email: "mona@gmail.com", claimed: false });
      await setDoc(doc(db, "profiles/uid-ahmed"), { uid: "uid-ahmed", studentId: "s1" });
    });
  });

  it("anyone may read one student by id — profile pages are public", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertSucceeds(getDoc(doc(anon.firestore(), "students/s1")));
  });

  it("an anonymous caller cannot list the students collection", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertFails(getDocs(collection(anon.firestore(), "students")));
  });

  it("a signed-in non-admin cannot list it either", async () => {
    const alice = testEnv.authenticatedContext("alice", { email: "alice@gmail.com" });
    await assertFails(getDocs(collection(alice.firestore(), "students")));
  });

  it("the admin can still list it", async () => {
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertSucceeds(getDocs(collection(admin.firestore(), "students")));
  });

  it("profiles are the same: one by uid is public, the mapping is not", async () => {
    const anon = testEnv.unauthenticatedContext();
    await assertSucceeds(getDoc(doc(anon.firestore(), "profiles/uid-ahmed")));
    await assertFails(getDocs(collection(anon.firestore(), "profiles")));
  });
});

describe("students — self-claim", () => {
  const unclaimed = {
    name: "Tasneem Muhammad",
    email: "tasneem@example.com",
    claimed: false,
    gender: "female",
    department: "ece",
    classYear: "2026",
  };

  it("a signed-in user whose email matches may claim an unclaimed record once", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), unclaimed);
    });
    const tasneem = testEnv.authenticatedContext("tasneem-uid", { email: "tasneem@example.com" });
    await assertSucceeds(
      updateDoc(doc(tasneem.firestore(), "students/s1"), {
        ownerUid: "tasneem-uid",
        claimed: true,
      })
    );
  });

  it("a second claim attempt on an already-claimed record fails", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), {
        ...unclaimed,
        claimed: true,
        ownerUid: "tasneem-uid",
      });
    });
    const impostor = testEnv.authenticatedContext("impostor-uid", { email: "tasneem@example.com" });
    await assertFails(
      updateDoc(doc(impostor.firestore(), "students/s1"), {
        ownerUid: "impostor-uid",
        claimed: true,
      })
    );
  });

  it("a mismatched email cannot claim the record", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), unclaimed);
    });
    const stranger = testEnv.authenticatedContext("stranger-uid", { email: "someone-else@example.com" });
    await assertFails(
      updateDoc(doc(stranger.firestore(), "students/s1"), {
        ownerUid: "stranger-uid",
        claimed: true,
      })
    );
  });

  it("email casing does not block the claim (admin-typed card vs account casing)", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), { ...unclaimed, email: "Tasneem@Example.com" });
    });
    const tasneem = testEnv.authenticatedContext("tasneem-uid", { email: "tasneem@example.com" });
    await assertSucceeds(
      updateDoc(doc(tasneem.firestore(), "students/s1"), {
        ownerUid: "tasneem-uid",
        claimed: true,
      })
    );
  });

  it("two students sharing a name claim only their own card", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/dupe-a"), {
        ...unclaimed,
        name: "Mohamed Saeed",
        email: "mohamed.saeed.a@example.com",
      });
      await setDoc(doc(db, "students/dupe-b"), {
        ...unclaimed,
        name: "Mohamed Saeed",
        email: "mohamed.saeed.b@example.com",
      });
    });
    const a = testEnv.authenticatedContext("uid-a", { email: "mohamed.saeed.a@example.com" });
    // A claims their own card…
    await assertSucceeds(
      updateDoc(doc(a.firestore(), "students/dupe-a"), { ownerUid: "uid-a", claimed: true })
    );
    // …and cannot claim the identically-named one belonging to B.
    await assertFails(
      updateDoc(doc(a.firestore(), "students/dupe-b"), { ownerUid: "uid-a", claimed: true })
    );
  });

  it("the claimed owner may edit self-service fields but not gender/department", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), {
        ...unclaimed,
        claimed: true,
        ownerUid: "tasneem-uid",
      });
    });
    const tasneem = testEnv.authenticatedContext("tasneem-uid");
    await assertSucceeds(
      updateDoc(doc(tasneem.firestore(), "students/s1"), { skills: ["Python"] })
    );
    await assertFails(
      updateDoc(doc(tasneem.firestore(), "students/s1"), { department: "cse" })
    );
  });

  it("the owner cannot set a cover — the banner is generated, not uploaded", async () => {
    // Covers were removed on 2026-08-12 (public/default-cover.js draws every
    // profile's banner from the record). The picker is gone and all three write
    // routes force "", so this rule is the last door: Firestore is reachable
    // directly from any signed-in client, and `cover` used to be on the owner's
    // allowlist. The photo beside it still passes, so this pins the removal of
    // one field rather than the allowlist going missing.
    await seed(async (db) => {
      await setDoc(doc(db, "students/s2"), { ...unclaimed, claimed: true, ownerUid: "tasneem-uid" });
    });
    const tasneem = testEnv.authenticatedContext("tasneem-uid");
    await assertFails(
      updateDoc(doc(tasneem.firestore(), "students/s2"), { cover: "u/tasneem-uid/cover-1.webp" })
    );
    await assertSucceeds(
      updateDoc(doc(tasneem.firestore(), "students/s2"), { photo: "u/tasneem-uid/photo-1.webp" })
    );
  });
});

describe("pending", () => {
  it("a signed-in user may create their own submission", async () => {
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertSucceeds(
      setDoc(doc(alice.firestore(), "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      })
    );
  });

  it("a user cannot create a submission claiming to be someone else", async () => {
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertFails(
      setDoc(doc(alice.firestore(), "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "someone-else-uid",
        payload: {},
      })
    );
  });

  it("a user cannot submit under someone else's email", async () => {
    // approve/route.ts copies submittedByEmail onto the approved card as its
    // claim address — an unpinned value would let the card be claimed by a
    // different account afterwards.
    const alice = testEnv.authenticatedContext("alice-uid", { email: "alice@example.com" });
    await assertFails(
      setDoc(doc(alice.firestore(), "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        submittedByEmail: "victim@example.com",
        payload: {},
      })
    );
    await assertSucceeds(
      setDoc(doc(alice.firestore(), "pending/p2"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        submittedByEmail: "Alice@Example.com", // casing must not matter
        payload: {},
      })
    );
  });

  it("a user cannot read someone else's pending submission", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const bob = testEnv.authenticatedContext("bob-uid");
    await assertFails(getDoc(doc(bob.firestore(), "pending/p1")));
  });

  it("the admin can read and resolve any submission", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertSucceeds(getDoc(doc(admin.firestore(), "pending/p1")));
    await assertSucceeds(
      updateDoc(doc(admin.firestore(), "pending/p1"), { status: "approved" })
    );
  });

  // The portal rewrites the SAME pending doc when a submitter edits an
  // unapproved submission, so this is the ordinary "fix a typo before the
  // admin looks at it" path — not an edge case.
  it("the submitter may revise their own submission while it is still pending", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: { name: "Alice" },
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertSucceeds(
      updateDoc(doc(alice.firestore(), "pending/p1"), { payload: { name: "Alice Fixed" } })
    );
  });

  it("the submitter cannot approve their own submission", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertFails(updateDoc(doc(alice.firestore(), "pending/p1"), { status: "approved" }));
  });

  it("the submitter cannot hand their submission to someone else", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertFails(
      updateDoc(doc(alice.firestore(), "pending/p1"), { submittedByUid: "bob-uid" })
    );
  });

  it("a stranger cannot touch someone else's pending submission", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "pending",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const bob = testEnv.authenticatedContext("bob-uid");
    await assertFails(updateDoc(doc(bob.firestore(), "pending/p1"), { payload: { name: "x" } }));
  });

  it("a resolved submission is closed to the submitter", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "pending/p1"), {
        type: "student",
        status: "rejected",
        submittedByUid: "alice-uid",
        payload: {},
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    await assertFails(
      updateDoc(doc(alice.firestore(), "pending/p1"), { payload: { name: "retry" } })
    );
  });
});

describe("projectAudit — append-only", () => {
  it("a project member may append an entry with their own uid", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), { memberUids: { "member-uid": true } });
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertSucceeds(
      setDoc(doc(member.firestore(), "projectAudit/v2x/entries/e1"), {
        at: Date.now(),
        uid: "member-uid",
        action: "edit",
      })
    );
  });

  it("a non-member cannot append an entry", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), { memberUids: { "member-uid": true } });
    });
    const outsider = testEnv.authenticatedContext("outsider-uid");
    await assertFails(
      setDoc(doc(outsider.firestore(), "projectAudit/v2x/entries/e1"), {
        at: Date.now(),
        uid: "outsider-uid",
        action: "edit",
      })
    );
  });

  it("nobody may edit or delete an existing entry", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), { memberUids: { "member-uid": true } });
      await setDoc(doc(db, "projectAudit/v2x/entries/e1"), {
        at: Date.now(),
        uid: "member-uid",
        action: "edit",
      });
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertFails(
      updateDoc(doc(member.firestore(), "projectAudit/v2x/entries/e1"), { action: "approve" })
    );
    await assertFails(deleteDoc(doc(member.firestore(), "projectAudit/v2x/entries/e1")));

    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertFails(
      updateDoc(doc(admin.firestore(), "projectAudit/v2x/entries/e1"), { action: "approve" })
    );
  });
});

describe("usernames — the uniqueness constraint is unreachable from a browser", () => {
  it("nobody can read a reservation — not anonymous, not a student, not the admin", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "usernames/ahmed"), {
        handle: "ahmed",
        studentId: "s1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    const anon = testEnv.unauthenticatedContext();
    const alice = testEnv.authenticatedContext("alice-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertFails(getDoc(doc(anon.firestore(), "usernames/ahmed")));
    await assertFails(getDoc(doc(alice.firestore(), "usernames/ahmed")));
    await assertFails(getDoc(doc(admin.firestore(), "usernames/ahmed")));
    // The `list` is the one that would matter most: it maps every handle on
    // the site to a student doc id in a single unauthenticated query.
    await assertFails(getDocs(collection(anon.firestore(), "usernames")));
  });

  it("nobody can claim, steal or free a handle from a client", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "usernames/ahmed"), {
        handle: "ahmed",
        studentId: "s1",
        uid: "bob-uid",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });

    // Claiming a free handle directly would let a card carry a handle no
    // reservation backs — the constraint only holds while every claim goes
    // through the transaction in lib/students/username.server.ts.
    await assertFails(
      setDoc(doc(alice.firestore(), "usernames/free-one"), { handle: "free-one", studentId: "s2" })
    );
    // Pointing somebody else's handle at your own record.
    await assertFails(updateDoc(doc(alice.firestore(), "usernames/ahmed"), { studentId: "s2" }));
    // Freeing it so it can be re-claimed a moment later.
    await assertFails(deleteDoc(doc(alice.firestore(), "usernames/ahmed")));
    // The admin is denied too, for the same reason as settings/site: an
    // admin-writable path here is one widening away from a student-writable
    // one, and the server route already covers every legitimate admin edit.
    await assertFails(updateDoc(doc(admin.firestore(), "usernames/ahmed"), { studentId: "s2" }));
    await assertFails(deleteDoc(doc(admin.firestore(), "usernames/ahmed")));
  });

  it("an owner still cannot set `username` on their own student card", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "students/s1"), {
        name: "Alice",
        slug: "alice",
        username: "alice",
        ownerUid: "alice-uid",
        claimed: true,
      });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    // `username` is absent from the owner's allowlist on purpose: a card that
    // could name its own handle would drift from the reservation that makes
    // the handle unique. Renames go through /api/students/self-submit.
    await assertFails(updateDoc(doc(alice.firestore(), "students/s1"), { username: "taken-by-someone" }));
    // The fields that ARE self-service still work — this must not have
    // tightened anything else on the way past.
    await assertSucceeds(updateDoc(doc(alice.firestore(), "students/s1"), { name: "Alice B", updatedAt: Date.now() }));
  });
});

describe("settings — server-only, both directions", () => {
  it("nobody can read settings/site — not anonymous, not a student, not the admin", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "settings/site"), { autoApprove: true, updatedAt: Date.now() });
    });
    const anon = testEnv.unauthenticatedContext();
    const alice = testEnv.authenticatedContext("alice-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    await assertFails(getDoc(doc(anon.firestore(), "settings/site")));
    await assertFails(getDoc(doc(alice.firestore(), "settings/site")));
    // The admin included on purpose: the flag reaches every client through the
    // cached GET on /api/settings, so no browser needs this read at all — and
    // an admin-readable document is one widening away from a student-readable
    // one. Flipping it stays a single, audited path (POST /api/settings).
    await assertFails(getDoc(doc(admin.firestore(), "settings/site")));
  });

  it("not even the admin can flip autoApprove from a client", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "settings/site"), { autoApprove: false, updatedAt: Date.now() });
    });
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });
    const alice = testEnv.authenticatedContext("alice-uid");
    // This is the whole point of the rule: auto-approve decides whether an
    // unreviewed profile reaches the public yearbook, so it must not be
    // reachable by anything that can run in a browser tab.
    await assertFails(updateDoc(doc(admin.firestore(), "settings/site"), { autoApprove: true }));
    await assertFails(updateDoc(doc(alice.firestore(), "settings/site"), { autoApprove: true }));
    await assertFails(setDoc(doc(alice.firestore(), "settings/other"), { autoApprove: true }));
  });
});

describe("trash — the undo buffer", () => {
  // trash/* holds FULL copies of deleted student records: emails, ownerUids,
  // everything the published R2 projection deliberately leaves out. A
  // readable trash would hand out exactly what deleting the record was meant
  // to take away, through a collection nobody thinks to check.
  it("nobody can read the trash — not a student, not the admin", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "trash/entry1"), {
        kind: "student",
        label: "Someone",
        docs: [{ path: "students", id: "s1", data: { email: "someone@gmail.com" } }],
      });
    });
    const anon = testEnv.unauthenticatedContext();
    const alice = testEnv.authenticatedContext("alice-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });

    await assertFails(getDoc(doc(anon.firestore(), "trash/entry1")));
    await assertFails(getDoc(doc(alice.firestore(), "trash/entry1")));
    await assertFails(getDoc(doc(admin.firestore(), "trash/entry1")));
    await assertFails(getDocs(collection(alice.firestore(), "trash")));
  });

  // The delete that matters most is the one aimed at the trash itself: it
  // would erase the evidence and the undo in a single call, leaving the site
  // no better off than before any of this existed.
  it("nobody can write or destroy a trash entry from a client", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "trash/entry1"), { kind: "student", label: "Someone", docs: [] });
    });
    const alice = testEnv.authenticatedContext("alice-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });

    await assertFails(setDoc(doc(alice.firestore(), "trash/forged"), { kind: "student" }));
    await assertFails(setDoc(doc(admin.firestore(), "trash/forged"), { kind: "student" }));
    await assertFails(updateDoc(doc(admin.firestore(), "trash/entry1"), { label: "rewritten" }));
    await assertFails(deleteDoc(doc(alice.firestore(), "trash/entry1")));
    await assertFails(deleteDoc(doc(admin.firestore(), "trash/entry1")));
  });
});

describe("deletes are server-only", () => {
  // A client delete has nowhere to put a copy of what it destroys — the
  // browser holds the only version of the document, and once the call returns
  // there is nothing to restore from. /api/admin/projects/delete trashes the
  // project first, rate-limits the deletion, and emails the admin; none of
  // that can be required by a rule, so the rule closes the client path
  // entirely and leaves the route as the only way through.
  it("not even the admin can delete a project from a client", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), { name: "V2X", memberUids: { "member-uid": true } });
    });
    const member = testEnv.authenticatedContext("member-uid");
    const admin = testEnv.authenticatedContext("admin-uid", { email: ADMIN_EMAIL });

    await assertFails(deleteDoc(doc(member.firestore(), "projects/v2x")));
    await assertFails(deleteDoc(doc(admin.firestore(), "projects/v2x")));
  });

  // The counterpart: closing the delete must not have closed the edit. A team
  // still owns its own project (that regression is what made descriptions
  // silently fail to save before the memberUids rule existed).
  it("a team member can still edit the project they are on", async () => {
    await seed(async (db) => {
      await setDoc(doc(db, "projects/v2x"), { name: "V2X", memberUids: { "member-uid": true } });
    });
    const member = testEnv.authenticatedContext("member-uid");
    await assertSucceeds(
      updateDoc(doc(member.firestore(), "projects/v2x"), { description: "still editable" })
    );
  });
});
