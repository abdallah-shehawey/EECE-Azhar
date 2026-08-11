import { NextResponse } from "next/server";
import { notifyAdmin, type NotifyPayload } from "@/lib/notify.server";
import { rateLimit } from "@/lib/rate-limit.server";

/**
 * The payload types a PUBLIC, unauthenticated caller may trigger.
 *
 * Deliberately narrower than NotifyPayload, and typed as a subset of it so the
 * compiler enforces the gap rather than a comment. `delete` is the reason:
 * that notification is the site's alarm — an unexpected one means someone is
 * destroying records — and an endpoint anyone can POST to must never be able
 * to send it. A forged alarm is not a harmless prank; it is how a real one
 * gets taught to be ignored.
 *
 * Anything added to NotifyPayload is therefore admin-only by default, and
 * opening it to the public means adding it here on purpose.
 */
const VALID_TYPES = ["contact", "document", "submission"] as const;
type PublicNotifyType = (typeof VALID_TYPES)[number];

function isPublicType(value: unknown): value is PublicNotifyType {
  return VALID_TYPES.includes(value as PublicNotifyType);
}
// Resend's free tier is 100 emails/day; a public endpoint that sends one per
// call can burn that in seconds. Keep the per-IP allowance well under it.
const MAX_PER_IP = 5;
const WINDOW_MS = 10 * 60 * 1000;
// The contact form's message is the only free text that reaches the email.
// It is HTML-escaped downstream (notify.server.ts::esc), so this is a size
// cap, not an injection guard.
const MAX_MESSAGE = 5000;
// `name` reaches the email SUBJECT and `email` is handed to Resend as
// `reply_to`. Both were taken verbatim: a 100 KB name produced a subject line
// no client renders, and a `reply_to` that isn't an address at all makes
// Resend reject the whole send — so a genuine notification is lost to a
// malformed one. Bounded and shape-checked here rather than trusted.
const MAX_NAME = 120;
const MAX_KIND = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clamp(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, max);
  return trimmed || undefined;
}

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
  const body = (await request.json().catch(() => null)) as
    | (Extract<NotifyPayload, { type: PublicNotifyType }> & { type: unknown })
    | null;
  if (!body || !isPublicType(body.type)) {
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

  // Rebuilt field by field rather than forwarded — the payload reaches an
  // email template, and only these keys belong in it.
  const email = clamp((body as { email?: unknown }).email, 254);
  const safe: NotifyPayload =
    body.type === "contact"
      ? {
          type: "contact",
          message: body.message.slice(0, MAX_MESSAGE),
          name: clamp((body as { name?: unknown }).name, MAX_NAME),
          email: email && EMAIL_RE.test(email) ? email : undefined,
        }
      : {
          type: body.type,
          kind: clamp((body as { kind?: unknown }).kind, MAX_KIND) ?? "submission",
          name: clamp((body as { name?: unknown }).name, MAX_NAME),
          ...(body.type === "document"
            ? { project: clamp((body as { project?: unknown }).project, MAX_NAME) }
            : {}),
        };

  await notifyAdmin(safe);
  return NextResponse.json({ success: true });
}
