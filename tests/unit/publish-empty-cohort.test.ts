/**
 * Emptying a cohort has to un-publish it, not just un-list it.
 *
 * Regression suite for a leak that was live on the site: when the last student
 * in a (gender, classYear, department) was deleted, the manifest entry went
 * away — and nothing else did.
 *
 * discoverAllScopes() builds its work list from the students and projects that
 * EXIST, so an empty cohort is never a dirty scope and never gets processed.
 * The search index is patched per processed scope (`removeDeptYear`), so those
 * people's entries survived every later publish, `--scope=all` included: they
 * stayed searchable on the public site indefinitely. One had been sitting in
 * the live index for thirteen days when this was found. The cohort's index/
 * and projects/ shards were stranded in the bucket for the same reason.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

/** A stand-in bucket: key -> parsed JSON, plus a log of what got deleted. */
const bucket = new Map<string, unknown>();
const deleted: string[] = [];

vi.mock("@/lib/publish/r2-json", () => ({
  getJson: async (_r2: unknown, _b: string, key: string) =>
    bucket.has(key) ? JSON.parse(JSON.stringify(bucket.get(key))) : null,
  putJson: async (_r2: unknown, _b: string, key: string, data: unknown) => {
    bucket.set(key, JSON.parse(JSON.stringify(data)));
  },
  deleteJson: async (_r2: unknown, _b: string, key: string) => {
    deleted.push(key);
    bucket.delete(key);
  },
}));

const { runPublish } = await import("@/lib/publish/build");

/** Just enough of the manifest shape for these assertions. */
type CohortMap = Record<string, Record<string, Record<string, { n: number; rev: number }>>>;
const manifest = () => bucket.get("manifest.json") as { cohorts: CohortMap; classYears: string[] };
const cohorts = () => manifest().cohorts;

const deps = () => ({ db: db as never, r2: {} as never, bucket: "test-bucket" });
const SCOPE = { gender: "male", classYear: "2030", department: "epm" } as const;
const INDEX_KEY = "index/male/2030/epm.json";
const PROJECTS_KEY = "projects/male/2030/epm.json";
const SEARCH_KEY = "search/male.json";

function seedDepartment() {
  db.seed("departments", "epm", {
    id: "epm",
    nameEn: "Electrical Power and Machines Engineering",
    genders: ["male", "female"],
    active: true,
    order: 20,
  });
  db.seed("departments", "ece", {
    id: "ece",
    nameEn: "Electronics and Communications Engineering",
    genders: ["male", "female"],
    active: true,
    order: 10,
  });
}

function seedStudent(id: string, name: string, over: Record<string, unknown> = {}) {
  db.seed("students", id, {
    ...SCOPE,
    name,
    slug: id,
    username: id,
    photo: "",
    color: "",
    tracks: [],
    skills: [],
    social: {},
    sortOrder: 1,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });
}

beforeEach(() => {
  db.reset();
  bucket.clear();
  deleted.length = 0;
  seedDepartment();
});

describe("a cohort that still has people", () => {
  it("publishes its shards and lists them in the manifest", async () => {
    seedStudent("stu-1", "Alice");
    await runPublish(deps(), "all");

    expect(bucket.has(INDEX_KEY)).toBe(true);
    expect(bucket.has(PROJECTS_KEY)).toBe(true);
    expect(cohorts().male["2030"].epm.n).toBe(1);
    expect(bucket.get(SEARCH_KEY)).toEqual([
      { id: "stu-1", name: "Alice", dept: "epm", year: "2030" },
    ]);
  });

  it("keeps the rest of the cohort searchable when one member goes", async () => {
    seedStudent("stu-1", "Alice");
    seedStudent("stu-2", "Bob");
    await runPublish(deps(), "all");

    await db.collection("students").doc("stu-2").delete();
    await runPublish(deps(), "all");

    expect(bucket.get(SEARCH_KEY)).toEqual([
      { id: "stu-1", name: "Alice", dept: "epm", year: "2030" },
    ]);
    expect(bucket.has(INDEX_KEY)).toBe(true);
  });
});

