import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { markDirty } from "@/lib/publish-queue.server";
import { copyObject, deleteObject, headObject, permanentKey, stagingKey } from "@/lib/photo-upload/staging.server";
import { R2_KEYS } from "@/lib/r2-keys";
import { normalizeEmail } from "@/lib/students/identity.server";
import { ensureUsername } from "@/lib/students/username.server";
import type { Department, Gender, Pending, Student } from "@/lib/schema";

// Approves a `pending` submission (Rewrite-architecture-plan.md §5). The
// pending doc's OWN id becomes the new students/{id} doc id — still opaque
// (a Firestore auto-id, §4.1), and it's what let the submission's photo be
// staged under staging/photos/{pendingId}/ before any student doc existed.
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const { pendingId } = (await request.json().catch(() => ({}))) as { pendingId?: string };
  if (!pendingId) return NextResponse.json({ error: "Missing pendingId" }, { status: 400 });

  const pendingRef = adminDb.collection("pending").doc(pendingId);
  const pendingSnap = await pendingRef.get();
  if (!pendingSnap.exists) return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  const pending = pendingSnap.data() as Pending;
  if (pending.status !== "pending") {
    return NextResponse.json({ error: "Already resolved" }, { status: 409 });
  }
  if (pending.type !== "student") {
    return NextResponse.json({ error: `Approving type "${pending.type}" isn't supported yet` }, { status: 400 });
  }

  const payload = pending.payload as {
    name: string;
    username?: string;
    gender: Gender;
    department: string;
    classYear: string;
    tracks?: string[];
    skills?: string[];
    social?: Student["social"];
    // Set when the submitter uploaded a photo through the simple flat-key
    // /api/upload route (the old vanilla-JS frontend's submission form) rather
    // than the presigned staging pipeline below — already a valid
    // bucket-relative key, used as-is if no staged photo exists.
    photo?: string;
  };

  // The (gender, department) pair has to be one the faculty actually offers, or
  // the publisher silently skips the cohort it would belong to
  // (lib/publish/build.ts refuses an unknown department, and one whose
  // `genders` doesn't include this student) — the student would be approved,
  // charged a write, and never appear on the site. Fail loudly here instead.
  if (!payload.gender || !payload.department || !payload.classYear) {
    return NextResponse.json({ error: "Submission is missing campus, department or class year" }, { status: 400 });
  }
  const deptSnap = await adminDb.collection("departments").doc(payload.department).get();
  const dept = deptSnap.exists ? (deptSnap.data() as Department) : null;
  if (!dept) {
    return NextResponse.json({ error: `Unknown department "${payload.department}"` }, { status: 400 });
  }
  if (!dept.genders?.includes(payload.gender)) {
    return NextResponse.json(
      { error: `${dept.nameEn} isn't offered on the ${payload.gender === "female" ? "girls'" : "boys'"} campus` },
      { status: 400 }
    );
  }

  // Photo: staged under staging/photos/{pendingId}/ if the submitter chose
  // one. Copy both sizes to their permanent home, then drop the staging
  // copies — mirrors the thesis pipeline's "copy once both destinations are
  // confirmed" pattern.
  let photoKey: string | undefined;
  try {
    await headObject(stagingKey(pendingId, "thumb"));
    await Promise.all([
      copyObject(stagingKey(pendingId, "thumb"), permanentKey(pendingId, "thumb")),
      copyObject(stagingKey(pendingId, "full"), permanentKey(pendingId, "full")),
    ]);
    await Promise.all([
      deleteObject(stagingKey(pendingId, "thumb")).catch(() => {}),
      deleteObject(stagingKey(pendingId, "full")).catch(() => {}),
    ]);
    photoKey = R2_KEYS.imgThumb(pendingId);
  } catch {
    // No staged photo — a submission is never blocked on having one.
  }

  const now = Date.now();
  // /api/students/self-submit already reserved this handle against the pending
  // doc's id — which is the id being created here — so the normal case is
  // simply re-asserting a reservation this record already owns. Passing it as
  // `current` rather than `desired` is what makes that a no-op instead of a
  // rename, and it means an approval can never be blocked by a handle: the
  // admin is not the person who could fix it, and a submission they cannot
  // approve is worse than a student who gets "-2" on the end.
  const username = await ensureUsername({
    current: payload.username,
    name: payload.name,
    studentId: pendingId,
    uid: pending.submittedByUid,
  });
  // One identity string: the slug mirrors the handle rather than being derived
  // separately, so there is no second name a renamed student still answers on.
  const slug = username;
  const student: Student = {
    name: payload.name,
    username,
    gender: payload.gender,
    classYear: payload.classYear,
    department: payload.department,
    tracks: payload.tracks ?? [],
    sortOrder: now,
    slug,
    photo: photoKey ?? payload.photo,
    // Never from the payload: covers are generated, not uploaded
    // (public/default-cover.js). A submission queued before they were removed
    // can still carry one, and approving it must not bring it back.
    cover: "",
    skills: payload.skills ?? [],
    social: payload.social ?? {},
    email: normalizeEmail(pending.submittedByEmail),
    ownerUid: pending.submittedByUid,
    claimed: true,
    createdAt: now,
    updatedAt: now,
  };

  const batch = adminDb.batch();
  batch.set(adminDb.collection("students").doc(pendingId), student);
  batch.update(pendingRef, { status: "approved", updatedAt: now });
  batch.set(
    adminDb.collection("profiles").doc(pending.submittedByUid),
    { uid: pending.submittedByUid, studentId: pendingId, updatedAt: now },
    { merge: true }
  );
  await batch.commit();

  await markDirty({ gender: payload.gender, classYear: payload.classYear, department: payload.department });

  return NextResponse.json({ success: true, studentId: pendingId, approvedBy: admin.uid });
}
