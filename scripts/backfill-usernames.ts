/**
 * Give every existing student a handle, and reserve it.
 *
 *   npx tsx scripts/backfill-usernames.ts             # dry-run (default)
 *   npx tsx scripts/backfill-usernames.ts --commit    # write
 *
 * The handle is seeded FROM `slug`, not derived fresh from the name. That is
 * the whole design of this migration:
 *
 *   - `slug` is already unique across `students` (lib/students/identity.server.ts
 *     computeUniqueSlug, and scripts/backfill-slugs.ts retroactively), so
 *     seeding from it cannot produce a collision this script has to invent a
 *     "-2" for.
 *   - It is already the profile URL. Seeding from it means /profile/{slug} and
 *     /profile/{username} are the same URL for everybody on day one, so the
 *     new lookup branch in findStudentById can never resolve an existing,
 *     shared link to a different person.
 *
 * Both the student document AND the usernames/{handle} reservation are
 * written. A card carrying a handle with no reservation behind it is the one
 * state the uniqueness constraint cannot survive — the next person to ask for
 * that handle would be told it is free.
 *
 * Re-runnable: a student who already has a handle backed by their own
 * reservation is skipped entirely.
 */
import { adminDb } from "./lib/firebase-admin";
import type { Student, UsernameReservation } from "../lib/schema";

const COMMIT = process.argv.includes("--commit");

const USERNAME_MIN = 3;
const USERNAME_MAX = 32;

/** Byte-compatible with lib/students/username.server.ts::usernameFromName.
 * Imported rather than copied would be better — but that module is
 * "server-only"-guarded, which throws outside Next (see scripts/lib/env.ts). */
function handleFromName(name: string): string {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[؀-ۿ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, USERNAME_MAX)
    .replace(/-+$/, "");
  return base.length >= USERNAME_MIN ? base : "";
}

/** A slug can be shorter than the handle minimum, or (for an Arabic-only name)
 * empty — neither is a legal handle, so those fall back to the name and then
 * to a generic base the numbering below disambiguates. */
function seedFrom(student: Student): string {
  const fromSlug = String(student.slug || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (fromSlug.length >= USERNAME_MIN) return fromSlug.slice(0, USERNAME_MAX).replace(/[._-]+$/, "");
  return handleFromName(student.name) || "student";
}

async function main() {
  const [studentSnap, reservedSnap] = await Promise.all([
    adminDb.collection("students").get(),
    adminDb.collection("usernames").get(),
  ]);

  // Stable order so a dry-run is a truthful preview of --commit: whoever was
  // created first keeps the bare handle when two seeds collide.
  const students = studentSnap.docs
    .map((d) => ({ id: d.id, ref: d.ref, data: d.data() as Student }))
    .sort((a, b) => (a.data.createdAt ?? 0) - (b.data.createdAt ?? 0) || a.id.localeCompare(b.id));

  // Handle -> studentId, for everything already reserved. Seeded from the live
  // collection so a partial previous run is respected rather than fought.
  const takenBy = new Map<string, string>();
  for (const doc of reservedSnap.docs) {
    takenBy.set(doc.id, (doc.data() as UsernameReservation).studentId);
  }

  const plan: { id: string; name: string; handle: string; why: string }[] = [];
  const skipped: string[] = [];

  for (const s of students) {
    const current = String(s.data.username || "").toLowerCase();
    if (current && takenBy.get(current) === s.id) {
      skipped.push(`${s.data.name} — already @${current}`);
      continue;
    }

    // Keep the handle they already carry if nobody else holds it: the record
    // just needs its missing reservation written.
    if (current && !takenBy.has(current)) {
      takenBy.set(current, s.id);
      plan.push({ id: s.id, name: s.data.name, handle: current, why: "reservation missing" });
      continue;
    }

    const base = seedFrom(s.data);
    let handle = base;
    for (let i = 2; takenBy.has(handle) && takenBy.get(handle) !== s.id; i++) {
      const suffix = `-${i}`;
      handle = `${base.slice(0, USERNAME_MAX - suffix.length).replace(/[._-]+$/, "")}${suffix}`;
    }
    takenBy.set(handle, s.id);
    plan.push({
      id: s.id,
      name: s.data.name,
      handle,
      why: current ? `moved off @${current} (held by someone else)` : handle === base ? "from slug" : "slug taken",
    });
  }

  console.log(`${students.length} students · ${plan.length} to write · ${skipped.length} already done\n`);
  for (const p of plan) console.log(`  ${p.name.padEnd(32)} → @${p.handle}   [${p.why}]`);
  if (skipped.length) {
    console.log(`\nSkipped:`);
    for (const s of skipped) console.log(`  ${s}`);
  }
  if (!plan.length) {
    console.log("\nNothing to do — every student has a reserved handle.");
    return;
  }
  if (!COMMIT) {
    console.log("\nDry run. Re-run with --commit to apply.");
    return;
  }

  const now = Date.now();
  const byId = new Map(students.map((s) => [s.id, s]));
  const batch = adminDb.batch();
  for (const p of plan) {
    const s = byId.get(p.id)!;
    batch.update(s.ref, { username: p.handle, updatedAt: now });
    const reservation: UsernameReservation = {
      handle: p.handle,
      studentId: p.id,
      ...(s.data.ownerUid ? { uid: s.data.ownerUid } : {}),
      primary: true,
      createdAt: now,
      updatedAt: now,
    };
    batch.set(adminDb.collection("usernames").doc(p.handle), reservation);
  }

  // Same shape markDirty() writes (lib/publish-queue.server.ts) — importing it
  // directly would pull in "server-only", which throws outside Next. The handle
  // rides on the published StudentCard, so every touched cohort needs its shard
  // rebuilt or the profile falls back to the slower Firestore top-up.
  const scopes = new Set<string>();
  for (const p of plan) {
    const s = byId.get(p.id)!.data;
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
  console.log(`\nApplied ${plan.length} handle(s); marked ${scopes.size} cohort(s) dirty.`);
  console.log("Run `npx tsx scripts/publish.ts --scope=all` to rebuild the shards now,");
  console.log("or leave it to the publisher's next run.");
}

main().then(() => process.exit(0));
