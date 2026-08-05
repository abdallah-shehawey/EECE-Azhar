import "server-only";

// The student-chosen handle — "@abdallah-shehawey" on a profile, and a
// resolvable /profile/{username}.
//
// Uniqueness is the whole problem here, and it is deliberately NOT solved the
// way computeUniqueSlug solves it (query the collection, take the first free
// candidate). That check is correct only until the query returns: two students
// saving the same handle in the same second both read "free" and both write.
// It was tolerable for `slug` because nothing let a person CHOOSE a slug — the
// server derived it from the name and appended a counter, so a collision cost
// someone a "-2" they never saw. A handle a student typed and was told they
// could have is different: the loser has to be told no, and has to be told at
// the moment they ask.
//
// So the value itself is a document id in `usernames`, and claiming it is a
// transactional create-if-absent. Firestore serializes those, so exactly one
// of two racing claims wins and the other gets a sentence it can act on.
import { adminDb } from "@/lib/firebase/admin";
import { COLLECTIONS, type UsernameReservation } from "@/lib/schema";

export const USERNAME_MIN = 3;
// 32, not the 20 handles usually get: the backfill seeds every existing
// student's handle from their `slug`, and this faculty has real names that
// slugify past 20 characters ("abdelrahman-mohamed-adwe"). A cap that rejected
// the handle someone already has in circulation would be a rule that only ever
// fires on the people it is supposed to protect.
export const USERNAME_MAX = 32;

/** Thrown for anything the person typing can fix. The message is what they
 * read, so it follows content-plan.md §4.8 — say what to do, not what the
 * validator objected to. */
export class UsernameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsernameError";
  }
}

// Words that must never resolve to a person. Two groups, both load-bearing:
// paths this site routes on its own (a handle of "admin" makes /profile/admin
// ambiguous the day profiles move up a level), and the words a reader would
// reasonably assume are official.
const RESERVED = new Set([
  "about", "admin", "administrator", "api", "assets", "auth", "azhar", "contact",
  "css", "dashboard", "delete", "edit", "eece", "faculty", "favicon", "help",
  "home", "icons", "images", "img", "index", "js", "login", "logout", "me",
  "new", "news", "null", "offline", "official", "owner", "portal", "profile",
  "profiles", "project", "projects", "public", "robots", "root", "search",
  "settings", "signin", "signout", "signup", "sitemap", "staff", "static",
  "student", "students", "submit", "support", "sw", "team", "undefined",
  "university", "user", "users", "yearbook",
]);

/** Trim, drop a leading "@" (people type the handle the way they read it),
 * lower-case. Applied at every point a handle is compared or stored — a
 * reservation is only unique if "Ahmed" and "ahmed" are the same document. */
export function normalizeUsername(value: string | null | undefined): string {
  return String(value ?? "").trim().replace(/^@+/, "").toLowerCase();
}

/**
 * Validate a handle a HUMAN typed, and return it normalized.
 *
 * Deliberately narrow: letters, digits, and `.` `_` `-` between them. It has
 * to survive being a URL segment, a document id, and something a person reads
 * aloud, and the separators may not sit on either end or double up — "a--b"
 * and "a-" are the shapes that make two different-looking handles read as the
 * same one.
 */
export function validateUsername(raw: string | null | undefined): string {
  const handle = normalizeUsername(raw);
  if (!handle) throw new UsernameError("Pick a username — it's how your profile is linked.");
  if (handle.length < USERNAME_MIN) {
    throw new UsernameError(`Usernames are at least ${USERNAME_MIN} characters.`);
  }
  if (handle.length > USERNAME_MAX) {
    throw new UsernameError(`Keep it to ${USERNAME_MAX} characters or fewer.`);
  }
  if (!/^[a-z0-9]/.test(handle) || !/[a-z0-9]$/.test(handle)) {
    throw new UsernameError("Start and end with a letter or a number.");
  }
  if (!/^[a-z0-9._-]+$/.test(handle)) {
    throw new UsernameError("Use letters, numbers, and . _ - only.");
  }
  if (/[._-]{2}/.test(handle)) {
    throw new UsernameError("Don't put two dots, dashes or underscores next to each other.");
  }
  if (RESERVED.has(handle)) {
    throw new UsernameError("That word is reserved for the site — pick another.");
  }
  return handle;
}

/** A starting handle derived from a person's name. Byte-compatible with
 * lib/students/identity.server.ts's baseSlug, so a record whose handle was
 * never chosen by hand ends up agreeing with its own `slug` — which is what
 * makes /profile/{slug} and /profile/{username} the same URL for everyone the
 * backfill touched. */
export function usernameFromName(name: string): string {
  const base = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[؀-ۿ]/g, "") // drop Arabic chars so the handle stays URL-clean
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, USERNAME_MAX);
  // Re-trim: the slice can leave a trailing separator, which validate rejects.
  const trimmed = base.replace(/-+$/, "");
  return trimmed.length >= USERNAME_MIN ? trimmed : "";
}

function reservationRef(handle: string) {
  return adminDb.collection(COLLECTIONS.usernames).doc(handle);
}

/**
 * Is this handle free for `studentId` to use? A handle the student already
 * owns (their current one, or an alias they moved off) counts as free — that
 * is what lets someone change their mind and go back.
 *
 * Read-only, so it is safe on the availability endpoint. It is NOT the
 * uniqueness guarantee — claimUsername's transaction is. A caller that acted
 * on this answer alone would be back to the race this file exists to close.
 */
export async function isUsernameFree(handle: string, studentId?: string): Promise<boolean> {
  const snap = await reservationRef(handle).get();
  if (!snap.exists) return true;
  return (snap.data() as UsernameReservation).studentId === studentId;
}

