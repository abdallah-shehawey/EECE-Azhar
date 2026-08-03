import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/rate-limit.server";
import { normalizeEmail } from "@/lib/students/identity.server";
import type { Student } from "@/lib/schema";

// Atomic replacement for the old client-side self-claim (public/portal.js's
// onAuthStateChanged used to updateDoc(students/{id}) and setDoc(profiles/{uid})
// as two independent, unguarded writes). If the first succeeded and the
// second failed — or vice versa — the account ended up "linked" in its own
// browser (profiles/{uid} existed) while students/{id}.ownerUid was never
// stamped, which is exactly what /api/projects/sync-membership keys on. That
// silent half-link was the single most-reported "I signed in but can't edit
// my project" report this site got. One batch() here means it's all or
// nothing.
//
// Matching is by normalized (trim+lowercase) email — never by name, and
// never case-sensitive, since an admin-typed card and Firebase's own token
// email are not guaranteed to agree on casing.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  if (!user.email) return NextResponse.json({ claimed: false, reason: "no-email" });

  // Idempotent ONLY when the link is actually complete — i.e. the card this
  // account points at carries this account's uid.
  //
  // A pointer alone proves nothing. Two reasons it cannot be trusted as
  // authority for stamping ownerUid:
  //
  //   1. It is exactly the half-link state described above — profiles/{uid}
  //      written, students/{id}.ownerUid never stamped. Returning "claimed"
  //      here would freeze that account in it forever, because the client
  //      only calls this route when it has no profile at all.
  //   2. firestore.rules lets any signed-in user create/update their OWN
  //      profiles/{uid} with an arbitrary `studentId` (onlyChanges(
  //      ['studentId','updatedAt'])). Honouring it without re-checking the
  //      email would hand anyone any unclaimed card they cared to name.
  //
  // So an incomplete link falls through to the same email-matched scan a
  // first-time claim runs, and the batch below repoints the profile as it
  // stamps the card. The claim is re-proved, never assumed.
  const profileSnap = await adminDb.collection("profiles").doc(user.uid).get();
  const existingStudentId = profileSnap.exists ? (profileSnap.data()?.studentId as string | undefined) : undefined;
  if (existingStudentId) {
    const existing = await adminDb.collection("students").doc(existingStudentId).get();
    if (existing.exists && (existing.data() as Student).ownerUid === user.uid) {
      return NextResponse.json({ claimed: true, studentId: existingStudentId, student: existing.data() });
    }
  }

  const callerEmail = normalizeEmail(user.email);

  // `ownerUid`, not `claimed`, decides whether a card is still free. They are
  // meant to agree, but the write that sets them is precisely the one that
  // used to fail halfway — and ownerUid is the field everything downstream
  // (sync-membership, the rules' owner check) actually reads, so it is the
  // one that defines ownership. A card left `claimed: true` with no owner is
  // therefore still claimable by the address on it; a card that already has a
  // different owner is never touched, whatever `claimed` says.
  const isFreeMatch = (s: Student) => !s.ownerUid && normalizeEmail(s.email) === callerEmail;

  // Fast path: an indexed equality read. Every write path stores the email
  // already normalized (lib/students/identity.server.ts::normalizeEmail is
  // applied in /api/admin/students/save and /api/admin/approve), so this is
  // the case for every card created since that landed.
  let match =
    (await adminDb.collection("students").where("email", "==", callerEmail).limit(10).get()).docs.find(
      (d) => isFreeMatch(d.data() as Student)
    ) ?? null;

  // Slow path — ONLY for records written before emails were normalized, where
  // "Ahmed@Gmail.com" can't be found by an equality query at all. This used to
  // be the only path: every sign-in read the entire students collection, so a
  // few visitors who aren't students at all could burn the day's whole
  // Firestore read quota between them, and the publish pipeline then failed
  // for everyone.
  //
  // Gated on a one-time marker, because the rate limit alone was a mitigation
  // and not the fix. The fast path finds nothing for a caller with NO card —
  // which is exactly the non-student visitor this is meant to protect against
  // — so control fell through to the full scan for that whole population, on
  // every sign-in, capped only at 5 per 10 minutes each. The scan is
  // self-healing: one complete pass leaves every stored email normalized, and
  // from then on the indexed query above can find anything this could. So the
  // pass that achieves that records the fact, and nobody pays for it again.
  //
  // `unrepaired === 0` is what proves the pass was complete. A pass that found
  // more than one batch could hold, or whose commit failed, must not claim the
  // collection is clean — it leaves the marker unwritten and the next sign-in
  // finishes the job.
  if (!match) {
    const markerRef = adminDb.collection("meta").doc("emailNormalization");
    const marker = await markerRef.get();

    if (!marker.exists || marker.data()?.done !== true) {
      if (!(await rateLimit(`selfClaimScan_${user.uid}`, 5, 10 * 60 * 1000))) {
        return NextResponse.json({ error: "Too many attempts. Try again shortly." }, { status: 429 });
      }
      const studentsSnap = await adminDb.collection("students").get();
      const repairs = adminDb.batch();
      let repairCount = 0;
      let unrepaired = 0;
      for (const d of studentsSnap.docs) {
        const s = d.data() as Student;
        const normalized = normalizeEmail(s.email);
        if (s.email && s.email !== normalized) {
          if (repairCount < 400) {
            repairs.update(d.ref, { email: normalized });
            repairCount++;
          } else {
            unrepaired++;
          }
        }
        if (!match && isFreeMatch(s)) match = d;
      }
      if (repairCount > 0) {
        await repairs.commit().catch((err) => {
          console.warn("self-claim: email normalization repair failed", err);
          unrepaired += repairCount;
        });
      }
      // Only claim completion when this pass really did leave nothing behind.
      // If it didn't, the next sign-in runs it again and finishes the job.
      if (unrepaired === 0) {
        await markerRef
          .set({ done: true, completedAt: Date.now(), scanned: studentsSnap.size, repaired: repairCount })
          .catch((err) => console.warn("self-claim: could not record the normalization marker", err));
      }
    }
  }

  if (!match) return NextResponse.json({ claimed: false, reason: "no-match" });

  const now = Date.now();
  const batch = adminDb.batch();
  batch.update(match.ref, { ownerUid: user.uid, claimed: true, updatedAt: now });
  batch.set(
    adminDb.collection("profiles").doc(user.uid),
    { uid: user.uid, studentId: match.id, updatedAt: now },
    { merge: true }
  );
  await batch.commit();

  return NextResponse.json({ claimed: true, studentId: match.id, student: { ...match.data(), ownerUid: user.uid, claimed: true } });
}
