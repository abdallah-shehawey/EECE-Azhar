import "server-only";

// Admin notification emails via Resend — ported from api/notify.js, called
// as a plain function instead of a self-fetch to a second endpoint.
// A failure here must never fail the caller's operation — it only warns.
import { env } from "@/lib/env.server";
import { SITE_NAME } from "@/lib/site";

function esc(s: string | undefined): string {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

// RESEND_FROM may be a bare address ("notices@azhar-engineers.com") or already
// carry a display name ("Azhar Engineers <notices@…>"); a bare one gets the site
// name put in front of it so the inbox shows who is writing either way.
const SANDBOX_FROM = "onboarding@resend.dev";
function senderAddress(): string {
  const raw = (env.resendFrom ?? "").trim();
  if (!raw) return `${SITE_NAME} <${SANDBOX_FROM}>`;
  return raw.includes("<") ? raw : `${SITE_NAME} <${raw}>`;
}
/** True while the site is still sending as Resend's shared test domain, which
 *  can only ever deliver to the Resend account owner's own address. Worth
 *  saying out loud next to a failure — it is the likeliest explanation. */
function usingSandboxSender(): boolean {
  return senderAddress().includes(SANDBOX_FROM);
}
// The origin the buttons link back to. Vercel sets VERCEL_PROJECT_PRODUCTION_URL
// (bare host, no scheme) on every deployment, so the link stays right if the
// project is renamed or a custom domain is added; the literal is the fallback
// for local runs and matches public/index.html's canonical URL.
const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "https://azhar-engineers.vercel.app";
// script.js:modeToPath — the admin panel is a real route, not a hash.
const ADMIN_URL = `${SITE_URL}/admin`;

export type NotifyPayload =
  | { type: "contact"; name?: string; email?: string; message: string }
  | { type: "document"; name?: string; kind: string; project?: string }
  | { type: "submission"; name?: string; kind: string }
  // Something was destroyed. Sent on every admin delete, including the
  // admin's own — the point is that a deletion cannot happen quietly, and an
  // email the owner didn't expect is the whole signal (see SECURITY.md).
  | { type: "delete"; what: string; by: string; detail?: string; trashId?: string };

/* ── The template ────────────────────────────────────────────────────────
 * Email is not the web: no external stylesheet, no <style> block that
 * survives Gmail, no flexbox, no CSS variables, no web fonts. Everything
 * here is inline styles on nested tables, which is the one layout that
 * renders the same in Gmail, Outlook, and Apple Mail.
 *
 * Deliberately light-background: a dark card that inherits Gmail's dark mode
 * ends up dark-on-dark, and there is no media query that reliably fixes it
 * across clients. A white card with the site's cyan as the only accent reads
 * correctly in both modes.
 *
 * Every message is the same four parts — how urgent it is (the pill), who did
 * what (title), the detail worth reading (facts + body), and the one action
 * that follows (button) — so there's one template rather than three ad-hoc
 * strings.
 *
 * The one thing that varies by type is the accent. A profile waiting on a
 * decision and a document that files itself are not the same message, and the
 * admin reads these on a phone: the colour and the pill say which it is before
 * a word is read.
 */
const BG = "#eef2f6";
const CARD = "#ffffff";
const INK = "#0b1220";
const BODY = "#334155";
const MUTED = "#64748b";
const LINE = "#e6ebf1";
const SOFT = "#f8fafc";
const BRAND = "#0891b2";

interface Accent {
  /** Strong version — button fill, pill text, rule under the header. */
  solid: string;
  /** Tint behind the pill. */
  tint: string;
  /** The gradient's far end, for the hairline at the top of the card. */
  far: string;
}

const ACCENTS: Record<NotifyPayload["type"], Accent> = {
  // Waiting on a human decision — the only one that is actually a request.
  submission: { solid: "#b45309", tint: "#fef3c7", far: "#f59e0b" },
  // Already handled itself; this is a receipt.
  document: { solid: "#0e7490", tint: "#cffafe", far: "#22d3ee" },
  // A person is waiting for a reply, from outside the site.
  contact: { solid: "#4338ca", tint: "#e0e7ff", far: "#6366f1" },
  // Something is gone. Red because this is the one message that must be read
  // on sight if it wasn't expected — every other type can wait for evening.
  delete: { solid: "#b91c1c", tint: "#fee2e2", far: "#ef4444" },
};

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

interface Template {
  subject: string;
  preheader: string; // the grey line inboxes show next to the subject
  eyebrow: string;
  title: string;
  intro?: string;
  facts: [string, string][];
  bodyHtml?: string;
  action?: { label: string; href: string };
  footnote?: string;
  accent: Accent;
}

/* A padded <a>, not a styled <button>: Outlook drops button styling. Outlook
 * also ignores border-radius and padding on the <a> itself, so it gets a VML
 * rounded rectangle instead and everyone else gets the real one. The width is
 * estimated from the label because VML cannot size to its content. */
function button(label: string, href: string, accent: Accent): string {
  const width = Math.max(190, label.length * 9 + 56);
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 6px;">
    <tr><td>
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word"
        href="${esc(href)}" style="height:46px;v-text-anchor:middle;width:${width}px;"
        arcsize="20%" stroke="f" fillcolor="${accent.solid}">
        <w:anchorlock/>
        <center style="color:#ffffff;font-family:${FONT};font-size:15px;font-weight:bold;">${esc(label)}</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-- -->
      <a href="${esc(href)}"
         style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;background:${accent.solid};border-radius:10px;">${esc(label)}</a>
      <!--<![endif]-->
    </td></tr>
  </table>`;
}

/** Label/value rows — the facts of the notification, in a panel of their own so
 * they don't have to be read back out of a paragraph. */
function facts(rows: [string, string][]): string {
  if (!rows.length) return "";
  const cells = rows
    .map(
      // width:1% + nowrap is the table idiom for "shrink to the text" — without
      // it the label column split the panel in half and left the value stranded
      // an inch away from its own label.
      ([label, value], i) => `<tr>
        <td width="1%" style="width:1%;padding:${i === 0 ? "0" : "11px"} 18px 0 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};white-space:nowrap;vertical-align:top;">${esc(label)}</td>
        <td style="padding:${i === 0 ? "0" : "11px"} 0 0 0;font-family:${FONT};font-size:14px;line-height:1.5;color:${INK};font-weight:600;vertical-align:top;">${esc(value)}</td>
      </tr>`
    )
    .join("");
  return `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
         style="margin:22px 0 0;background:${SOFT};border:1px solid ${LINE};border-radius:12px;">
    <tr><td style="padding:18px 20px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${cells}</table>
    </td></tr>
  </table>`;
}

function render(t: Template): string {
  const a = t.accent;
  // Gmail crops the preheader out of the body but still shows it in the list —
  // the padding stops it pulling the next real sentence in after it.
  const preheaderPad = "&#847;&zwnj;&nbsp;".repeat(60);

  return `<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(t.subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
</head>
<body style="margin:0;padding:0;background:${BG};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(t.preheader)}${preheaderPad}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG};">
    <tr><td align="center" style="padding:32px 14px;">

      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
             style="width:100%;max-width:600px;background:${CARD};border:1px solid ${LINE};border-radius:16px;overflow:hidden;">

        <!-- accent rule: the colour is the message's category -->
        <tr><td style="height:4px;line-height:4px;font-size:0;background:${a.solid};background-image:linear-gradient(90deg,${a.solid},${a.far});">&nbsp;</td></tr>

        <!-- brand -->
        <tr><td style="padding:22px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="font-family:${FONT};font-size:15px;font-weight:700;color:${INK};letter-spacing:-0.01em;">
              ${esc(SITE_NAME)}
            </td>
            <td align="right" style="font-family:${FONT};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${MUTED};">
              Admin
            </td>
          </tr></table>
        </td></tr>

        <tr><td style="padding:18px 32px 0;">
          <!-- status pill -->
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="background:${a.tint};border-radius:99px;padding:6px 13px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.07em;text-transform:uppercase;color:${a.solid};">${esc(t.eyebrow)}</td>
          </tr></table>

          <h1 style="margin:16px 0 0;font-family:${FONT};font-size:23px;line-height:1.32;font-weight:700;color:${INK};letter-spacing:-0.02em;">${esc(t.title)}</h1>
          ${t.intro ? `<p style="margin:10px 0 0;font-family:${FONT};font-size:15px;line-height:1.65;color:${BODY};">${t.intro}</p>` : ""}
          ${facts(t.facts)}
          ${t.bodyHtml || ""}
          ${t.action ? button(t.action.label, t.action.href, a) : ""}
        </td></tr>

        ${
          t.footnote
            ? `<tr><td style="padding:20px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td style="border-top:1px solid ${LINE};padding-top:16px;font-family:${FONT};font-size:13px;line-height:1.6;color:${MUTED};">${t.footnote}</td></tr>
          </table>
        </td></tr>`
            : ""
        }

        <tr><td style="padding:22px 32px 26px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td style="border-top:1px solid ${LINE};padding-top:16px;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">
              Sent automatically by <a href="${esc(SITE_URL)}" style="color:${BRAND};text-decoration:none;font-weight:600;">${esc(SITE_NAME)}</a> because you're listed as an admin.
            </td></tr>
          </table>
        </td></tr>

      </table>

    </td></tr>
  </table>
</body>
</html>`;
}

function build(payload: NotifyPayload): Template & { replyTo?: string } {
  if (payload.type === "contact") {
    const who = payload.name || "A visitor";
    const accent = ACCENTS.contact;
    return {
      accent,
      subject: `${who} sent a message — ${SITE_NAME}`,
      preheader: payload.message.replace(/\s+/g, " ").slice(0, 120),
      eyebrow: "Contact form",
      title: `${who} sent a message`,
      replyTo: payload.email,
      facts: [
        ["From", payload.name || "—"],
        ["Email", payload.email || "not given"],
      ],
      bodyHtml: `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;">
          <tr>
            <td width="3" style="width:3px;background:${accent.solid};border-radius:3px;font-size:0;line-height:0;">&nbsp;</td>
            <td style="padding:2px 0 2px 16px;font-family:${FONT};font-size:15px;line-height:1.7;color:${INK};white-space:pre-wrap;">${esc(payload.message)}</td>
          </tr>
        </table>`,
      footnote: payload.email
        ? `Replying to this email goes straight to <strong style="color:${INK};">${esc(payload.email)}</strong>.`
        : "They left no email address, so there's no way to reply from here.",
    };
  }

  if (payload.type === "document") {
    const who = payload.name || "Someone";
    return {
      accent: ACCENTS.document,
      subject: payload.project
        ? `${payload.project} — ${payload.kind} uploaded`
        : `${payload.kind} uploaded — ${SITE_NAME}`,
      preheader: `${who} uploaded the ${payload.kind}. It publishes itself — no action needed.`,
      eyebrow: "Project document",
      title: `${who} uploaded the ${payload.kind}`,
      intro: "It publishes itself to Zenodo and archive.org — there is nothing to approve.",
      facts: [
        ["Uploaded by", who],
        ["Document", payload.kind],
        ...(payload.project ? ([["Project", payload.project]] as [string, string][]) : []),
      ],
      action: { label: "Open the documents queue", href: ADMIN_URL },
      footnote:
        "This is a notice, not a request. Only open the queue if the upload reports a failure.",
    };
  }

  if (payload.type === "delete") {
    return {
      accent: ACCENTS.delete,
      subject: `Deleted: ${payload.what} — ${SITE_NAME}`,
      preheader: `${payload.by} deleted ${payload.what}. If that wasn't you, act now.`,
      eyebrow: "Deletion",
      title: `${payload.what} was deleted`,
      intro: "Nothing is gone for good — the record is recoverable for 60 days.",
      facts: [
        ["Deleted by", payload.by],
        ["When", new Date().toUTCString()],
        ...(payload.detail ? ([["Also", payload.detail]] as [string, string][]) : []),
        ...(payload.trashId ? ([["Recovery id", payload.trashId]] as [string, string][]) : []),
      ],
      footnote: payload.trashId
        ? `Undo it with <strong style="color:${INK};">npx tsx scripts/trash.ts --restore=${esc(payload.trashId)}</strong>. ` +
          "If you did not do this, sign out of every session and change the admin password first — then restore."
        : "If you did not do this, sign out of every session and change the admin password now.",
    };
  }

  const who = payload.name || "Someone";
  return {
    accent: ACCENTS.submission,
    subject: `${payload.kind} awaiting approval — ${SITE_NAME}`,
    preheader: `${who} submitted a ${payload.kind} and it's waiting for you.`,
    eyebrow: "Needs approval",
    title: `${who} submitted a ${payload.kind}`,
    intro: "It stays off the site until you publish it.",
    facts: [
      ["Submitted by", who],
      ["Type", payload.kind],
    ],
    action: { label: "Review it", href: ADMIN_URL },
  };
}