/**
 * Take the handle, or fail because someone else has it.
 *
 * Both sides of a rename happen in the one transaction: the new reservation is
 * created and the outgoing one is DELETED, so the old handle names nobody the
 * instant the new one is taken and there is never a moment where a student
 * holds two names or none. Firestore requires every read before every write,
 * which is why the previous reservation is fetched up front rather than where
 * it is used.
 */
export async function claimUsername(opts: {
  handle: string;
  studentId: string;
  uid?: string;
  /** The handle this student is moving off, if any. */
  current?: string;
}): Promise<void> {
  const { handle, studentId, uid, current } = opts;
  const now = Date.now();
  const nextRef = reservationRef(handle);
  const prevRef = current && current !== handle ? reservationRef(current) : null;

  await adminDb.runTransaction(async (tx) => {
    const nextSnap = await tx.get(nextRef);
    const prevSnap = prevRef ? await tx.get(prevRef) : null;

    if (nextSnap.exists) {
      const held = nextSnap.data() as UsernameReservation;
      if (held.studentId !== studentId) {
        throw new UsernameError("That username is taken — try another.");
      }
    }

    // Release the handle they are leaving — the same moment they leave it, in
    // the same transaction that takes the new one, so there is never an
    // instant where a student holds two names or none. Changing your username
    // is a deliberate act, and the name goes back in the pool for whoever
    // wants it next (including them, if it is still there when they change
    // their mind). What that costs is spelled out in the interface doc.
    if (prevRef && prevSnap?.exists) {
      const held = prevSnap.data() as UsernameReservation;
      if (held.studentId === studentId) tx.delete(prevRef);
    }

    const reservation: UsernameReservation = {
      handle,
      studentId,
      ...(uid ? { uid } : {}),
      createdAt: nextSnap.exists ? ((nextSnap.data() as UsernameReservation).createdAt ?? now) : now,
      updatedAt: now,
    };
    tx.set(nextRef, reservation, { merge: true });
  });
}

/** First free handle for this name — `base`, then `base-2`, `base-3`… Each
 * candidate is CLAIMED, not just checked, so the winner of a race is the one
 * whose transaction committed. */
async function deriveUsername(name: string, studentId: string, uid?: string): Promise<string> {
  const base = usernameFromName(name) || "student";
  for (let i = 0; i < 50; i++) {
    const suffix = i === 0 ? "" : `-${i + 1}`;
    const candidate = `${base.slice(0, USERNAME_MAX - suffix.length).replace(/[._-]+$/, "")}${suffix}`;
    try {
      await claimUsername({ handle: candidate, studentId, uid });
      return candidate;
    } catch (err) {
      if (err instanceof UsernameError) continue; // taken — try the next one
      throw err;
    }
  }
  // Astronomically unlikely at this faculty's scale, but never loop forever.
  const fallback = `${base.slice(0, 20)}-${Date.now().toString(36)}`;
  await claimUsername({ handle: fallback, studentId, uid });
  return fallback;
}

/**
 * The one call every write path makes. Resolves what this record's handle
 * should be and reserves it, in that order, so the caller can write the value
 * straight onto the student document.
 *
 *   desired given  → validate, claim, or throw UsernameError for the client.
 *   nothing given  → keep what the record has (re-asserting the reservation, so
 *                    a record the backfill never reached heals itself on its
 *                    owner's next save), or derive one from the name.
 *
 * The self-heal path never THROWS on a collision. A student saving an unrelated
 * field must not be blocked because a handle they never typed turned out to be
 * spoken for; they quietly get the next free one instead. A handle they DID
 * type is the opposite — that one has to fail loudly.
 */
export async function ensureUsername(opts: {
  desired?: string | null;
  current?: string | null;
  name: string;
  studentId: string;
  uid?: string;
}): Promise<string> {
  const { desired, current, name, studentId, uid } = opts;
  const currentHandle = normalizeUsername(current);
  const wanted = normalizeUsername(desired);

  if (wanted && wanted !== currentHandle) {
    const handle = validateUsername(wanted);
    await claimUsername({ handle, studentId, uid, current: currentHandle || undefined });
    return handle;
  }

  if (currentHandle) {
    try {
      await claimUsername({ handle: currentHandle, studentId, uid });
      return currentHandle;
    } catch (err) {
      if (!(err instanceof UsernameError)) throw err;
      // Held by somebody else — a pre-reservation record whose handle was
      // claimed in the meantime. Move them rather than fail their save.
    }
  }

  return deriveUsername(name, studentId, uid);
}

/** Give every handle this student holds back to the pool. Called when the card
 * itself is deleted — at that point there is no profile left for an alias to
 * protect, and holding the name hostage helps nobody. */
export async function releaseUsernames(studentId: string): Promise<number> {
  const snap = await adminDb
    .collection(COLLECTIONS.usernames)
    .where("studentId", "==", studentId)
    .get();
  if (snap.empty) return 0;
  const batch = adminDb.batch();
  for (const doc of snap.docs) batch.delete(doc.ref);
  await batch.commit();
  return snap.size;
}

/** Suggest a free handle near the one they asked for — "ahmed" is taken, so
 * offer "ahmed-2". Purely advisory (the claim is still what decides), and it
 * gives up rather than hunt: an empty answer just means no suggestion. */
export async function suggestUsername(handle: string, studentId?: string): Promise<string> {
  const base = handle.replace(/-\d+$/, "").slice(0, USERNAME_MAX - 3).replace(/[._-]+$/, "");
  for (let i = 2; i <= 6; i++) {
    const candidate = `${base}-${i}`;
    if (await isUsernameFree(candidate, studentId)) return candidate;
  }
  return "";
}
