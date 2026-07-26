import "server-only";

import { getAdminAuth, adminDb } from "../firebase/admin";
import { env } from "../env.server";

export class AuthError extends Error {
  constructor(
    public status: 401 | 403,
    message: string
  ) {
    super(message);
  }
}

export interface AuthedUser {
  uid: string;
  email?: string;
}

/** Verifies the caller's Firebase ID token. Does not check admin status. */
export async function requireUser(req: Request): Promise<AuthedUser> {
  const header = req.headers.get("authorization") ?? "";
  const idToken = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!idToken) throw new AuthError(401, "Missing bearer token");

  // Two very different failures used to collapse into one bare 401: a token the
  // caller really can't use, and the Auth SDK failing to load at all. The second
  // one makes every signed-in admin look signed-out — the whole admin panel goes
  // quietly read-only — so keep them apart, in the message and in the logs.
  let auth: Awaited<ReturnType<typeof getAdminAuth>>;
  try {
    auth = await getAdminAuth();
  } catch (err) {
    console.error("[auth] firebase-admin/auth failed to load:", err);
    throw new AuthError(401, "Auth unavailable");
  }

  try {
    const decoded = await auth.verifyIdToken(idToken);
    return { uid: decoded.uid, email: decoded.email };
  } catch (err) {
    console.warn("[auth] token rejected:", (err as Error)?.message);
    throw new AuthError(401, "Invalid or expired token");
  }
}

/**
 * Mirrors the dual admin check the old RTDB rules used (database.rules.json
 * / api/_lib/auth.js): a hardcoded owner email, OR the forward-looking
 * profiles/{uid}.isAdmin flag. Keep this in sync with firestore.rules'
 * isAdmin() — they must never disagree about who is an admin.
 */
export async function requireAdmin(req: Request): Promise<AuthedUser> {
  const user = await requireUser(req);
  const email = user.email?.toLowerCase();
  if (email && env.adminEmails.includes(email)) return user;

  const profile = await adminDb.collection("profiles").doc(user.uid).get();
  if (profile.exists && profile.data()?.isAdmin === true) return user;

  throw new AuthError(403, "Admin access required");
}

export async function isAdmin(user: AuthedUser): Promise<boolean> {
  const email = user.email?.toLowerCase();
  if (email && env.adminEmails.includes(email)) return true;
  const profile = await adminDb.collection("profiles").doc(user.uid).get();
  return profile.exists && profile.data()?.isAdmin === true;
}

/**
 * Admin, or a uid listed in projects/{projectId}.memberUids — the
 * authorization boundary for every thesis/proposal endpoint (mirrors
 * canEditProject in the old api/_lib/auth.js). Returns the project doc so
 * callers don't have to re-fetch it.
 */
export async function requireProjectMember(
  req: Request,
  projectId: string
): Promise<{ user: AuthedUser; project: FirebaseFirestore.DocumentData }> {
  const user = await requireUser(req);
  const projectSnap = await adminDb.collection("projects").doc(projectId).get();
  if (!projectSnap.exists) throw new AuthError(403, "You are not on this project");
  const project = projectSnap.data() as FirebaseFirestore.DocumentData;

  if (await isAdmin(user)) return { user, project };
  if (project.memberUids?.[user.uid] === true) return { user, project };
  throw new AuthError(403, "You are not on this project");
}

/**
 * Admin, or the uid that submitted this pending/{id} doc — the boundary for
 * the photo-staging endpoints (a submission's photo belongs to whoever is
 * submitting it, before any student doc exists to check ownership against).
 */
export async function requirePendingOwner(
  req: Request,
  pendingId: string
): Promise<{ user: AuthedUser; pending: FirebaseFirestore.DocumentData }> {
  const user = await requireUser(req);
  const snap = await adminDb.collection("pending").doc(pendingId).get();
  if (!snap.exists) throw new AuthError(403, "Submission not found");
  const pending = snap.data() as FirebaseFirestore.DocumentData;

  if (await isAdmin(user)) return { user, pending };
  if (pending.submittedByUid === user.uid) return { user, pending };
  throw new AuthError(403, "Not your submission");
}

/** Admin, or the claimed owner of students/{studentId} — the boundary for
 * uploading a REPLACEMENT photo on an already-live record (the portal's edit
 * flow, as opposed to a brand new submission's staged photo). */
export async function requireStudentOwner(
  req: Request,
  studentId: string
): Promise<{ user: AuthedUser; student: FirebaseFirestore.DocumentData }> {
  const user = await requireUser(req);
  const snap = await adminDb.collection("students").doc(studentId).get();
  if (!snap.exists) throw new AuthError(403, "Student not found");
  const student = snap.data() as FirebaseFirestore.DocumentData;

  if (await isAdmin(user)) return { user, student };
  if (student.ownerUid === user.uid) return { user, student };
  throw new AuthError(403, "Not your page");
}
