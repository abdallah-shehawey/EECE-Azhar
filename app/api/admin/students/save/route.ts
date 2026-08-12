import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { publishScopeInline } from "@/lib/publish/inline.server";
import { normalizeEmail } from "@/lib/students/identity.server";
import { UsernameError, ensureUsername } from "@/lib/students/username.server";
import type { Gender, Student } from "@/lib/schema";

// The admin "add a student card" / "edit a student's card" editor used to
// write students/{id} directly from the browser (firestore.rules already
// gives isAdmin() unrestricted access there) — there was no dedicated route
// for it, unlike every other admin mutation. That meant two things nothing
// else here has: a `slug` computed from the name with no uniqueness check
// (two students sharing a name got the identical profile URL, and whichever
// the client's `.find()` hit first silently won it), and an email stored
// with no normalization. Both are fixed by moving the write here.
export async function POST(request: Request) {
  try {
    await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const body = (await request.json().catch(() => ({}))) as {
    studentId?: string; // present => edit; absent => new card
    name?: string;
    username?: string;
    gender?: Gender;
    department?: string;
    classYear?: string;
    tracks?: string[];
    skills?: string[];
    photo?: string;
    color?: string;
    social?: Student["social"];
    email?: string;
    ownerUid?: string;
  };

  const name = String(body.name || "").trim();
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  if (!body.gender || !body.department || !body.classYear) {
    return NextResponse.json({ error: "Campus, department and class year are required" }, { status: 400 });
  }

  const now = Date.now();
  const isEdit = !!body.studentId;
  const ref = isEdit
    ? adminDb.collection("students").doc(body.studentId!)
    : adminDb.collection("students").doc();

  let existing: Student | null = null;
  if (isEdit) {
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Student not found" }, { status: 404 });
    existing = snap.data() as Student;
  }

  const ownerUid = body.ownerUid || existing?.ownerUid || "";
  const email = normalizeEmail(body.email ?? existing?.email ?? "");

  // An admin editing someone else's card may set their handle too, and gets
  // the same "taken" answer a student would — being an admin does not make a
  // handle free, it would just take it off whoever holds it. Resolved before
  // the batch so a rejected handle leaves the card exactly as it was.
  let username: string;
  try {
    username = await ensureUsername({
      desired: body.username,
      current: existing?.username,
      name,
      studentId: ref.id,
      uid: ownerUid || undefined,
    });
  } catch (err) {
    if (err instanceof UsernameError) {
      return NextResponse.json({ error: err.message, field: "username" }, { status: 400 });
    }
    throw err;
  }

  // One identity string. The handle already moves only when the student (or an
  // admin) deliberately changes it, so mirroring it into `slug` keeps the old
  // guarantee — an unrelated field edit never moves anyone's profile URL —
  // without leaving a second name the record still answers on after a rename.
  const slug = username;

  const student: Student = {
    name,
    username,
    gender: body.gender,
    classYear: body.classYear,
    department: body.department,
    tracks: body.tracks ?? existing?.tracks ?? [],
    slug,
    photo: body.photo ?? existing?.photo,
    // Not `body.cover ?? existing?.cover`: the banner is generated from the
    // record (public/default-cover.js) and nothing uploads one, so an admin
    // save clears the field like every other write path does — including on
    // the records that still carried a cover from before.
    cover: "",
    color: body.color ?? existing?.color,
    skills: body.skills ?? existing?.skills ?? [],
    social: body.social ?? existing?.social ?? {},
    email,
    ownerUid,
    claimed: !!ownerUid,
    sortOrder: existing?.sortOrder ?? now,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(existing?.graduationProject ? { graduationProject: existing.graduationProject } : {}),
  };

  const batch = adminDb.batch();
  batch.set(ref, student);
  if (ownerUid) {
    batch.set(adminDb.collection("profiles").doc(ownerUid), { uid: ownerUid, studentId: ref.id, updatedAt: now }, { merge: true });
  }
  await batch.commit();

  const scope = { gender: student.gender, classYear: student.classYear, department: student.department };
  await markDirty(scope);
  // Admin actions publish inline (same reasoning as approve / delete) — an
  // admin who just added or edited a card expects it on the yearbook the
  // moment the editor closes, not after the next cron run.
  //
  // Via the shared helper rather than a local runPublish: the helper also
  // CLEARS the dirty marker it just satisfied. Doing the publish by hand
  // here left the cohort queued after a successful flush, so the next cron
  // tick rebuilt an already-current shard every single time an admin saved a
  // card. Failures still leave the marker standing, which is the point of it.
  const published = await publishScopeInline(scope);

  return NextResponse.json({ success: true, studentId: ref.id, student, published });
}
