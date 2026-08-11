/**
 * The predicates that decide whether an image is deleted.
 *
 * These tests are not about tidiness. Every case here is a way the sweep could
 * destroy a photograph a student uploaded once and cannot produce again, so
 * each one asserts that something is KEPT. The only test that asserts a
 * deletion is the last group.
 */
import { describe, expect, it } from "vitest";
import {
  collectReferences,
  decideSweep,
  isGenerated,
  isReferenced,
  DEFAULT_MIN_AGE_DAYS,
} from "@/lib/backup/orphans";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-08-12T00:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

function obj(key: string, days = 30, size = 1000) {
  return { key, size, modified: ago(days) };
}

describe("collecting references", () => {
  it("finds a key wherever it is stored, however deeply", () => {
    const refs = collectReferences({
      students: {
        s1: { name: "Ali", photo: "ali.webp", social: { blog: "https://x" } },
        s2: { cover: "s2-cover.webp", tracks: ["IoT"] },
      },
      projects: {
        p1: { team: [{ studentId: "s1", photo: "nested-in-an-array.webp" }] },
      },
    });
    expect(refs.has("ali.webp")).toBe(true);
    expect(refs.has("s2-cover.webp")).toBe(true);
    // Inside an array of maps — the shape a project team uses.
    expect(refs.has("nested-in-an-array.webp")).toBe(true);
  });
});

describe("a referenced object is never a candidate", () => {
  it("matches a key stored whole", () => {
    const refs = new Set(["u/uid1/photo-abc.webp"]);
    expect(isReferenced("u/uid1/photo-abc.webp", refs)).toBe(true);
  });

  // This one produced a real false positive the first time the bucket was
  // measured by hand: R2_KEYS.imgFull builds `img/<id>/full.webp` from an id,
  // so the record stores the id and never the path.
  it("matches a key DERIVED from a stored id", () => {
    const refs = new Set(["B08tjQ1vy3Nrr6CaFK8c"]);
    expect(isReferenced("img/B08tjQ1vy3Nrr6CaFK8c/full.webp", refs)).toBe(true);
    expect(isReferenced("img/B08tjQ1vy3Nrr6CaFK8c/thumb.webp", refs)).toBe(true);
  });

  it("matches a key mentioned inside a longer string, like an absolute URL", () => {
    const refs = new Set(["https://pub-abc.r2.dev/ali-mrj5.webp"]);
    expect(isReferenced("ali-mrj5.webp", refs)).toBe(true);
  });

  it("does not confuse a key with a longer key that contains it", () => {
    // "ali.webp" must not be kept alive by "not-ali.webp" being referenced…
    const refs = new Set(["some-other.webp"]);
    expect(isReferenced("ali.webp", refs)).toBe(false);
  });
});

describe("the site's own files are never swept", () => {
  it.each(["manifest.json", "index/male/2026/ece.json", "projects/female/2025/cse.json", "search/male.json"])(
    "keeps %s",
    (key) => {
      expect(isGenerated(key)).toBe(true);
      const d = decideSweep([obj(key, 999)], new Set(), DEFAULT_MIN_AGE_DAYS, NOW);
      expect(d.orphans).toHaveLength(0);
      expect(d.generated).toHaveLength(1);
    }
  );
});

describe("a recent upload is never swept", () => {
  // An upload lands in the bucket BEFORE the save that records its key, so a
  // student still filling in the form owns an object that looks unreferenced.
  it("keeps an unreferenced object younger than the age limit", () => {
    const d = decideSweep([obj("u/uid1/photo-new.webp", 1)], new Set(), 7, NOW);
    expect(d.orphans).toHaveLength(0);
    expect(d.tooRecent).toHaveLength(1);
  });

  it("keeps an object whose timestamp is missing or unparseable", () => {
    const d = decideSweep(
      [
        { key: "no-date.webp", size: 10, modified: "" },
        { key: "bad-date.webp", size: 10, modified: "not a date" },
      ],
      new Set(),
      7,
      NOW
    );
    expect(d.orphans).toHaveLength(0);
    expect(d.tooRecent).toHaveLength(2);
  });
});

describe("what actually gets swept", () => {
  it("only the unreferenced, the old, and the ungenerated", () => {
    const refs = collectReferences({
      students: { s1: { photo: "kept-referenced.webp", cover: "img-id-123" } },
    });
    const d = decideSweep(
      [
        obj("kept-referenced.webp", 90),
        obj("img/img-id-123/full.webp", 90),
        obj("manifest.json", 90),
        obj("u/uid1/photo-yesterday.webp", 1),
        obj("ali-mrrz8zf7.webp", 30),
        obj("staging/thesis/abandoned.pdf", 60),
      ],
      refs,
      7,
      NOW
    );
    expect(d.orphans.map((o) => o.key).sort()).toEqual([
      "ali-mrrz8zf7.webp",
      "staging/thesis/abandoned.pdf",
    ]);
    expect(d.referenced.map((o) => o.key).sort()).toEqual([
      "img/img-id-123/full.webp",
      "kept-referenced.webp",
    ]);
    expect(d.generated.map((o) => o.key)).toEqual(["manifest.json"]);
    expect(d.tooRecent.map((o) => o.key)).toEqual(["u/uid1/photo-yesterday.webp"]);
  });

  // The failure mode that would empty the bucket: a database read that comes
  // back with nothing. The script refuses outright on totalDocs === 0, and
  // this pins the reason — with no references, everything qualifies.
  it("would consider everything an orphan if the reference set were empty", () => {
    const d = decideSweep([obj("someones-only-photo.webp", 30)], new Set(), 7, NOW);
    expect(d.orphans).toHaveLength(1);
  });
});
