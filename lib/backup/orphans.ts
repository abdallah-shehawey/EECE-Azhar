/**
 * Deciding which R2 objects nothing uses any more.
 *
 * This is the dangerous half of the asset sweep, so it lives on its own with
 * unit tests around it (tests/unit/orphans.test.ts) rather than inline in the
 * script that does the deleting. The failure mode is not "we kept some
 * garbage" — that costs a megabyte. It is "we deleted a student's only
 * photograph", and the person who notices is the student.
 *
 * So the rule is inverted from what it looks like: nothing is deleted because
 * it is unreferenced, it is deleted because it is unreferenced AND old AND
 * outside every namespace the site generates for itself. Anything this module
 * is unsure about, it keeps.
 */

/** Prefixes the publish pipeline and the thesis flow own. Never swept. */
const GENERATED_PREFIXES = ["manifest.json", "index/", "projects/", "search/"];

/**
 * How long an unreferenced object is left alone.
 *
 * An upload lands in the bucket BEFORE the save that records its key, and a
 * student who is slow finishing the form — or whose save is still in flight —
 * owns an object that legitimately looks like an orphan the whole time. Seven
 * days is far longer than that window and short enough to stay tidy.
 */
export const DEFAULT_MIN_AGE_DAYS = 7;

export interface SweepCandidate {
  key: string;
  size: number;
  modified: string;
}

export interface SweepDecision {
  /** Safe to delete: unreferenced, old enough, not generated. */
  orphans: SweepCandidate[];
  /** Referenced by some document — the thing we must never touch. */
  referenced: SweepCandidate[];
  /** Unreferenced but too recent: an upload may still be in flight. */
  tooRecent: SweepCandidate[];
  /** The site's own generated projection and staging area. */
  generated: SweepCandidate[];
}

/**
 * Collects every string that appears anywhere in the database.
 *
 * Deliberately blunt. A targeted "read students.photo and students.cover"
 * check would be faster and would have missed `img/<id>/...`, which is
 * referenced by its id alone, and any field a later feature adds. Walking
 * every value means a new place to store an image key cannot silently turn
 * that image into a deletion candidate.
 */
export function collectReferences(collections: Record<string, Record<string, unknown>>): Set<string> {
  return collectStrings(collections);
}

/** Every string anywhere inside a value, at any depth. */
export function collectStrings(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === "string") into.add(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, into));
  else if (value && typeof value === "object") {
    Object.values(value).forEach((v) => collectStrings(v, into));
  }
  return into;
}

/**
 * Is `key` pointed at by anything in the database?
 *
 * Three ways an object can be referenced, and all three count:
 *  - the whole key is stored (`u/<uid>/photo-<uuid>.webp`, `ali-mrj5.webp`);
 *  - only an id is stored and the key is derived from it (`img/<id>/full.webp`
 *    comes from R2_KEYS.imgThumb/imgFull — this one produced a false positive
 *    the first time the sweep was measured by hand);
 *  - the key appears inside a longer string, e.g. an absolute URL built from
 *    the public base.
 */
export function isReferenced(key: string, refs: Set<string>): boolean {
  if (refs.has(key)) return true;

  const derivedFrom = /^img\/([^/]+)\//.exec(key);
  if (derivedFrom && refs.has(derivedFrom[1])) return true;

  // Substring check last: it is the loosest test, so it only ever ADDS
  // safety — a key mentioned inside a URL keeps its object.
  for (const ref of refs) {
    if (ref.length >= key.length && ref.includes(key)) return true;
  }
  return false;
}

export function isGenerated(key: string): boolean {
  return GENERATED_PREFIXES.some((p) => key === p || key.startsWith(p));
}

/**
 * Sorts every object into one of four buckets. Only `orphans` may be deleted,
 * and the other three are returned rather than discarded so the dry run can
 * show what it spared and why — a sweep whose output is just a delete list
 * gives no way to notice it is about to do something wrong.
 *
 * `staging/` is swept like anything else: those are half-finished uploads, and
 * a stale one is exactly what should age out. It is not in GENERATED_PREFIXES
 * for that reason, but the age rule still protects an upload in progress.
 */
export function decideSweep(
  objects: SweepCandidate[],
  refs: Set<string>,
  minAgeDays = DEFAULT_MIN_AGE_DAYS,
  now = Date.now()
): SweepDecision {
  const cutoff = now - minAgeDays * 24 * 60 * 60 * 1000;
  const decision: SweepDecision = { orphans: [], referenced: [], tooRecent: [], generated: [] };

  for (const obj of objects) {
    if (isGenerated(obj.key)) {
      decision.generated.push(obj);
      continue;
    }
    if (isReferenced(obj.key, refs)) {
      decision.referenced.push(obj);
      continue;
    }
    // An unparseable or missing date reads as "just uploaded", so a broken
    // timestamp keeps the object instead of exposing it.
    const modified = Date.parse(obj.modified);
    if (!Number.isFinite(modified) || modified > cutoff) {
      decision.tooRecent.push(obj);
      continue;
    }
    decision.orphans.push(obj);
  }

  return decision;
}
