import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { getSiteSettings } from "@/lib/settings.server";
import { dropReplacedPhoto } from "@/lib/photo-upload/replace.server";
import { normalizeEmail } from "@/lib/students/identity.server";
import { UsernameError, ensureUsername, releaseUsernames } from "@/lib/students/username.server";
import { isPersistableImageKey } from "@/lib/upload-keys";
import type { Department, Gender, Pending, SocialLinks, Student } from "@/lib/schema";

/**
 * A student saving their OWN profile — the single entry point for it, in both
 * modes of settings/site.autoApprove (lib/schema.ts SiteSettings):
 *
 *   auto-approve OFF → upsert the caller's `pending` submission. The admin
 *                      approves it and /api/admin/approve creates the card.
 *                      This is the behaviour the site shipped with.
 *   auto-approve ON  → create the live students/{id} card immediately, link
 *                      profiles/{uid} to it, and publish the cohort inline so
 *                      the yearbook has it before the tab is closed.
 *
 * WHY THE SERVER DECIDES. The obvious shape is a client that reads the flag
 * and picks a path — and it is wrong twice over. A client that says
 * "auto-approve is on" would be claiming the right to publish itself, and
 * the flag it read can be thirty seconds stale (the GET on /api/settings is
 * CDN-cached), so an honest client can pick the wrong path through no fault
 * of its own. Reading settings/site here, on the write, makes the toggle
 * mean exactly one thing and makes the client's copy a hint about which form
 * to draw, nothing more.
 *
 * The portal used to write the `pending` doc itself, straight to Firestore.
 * That path still exists in firestore.rules (a submitter may create and
 * revise their own pending doc) because the rules are the backstop, but the
 * portal no longer takes it: one route means the two modes cannot drift, and
 * the payload is now assembled server-side from validated pieces rather than
 * copied wholesale out of the request.
 */

const MAX_NAME = 120;
const MAX_LIST = 40; // tracks / skills
const MAX_ITEM = 80;
const MAX_URL = 500;

const SOCIAL_KEYS = ["github", "linkedin", "whatsapp", "facebook", "instagram"] as const;

function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    const item = cleanText(raw, MAX_ITEM);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

/** Rebuilt key by key — the request must not be able to add fields of its own
 * to a document the public site renders. Values stay as typed (script.js's
 * safeExternalUrl is what refuses a `javascript:` href at render time); this
 * is a shape and size bound. */
function cleanSocial(v: unknown): SocialLinks {
  const src = (v ?? {}) as Record<string, unknown>;
  const out: SocialLinks = {};
  for (const key of SOCIAL_KEYS) {
    const val = cleanText(src[key], MAX_URL);
    if (val) out[key] = val;
  }
  return out;
}

/** ensureUsername with its one EXPECTED failure — the handle is somebody
 * else's — turned into the 400 the editor renders under the field. Anything
 * else thrown is a real fault and must not be reported as a typo. */
async function resolveUsername(
  args: Parameters<typeof ensureUsername>[0]
): Promise<{ handle: string; error: null } | { handle: null; error: NextResponse }> {
  try {
    return { handle: await ensureUsername(args), error: null };
  } catch (err) {
    if (err instanceof UsernameError) {
      return { handle: null, error: NextResponse.json({ error: err.message, field: "username" }, { status: 400 }) };
    }
    throw err;
  }
}

