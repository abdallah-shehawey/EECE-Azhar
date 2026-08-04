import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireUser } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/rate-limit.server";
import {
  UsernameError,
  isUsernameFree,
  normalizeUsername,
  suggestUsername,
  validateUsername,
} from "@/lib/students/username.server";
import type { Profile } from "@/lib/schema";

/**
 * "Is this username free?" — the answer the editor shows under the field while
 * someone types, so they find out before they press Save rather than after.
 *
 * ADVISORY ONLY. The uniqueness guarantee is the transaction in
 * lib/students/username.server.ts::claimUsername; this endpoint reads, and a
 * read is stale the moment it returns. Nothing here decides anything — the
 * save still has to be allowed to say no.
 *
 * Signed-in and rate-limited. Not because a handle is secret (they are printed
 * on public profiles), but because an unauthenticated GET that answers
 * "does this string exist" for free is an endpoint someone eventually walks
 * the dictionary through, and this one costs a Firestore read per call.
 *
 * "Which record is asking" is resolved from the caller's own profiles/{uid}
 * claim, never from the query string — a caller who could name any record
 * would be told their own handle is free when it is somebody else's. The one
 * exception is an admin editing a student's card, who has to be told about the
 * TARGET's handle; that is checked, not asserted.
 */
export async function GET(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  // Generous: this fires on a debounced keystroke, so a person filling the
  // field in once legitimately spends a handful of calls.
  if (!(await rateLimit(`usernameCheck_${user.uid}`, 120, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "Slow down a moment, then try again." }, { status: 429 });
  }

  const params = new URL(request.url).searchParams;
  const raw = params.get("u");
  const forStudentId = params.get("studentId") ?? "";

  let handle: string;
  try {
    handle = validateUsername(raw);
  } catch (err) {
    if (err instanceof UsernameError) {
      return NextResponse.json({ available: false, handle: normalizeUsername(raw), error: err.message });
    }
    throw err;
  }

  // Which record is "mine" — so re-checking the handle I already own answers
  // "yes", not "taken by you".
  let ownStudentId: string | undefined;
  if (forStudentId && (await isAdmin(user))) {
    ownStudentId = forStudentId;
  } else {
    const profileSnap = await adminDb.collection("profiles").doc(user.uid).get();
    ownStudentId = profileSnap.exists ? (profileSnap.data() as Profile).studentId : undefined;
  }

  const available = await isUsernameFree(handle, ownStudentId);
  if (available) return NextResponse.json({ available: true, handle });

  return NextResponse.json({
    available: false,
    handle,
    error: "That username is taken — try another.",
    suggestion: await suggestUsername(handle, ownStudentId),
  });
}
