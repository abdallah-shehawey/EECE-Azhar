/**
 * Make every students/{id}.slug unique and name-derived — retroactively.
 *
 * `slug` stopped being decorative the moment findStudentById started reading
 * it as a lookup key (public/script.js). Two write paths now guarantee
 * uniqueness at write time (lib/students/identity.server.ts computeUniqueSlug,
 * called from /api/admin/approve and /api/admin/students/save). Nothing ever
 * fixed the records that predate them:
 *
 *   scripts/migrate-rtdb-to-firestore.ts:214 wrote `slug: slugify(name)` with
 *   no collision check at all. Two students sharing a name therefore share a
 *   slug, and the bySlug branch resolves that shared URL to whichever one the
 *   shard happens to list first — the exact bug computeUniqueSlug exists to
 *   prevent, still live on the migration path.
 *
 * It also repairs slugs that simply drifted from the name (a card renamed
 * before the server owned the write). Those are worse than they look: the
 * pre-rewrite profileId() handed out slugify(name), NOT the stored slug, so a
 * drifted record's shared links point at a slug the lookup no longer knows.
 *
 * A slug already consistent with its owner's name is never touched — this
 * must not churn URLs that are correct and in circulation.
 *
 *   npx tsx scripts/backfill-slugs.ts             # dry-run (default)
 *   npx tsx scripts/backfill-slugs.ts --commit    # write
 *
 * Cohorts whose slugs changed are marked dirty so the publisher rebuilds
 * their shard; until it does, the static site still serves the old slug.
 */
import { adminDb } from "./lib/firebase-admin";
import type { Student } from "../lib/schema";

const COMMIT = process.argv.includes("--commit");

/** Byte-identical to lib/students/identity.server.ts's baseSlug — the two
 * must agree or a backfilled record and a freshly saved one disagree about
 * what the same name slugifies to. */
function baseSlug(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[؀-ۿ]/g, "") // drop Arabic chars so the slug stays URL-clean
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function main() {
  const snap = await adminDb.collection("students").get();
  // Stable order, so a re-run assigns the same slug to the same person and a
  // dry-run is a truthful preview of what --commit will do. createdAt first
  // (whoever existed under a name first keeps the bare slug), doc id to break
  // ties deterministically.
  const students = snap.docs
    .map((d) => ({ id: d.id, ref: d.ref, data: d.data() as Student }))
    .sort((a, b) => (a.data.createdAt ?? 0) - (b.data.createdAt ?? 0) || a.id.localeCompare(b.id));

  const taken = new Set<string>();
  const keep = new Set<string>();

  // Pass 1 — reserve the slugs that are already right. "Right" means derived
  // from the name this record carries NOW (`base`, or `base-N` where an
  // earlier namesake took the bare form) and not already spoken for.
  for (const s of students) {
    const current = s.data.slug;
    if (!current) continue;
    const base = baseSlug(s.data.name) || "student";
    const derivedFromName = current === base || new RegExp(`^${base}-\\d+$`).test(current);
    if (derivedFromName && !taken.has(current)) {
      taken.add(current);
      keep.add(s.id);
    }
  }

  // Pass 2 — everyone else gets the first free candidate for their name.
  const changes: { id: string; name: string; from: string; to: string; why: string }[] = [];
  for (const s of students) {
    if (keep.has(s.id)) continue;
    const base = baseSlug(s.data.name) || "student";
    let next = base;
    for (let i = 2; taken.has(next); i++) next = `${base}-${i}`;
    taken.add(next);
    const from = s.data.slug || "";
    const why = !from ? "missing" : baseSlug(s.data.name) === from ? "collides with a namesake" : "drifted from the name";
    changes.push({ id: s.id, name: s.data.name, from, to: next, why });
  }

  console.log(`${students.length} students, ${changes.length} slug(s) to fix.\n`);
  for (const c of changes) {
    console.log(`  ${c.name} (${c.id})`);
    console.log(`    ${c.from || "(empty)"}  →  ${c.to}   [${c.why}]`);
  }
  if (changes.length === 0) {
    console.log("Nothing to do — every slug is unique and matches its name.");
    return;
  }

  if (!COMMIT) {
    console.log("\nDry run. Re-run with --commit to apply.");
    return;
  }

  const now = Date.now();
  const byId = new Map(students.map((s) => [s.id, s]));
  const batch = adminDb.batch();
  for (const c of changes) batch.update(byId.get(c.id)!.ref, { slug: c.to, updatedAt: now });

  // Same shape markDirty() writes (lib/publish-queue.server.ts) — imported
  // directly here would pull in "server-only", which throws outside Next.
  const scopes = new Set<string>();
  for (const c of changes) {
    const s = byId.get(c.id)!.data;
    if (!s.gender || !s.classYear || !s.department) continue;
    const key = `${s.gender}_${s.classYear}_${s.department}`;
    if (scopes.has(key)) continue;
    scopes.add(key);
    batch.set(
      adminDb.collection("publishQueue").doc(key),
      { gender: s.gender, classYear: s.classYear, department: s.department, dirtyAt: now },
      { merge: true }
    );
  }
  await batch.commit();

  console.log(`\nApplied ${changes.length} change(s); marked ${scopes.size} cohort(s) dirty.`);
  console.log("The publisher rebuilds those shards on its next run (~5 min).");
}

main().then(() => process.exit(0));