export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  if (!(await rateLimit(`selfSubmit_${user.uid}`, 20, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many saves in a row. Try again in a few minutes." }, { status: 429 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    username?: string;
    gender?: Gender;
    department?: string;
    classYear?: string;
    tracks?: unknown;
    skills?: unknown;
    social?: unknown;
    photo?: string;
    // No `cover`. A stale cached client can still send one — it is read
    // nowhere and the field is written as "" below, so the request simply
    // clears it like every other save does.
    color?: string;
  };

  const name = cleanText(body.name, MAX_NAME);
  if (!name) return NextResponse.json({ error: "Add your full name." }, { status: 400 });

  const tracks = cleanList(body.tracks);
  const skills = cleanList(body.skills);
  const social = cleanSocial(body.social);

  // A photo key is only accepted if it is an object THIS account uploaded, or
  // the exact value already stored (pre-`u/{uid}/` records still live at the
  // bucket root and must survive an unrelated edit). Anything else — another
  // student's key, a shard, an off-site URL — is dropped in favour of what is
  // already there, silently: it can only arrive from a client that built the
  // request by hand, and there is no honest user to explain it to.
  const keepImage = (next: unknown, existing: string | undefined) => {
    const v = String(next ?? "").trim();
    if (!v) return "";
    if (v === (existing ?? "")) return v;
    return isPersistableImageKey(user.uid, v) ? v : (existing ?? "");
  };

  const now = Date.now();
  const ownedSnap = await adminDb.collection("students").where("ownerUid", "==", user.uid).limit(1).get();
  const ownedDoc = ownedSnap.docs[0] ?? null;

  // Any submission of theirs still sitting in the queue. Whichever branch runs
  // below, it stops being the live one — either it just became a real card, or
  // it is being revised in place.
  const pendingSnap = await adminDb
    .collection("pending")
    .where("submittedByUid", "==", user.uid)
    .where("type", "==", "student")
    .where("status", "==", "pending")
    .limit(1)
    .get();
  const openPending = pendingSnap.docs[0] ?? null;

  // ── Branch A — they already have a live card ────────────────────────────
  //
  // Reachable when the portal's own "is this live?" check disagrees with
  // Firestore (a half-finished claim, a stale in-memory profile, two tabs).
  // Rather than refuse, apply exactly the field set firestore.rules lets an
  // owner change on their own record — the scope fields (gender, department,
  // classYear) are NOT in it, because they decide which R2 shard the record
  // lives in and stay the admin's. Same boundary, enforced twice.
  if (ownedDoc) {
    const existing = ownedDoc.data() as Student;
    // A queued submission reserved its handle under the PENDING doc's id (the
    // id it was going to become). This account has a live card under a
    // different id, so that reservation is now a stranger holding the handle
    // its own owner is about to ask for. Hand it back before claiming.
    if (openPending) await releaseUsernames(openPending.id);
    // Before the batch: a rejected handle must leave the record untouched, not
    // half-saved with the old one still on it.
    const { handle, error } = await resolveUsername({
      desired: body.username,
      current: existing.username,
      name,
      studentId: ownedDoc.id,
      uid: user.uid,
    });
    if (error) return error;
    const updates: Partial<Student> = {
      name,
      username: handle,
      // The slug mirrors the handle here too, exactly as it does on create and
      // in the admin routes. Leaving it behind was not cosmetic: findStudentById
      // resolves doc id → username → SLUG, so a student who renamed kept
      // answering on the handle they had just given up — the old address still
      // opened them (and then rewrote itself to the new one), which is the
      // retention this feature exists to remove. Renaming has to release the
      // name from every field that can resolve it, not just from `usernames`.
      slug: handle,
      tracks,
      skills,
      social,
      photo: keepImage(body.photo, existing.photo),
      // Always cleared, never carried: the banner is generated from the record
      // (public/default-cover.js) and nothing can upload one any more. Written
      // rather than left alone so an edit also drops whatever a record kept
      // from before covers were removed — the R2 object then becomes a
      // sweepable orphan (scripts/gc-assets.ts).
      cover: "",
      color: cleanText(body.color, MAX_ITEM) || existing.color || "",
      updatedAt: now,
    };
    const batch = adminDb.batch();
    batch.update(ownedDoc.ref, updates);
    batch.set(
      adminDb.collection("profiles").doc(user.uid),
      { uid: user.uid, studentId: ownedDoc.id, updatedAt: now },
      { merge: true }
    );
    if (openPending) {
      batch.update(openPending.ref, {
        status: "approved",
        reviewNote: "Superseded — this account already has a live card.",
        updatedAt: now,
      });
    }
    await batch.commit();

    // Only after the card points at the new object: while it still pointed at
    // the old one, that key was the picture the site was serving.
    await dropReplacedPhoto(user.uid, existing.photo, updates.photo);

    const scope = {
      gender: existing.gender,
      classYear: existing.classYear,
      department: existing.department,
    };
    await markDirty(scope);
    const published = await publishScopeInline(scope);

    return NextResponse.json({
      live: true,
      studentId: ownedDoc.id,
      student: { ...existing, ...updates },
      published,
    });
  }

  // No card yet — from here on the cohort fields are load-bearing (they shard
  // the record and scope its project's team), so they get checked properly.
  const gender = body.gender === "male" || body.gender === "female" ? body.gender : null;
  const department = cleanText(body.department, MAX_ITEM);
  const classYear = cleanText(body.classYear, 4);
  if (!gender) return NextResponse.json({ error: "Pick the campus — Boys or Girls." }, { status: 400 });
  if (!department) return NextResponse.json({ error: "Pick your department." }, { status: 400 });
  if (!/^\d{4}$/.test(classYear)) {
    return NextResponse.json({ error: "Class year should be four digits — 2026, not 26." }, { status: 400 });
  }

  // The same two checks /api/admin/approve makes, for the same reason: the
  // publisher refuses an unknown department and one whose `genders` doesn't
  // include this student (lib/publish/build.ts), so a record that fails them
  // is written, charged, and never appears on the site. Failing here is the
  // difference between a sentence the student can act on and a card that
  // silently doesn't exist.
  const deptSnap = await adminDb.collection("departments").doc(department).get();
  const dept = deptSnap.exists ? (deptSnap.data() as Department) : null;
  if (!dept) return NextResponse.json({ error: `Unknown department "${department}"` }, { status: 400 });
  if (!dept.genders?.includes(gender)) {
    return NextResponse.json(
      { error: `${dept.nameEn} isn't offered on the ${gender === "female" ? "girls'" : "boys'"} campus` },
      { status: 400 }
    );
  }

  const photo = keepImage(body.photo, "");
  // See the edit branch above — a new card never carries one either.
  const cover = "";
  const color = cleanText(body.color, MAX_ITEM);
  const settings = await getSiteSettings();

  // ── Branch B — auto-approve OFF: the review queue ───────────────────────
  //
  // The payload is rebuilt from the validated values above and written under
  // exactly the keys /api/admin/approve reads, so approving it cannot fail on
  // a field the portal named differently.
  if (!settings.autoApprove) {
    const ref = openPending ? openPending.ref : adminDb.collection("pending").doc();
    // Reserved NOW, not at approval. The queue can hold a submission for days,
    // and two students who both picked "ahmed" while it sat there would both
    // be approved — the second one silently renamed, or the approval failing
    // on a field the admin can't fix. The pending doc's id is what
    // /api/admin/approve turns into students/{id}, so a reservation made
    // against it is already pointing at the right record.
    const { handle, error } = await resolveUsername({
      desired: body.username,
      current: (openPending?.data() as Pending | undefined)?.payload?.username as string | undefined,
      name,
      studentId: ref.id,
      uid: user.uid,
    });
    if (error) return error;
    const submission: Pending = {
      type: "student",
      status: "pending",
      submittedByUid: user.uid,
      submittedByEmail: normalizeEmail(user.email),
      submittedByName: name,
      createdAt: openPending ? ((openPending.data() as Pending).createdAt ?? now) : now,
      updatedAt: now,
      payload: { name, username: handle, gender, department, classYear, tracks, skills, social, photo, cover, color },
    };
    await ref.set(submission);
    return NextResponse.json({ live: false, pendingId: ref.id, username: handle });
  }

  // ── Branch C — auto-approve ON: publish it now ──────────────────────────
  const ref = adminDb.collection("students").doc();
  // Same hand-back as Branch A: they queued a submission while review was on,
  // the flag has since been turned off, and the card they are about to get has
  // a different id from the pending doc that holds their handle.
  if (openPending) await releaseUsernames(openPending.id);
  const { handle, error } = await resolveUsername({
    desired: body.username,
    current: (openPending?.data() as Pending | undefined)?.payload?.username as string | undefined,
    name,
    studentId: ref.id,
    uid: user.uid,
  });
  if (error) return error;
  // The slug IS the handle — one identity string per student, one uniqueness
  // mechanism (the transactional reservation) behind it. Keeping a separately
  // computed slug meant a renamed student still answered on their old name
  // through it, which is exactly what releasing the handle is supposed to end.
  const slug = handle;
  const student: Student = {
    name,
    username: handle,
    gender,
    classYear,
    department,
    tracks,
    sortOrder: now,
    slug,
    photo,
    cover,
    color,
    skills,
    social,
    email: normalizeEmail(user.email),
    // Claimed by construction: the account that submitted it IS the owner, so
    // there is no email-matching round trip to get wrong later.
    ownerUid: user.uid,
    claimed: true,
    createdAt: now,
    updatedAt: now,
  };

  const batch = adminDb.batch();
  batch.set(ref, student);
  batch.set(
    adminDb.collection("profiles").doc(user.uid),
    { uid: user.uid, studentId: ref.id, updatedAt: now },
    { merge: true }
  );
  if (openPending) {
    // They submitted while the queue was on and are saving again now that it
    // is off. Resolve the old entry instead of leaving the admin a submission
    // for a student who is already on the yearbook.
    batch.update(openPending.ref, {
      status: "approved",
      reviewNote: "Auto-approved — this profile was published without review.",
      updatedAt: now,
    });
  }
  await batch.commit();

  const scope = { gender, classYear, department };
  await markDirty(scope);
  // Inline, not queued: on Vercel Hobby the cron publisher runs once a DAY, so
  // a student who just watched "Saved" appear would open the yearbook and not
  // be on it. If this throws, the dirty marker stands and the cron picks it
  // up — the card itself is already committed either way.
  const published = await publishScopeInline(scope);

  return NextResponse.json({ live: true, studentId: ref.id, student, published, autoApproved: true });
}
