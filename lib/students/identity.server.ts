import "server-only";

// Shared identity helpers — students are looked up by UID, Student ID (doc
// id) or normalized email ONLY. Never by name: this faculty has multiple
// students who share a full name, and a name-keyed lookup silently resolves
// to whichever one a query happens to return first.

/** trim + lowercase, applied at every point an email is compared or stored
 * as a claim key — Gmail casing is not guaranteed identical between what an
 * admin types by hand and what Firebase Auth reports for the same account. */
export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? "").trim().toLowerCase();
}

// computeUniqueSlug used to live here: it derived a name-based `slug` and made
// it unique by querying `students` for the candidate and taking the first one
// nobody held. Two things retired it.
//
// It was never race-safe — the query's answer is stale the instant it returns,
// which is the whole reason lib/students/username.server.ts makes the handle a
// DOCUMENT ID and claims it in a transaction instead.
//
// And it produced a SECOND name per student. `slug` never moved once assigned,
// so a student who renamed themselves still answered on the name they had
// given up: /profile/{oldName} kept opening them, which is precisely what
// releasing a handle is meant to stop. `slug` is now written as a mirror of
// `username` (see the three routes that build a Student), so there is one
// identity string per student and one mechanism guaranteeing it is theirs.
