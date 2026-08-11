import "server-only";

import { rateLimit } from "@/lib/rate-limit.server";

/**
 * A speed limit on destruction.
 *
 * Every delete on this site is already admin-only and already reversible
 * (lib/trash.server.ts). What neither of those stops is the case this guard is
 * for: someone who has got hold of an admin session and is walking the whole
 * yearbook, one delete call after another, in the seconds before anyone can
 * react. Rules cannot tell that request apart from a legitimate one — it IS a
 * legitimate one, from a credential the site trusts.
 *
 * So the boundary is rate rather than permission. An admin clearing up a few
 * stale records never notices the limit; a loop deleting everything gets six
 * documents in and then a wall, which turns a wipe into a small mess and buys
 * the time the alert email needs to be read.
 *
 * The window is per-admin (keyed by uid) rather than global: one admin hitting
 * the limit must not lock out another during an incident.
 */
const MAX_DELETES = 6;
const WINDOW_MS = 10 * 60 * 1000;

export interface DeleteGuardResult {
  ok: boolean;
  message: string;
}

export async function guardDelete(uid: string): Promise<DeleteGuardResult> {
  const allowed = await rateLimit(`delete:${uid}`, MAX_DELETES, WINDOW_MS);
  if (allowed) return { ok: true, message: "" };

  return {
    ok: false,
    message:
      `Too many deletions in a short time (${MAX_DELETES} per ${WINDOW_MS / 60000} minutes). ` +
      "Nothing was deleted. If this is really you, wait a few minutes and continue — " +
      "if it isn't, sign out of every session and change your password now.",
  };
}