describe("a cohort whose last member is deleted", () => {
  beforeEach(async () => {
    seedStudent("stu-1", "Alice");
    await runPublish(deps(), "all");
    await db.collection("students").doc("stu-1").delete();
    await runPublish(deps(), "all");
  });

  it("drops it from the manifest", () => {
    // The year itself goes with its last department, so reach through it.
    expect(cohorts().male["2030"]?.epm).toBeUndefined();
  });

  it("stops serving them from the search index", () => {
    expect(bucket.get(SEARCH_KEY)).toEqual([]);
  });

  it("deletes the stranded index and projects shards", () => {
    expect(deleted).toContain(INDEX_KEY);
    expect(deleted).toContain(PROJECTS_KEY);
    expect(bucket.has(INDEX_KEY)).toBe(false);
    expect(bucket.has(PROJECTS_KEY)).toBe(false);
  });

  it("keeps the projects shard when a project outlives its cards", async () => {
    db.reset();
    bucket.clear();
    deleted.length = 0;
    seedDepartment();
    seedStudent("stu-1", "Alice");
    db.seed("projects", "proj-1", {
      ...SCOPE,
      name: "Orphaned Project",
      slug: "orphaned-project",
      category: "IoT",
      tracks: [],
      team: [],
      memberUids: {},
      memberStudentIds: [],
      sortOrder: 1,
      createdAt: 1,
      updatedAt: 1,
    });
    await runPublish(deps(), "all");
    await db.collection("students").doc("stu-1").delete();
    await runPublish(deps(), "all");

    // The manifest entry is student-counted, so it still goes — but the shard
    // is the only published copy of that project, and deleting it on a student
    // count alone would destroy it.
    // The year itself goes with its last department, so reach through it.
    expect(cohorts().male["2030"]?.epm).toBeUndefined();
    expect(deleted).not.toContain(PROJECTS_KEY);
    expect(deleted).not.toContain(INDEX_KEY);
    // The person still leaves the search index — it only ever holds students.
    expect(bucket.get(SEARCH_KEY)).toEqual([]);
  });

  it("drops the class year itself once nothing is left in it", () => {
    expect(cohorts().male["2030"]).toBeUndefined();
  });

  it("keeps classYears to the years that actually have people", async () => {
    db.reset();
    bucket.clear();
    deleted.length = 0;
    seedDepartment();
    seedStudent("stu-1", "Alice");                                   // male/2030/epm
    seedStudent("stu-9", "Carol", { department: "ece", classYear: "2026" });
    await runPublish(deps(), "all");
    expect(manifest().classYears).toEqual(["2026", "2030"]);

    await db.collection("students").doc("stu-1").delete();
    await runPublish(deps(), "all");

    // 2030 emptied — it should leave the list, not linger as an empty shell.
    expect(manifest().classYears).toEqual(["2026"]);
    expect(cohorts().male["2030"]).toBeUndefined();
    expect(cohorts().male["2026"].ece.n).toBe(1);
  });

  it("leaves other cohorts in the same gender's search index alone", async () => {
    // Rebuilt from scratch so the assertion is about one publish, not a chain.
    db.reset();
    bucket.clear();
    deleted.length = 0;
    seedDepartment();
    seedStudent("stu-1", "Alice");
    seedStudent("stu-9", "Carol", { department: "ece", classYear: "2026" });
    await runPublish(deps(), "all");
    expect((bucket.get(SEARCH_KEY) as unknown[]).length).toBe(2);

    await db.collection("students").doc("stu-1").delete();
    await runPublish(deps(), "all");

    expect(bucket.get(SEARCH_KEY)).toEqual([
      { id: "stu-9", name: "Carol", dept: "ece", year: "2026" },
    ]);
    expect(deleted).toContain(INDEX_KEY);
    expect(deleted).not.toContain("index/male/2026/ece.json");
  });
});
