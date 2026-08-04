import "server-only";

// Shared identity helpers — students are looked up by UID, Student ID (doc
// id) or normalized email ONLY. Never by name: this faculty has multiple
// students who share a full name, and a name-keyed lookup silently resolves
// to whichever one a query happens to return first.
import { adminDb } from "@/lib/firebase/admin";
import { COLLECTIONS, type UsernameReservation } from "@/lib/schema";

/** trim + lowercase, applied at every point an email is compared or stored
 * as a claim key — Gmail casing is not guaranteed identical between what an
 * admin types by hand and what Firebase Auth reports for the same account. */
export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? "").trim().toLowerCase();
}

function baseSlug(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[؀-ۿ]/g, "") // drop Arabic chars so the slug stays URL-clean
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A `slug` unique across `students` at the moment it's assigned — the field
 * is decorative (lib/schema.ts) but IS read as a lookup key by
 * findStudentById's `bySlug` branch, so two students sharing a name must
 * never end up sharing a slug too (that's what let one profile URL
 * silently resolve to the wrong person). `excludeId` is the doc's own id,
 * so re-saving an existing card doesn't collide with itself.
 */
export async function computeUniqueSlug(name: string, excludeId?: string): Promise<string> {
  const base = baseSlug(name) || "student";
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`;
    const [snap, reserved] = await Promise.all([
      adminDb.collection("students").where("slug", "==", candidate).get(),
      // Slugs and handles share one URL namespace — /profile/{x} is resolved
      // against both (public/script.js findStudentById) — so a slug is only
      // free if no OTHER student is also holding it as a handle. Without this
      // a student who picked "@mohamed-ali" would silently lose their own
      // profile URL the day a second Mohamed Ali joined and was handed
      // "mohamed-ali" as a slug: the slug branch resolves first, so the link
      // they had been sharing would open somebody else's page.
      adminDb.collection(COLLECTIONS.usernames).doc(candidate).get(),
    ]);
    const collides =
      snap.docs.some((d) => d.id !== excludeId) ||
      (reserved.exists && (reserved.data() as UsernameReservation).studentId !== excludeId);
    if (!collides) return candidate;
  }
  // Astronomically unlikely at this faculty's scale, but never loop forever.
  return `${base}-${Date.now().toString(36)}`;
}
