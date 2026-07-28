import { NextResponse } from "next/server";
import { notifyAdmin, type NotifyPayload } from "@/lib/notify.server";
import { rateLimit } from "@/lib/rate-limit.server";

const VALID_TYPES = new Set(["contact", "document", "submission"]);
// Resend's free tier is 100 emails/day; a public endpoint that sends one per
// call can burn that in seconds. Keep the per-IP allowance well under it.
const MAX_PER_IP = 5;
const WINDOW_MS = 10 * 60 * 1000;
// The contact form's message is the only free text that reaches the email.
// It is HTML-escaped downstream (notify.server.ts::esc), so this is a size
// cap, not an injection guard.
const MAX_MESSAGE = 5000;

/**
 * Stays unauthenticated on purpose — this backs the public contact form, so
 * requiring a token would mean only signed-in students could reach the admin.
 *
 * But "no auth" was previously also "no limit", and that is a different
 * claim than the one the old comment made. The endpoint sends real email via
 * Resend on a metered quota, to a fixed inbox, with a caller-supplied
 * `reply_to`. Unauthenticated + unmetered makes it a free inbox-flooder that
 * also exhausts the daily send quota, after which genuine "a student
 * submitted something" notifications silently stop arriving — the failure is
 * quiet because notifyAdmin() only warns. Hence a per-IP cap and a strict
 * payload check instead of a token.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as NotifyPayload | null;
  if (!body || !body.type || !VALID_TYPES.has(body.type)) {
    return NextResponse.json({ error: "Missing or invalid type" }, { status: 400 });
  }
  if (body.type === "contact" && typeof body.message !== "string") {
    return NextResponse.json({ error: "Missing message" }, { status: 400 });
  }
  if (body.type === "contact" && body.message.length > MAX_MESSAGE) {
    return NextResponse.json({ error: "Message too long" }, { status: 413 });
  }

  // Vercel sets x-forwarded-for; the left-most entry is the client. Falling
  // back to a shared bucket is intentional — if the header is missing we
  // cannot tell callers apart, and one shared limit is safer than none.
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await rateLimit(`notify_${ip}`, MAX_PER_IP, WINDOW_MS))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  await notifyAdmin(body);
  return NextResponse.json({ success: true });
}