/* Every outcome is logged, and the failures are logged as errors.
 *
 * A notification that never arrives is reported to us as "the site didn't tell
 * me", days later, with no way to tell apart the four things that produce it:
 * never called, not configured, rejected by Resend, or accepted and then not
 * delivered. `console.warn` put the middle two somewhere nobody looks — a
 * rejected key, an exhausted quota and a 429 all read as silence.
 *
 * So: a one-line success carrying the Resend id (the handle for asking Resend
 * what happened to that specific message), and console.error on every failure
 * path — including "not configured", which used to return in silence. None of
 * it can fail the caller: this is a courtesy notice, never a dependency of the
 * upload that triggered it.
 */
export async function notifyAdmin(payload: NotifyPayload): Promise<void> {
  const apiKey = env.resendApiKey;
  const adminEmail = env.adminEmails[0];
  if (!apiKey || !adminEmail) {
    console.error(
      `notifyAdmin: NOT SENT (${payload.type}) — ${!apiKey ? "RESEND_API_KEY" : "ADMIN_EMAILS"} is not set`
    );
    return;
  }

  const template = build(payload);
  const from = senderAddress();

  try {
    const body: Record<string, unknown> = {
      from,
      to: [adminEmail],
      subject: template.subject,
      html: render(template),
    };
    if (template.replyTo) body.reply_to = template.replyTo;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      console.error(
        `notifyAdmin: REJECTED by Resend (${payload.type}) — HTTP ${res.status} — from=${from} to=${adminEmail} — ${detail}` +
          (res.status === 429 ? " — rate limited or over the daily quota" : "")
      );
      return;
    }

    const id = (await res.json().catch(() => null) as { id?: string } | null)?.id ?? "";
    console.log(
      `notifyAdmin: accepted (${payload.type}) id=${id || "?"} to=${adminEmail}` +
        (usingSandboxSender()
          ? " — WARNING: sending as Resend's shared test domain, which only ever delivers to the Resend account owner and is filtered aggressively. Set RESEND_FROM to a verified domain."
          : "")
    );
  } catch (e) {
    console.error(`notifyAdmin: request FAILED (${payload.type}) —`, e instanceof Error ? e.message : e);
  }
}
