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

const FROM = `${SITE_NAME} <onboarding@resend.dev>`;
// The origin the buttons link back to. Vercel sets VERCEL_PROJECT_PRODUCTION_URL
// (bare host, no scheme) on every deployment, so the link stays right if the
// project is renamed or a custom domain is added; the literal is the fallback
// for local runs and matches public/index.html's canonical URL.
const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "https://eece57-azhar.vercel.app";
// script.js:modeToPath — the admin panel is a real route, not a hash.
const ADMIN_URL = `${SITE_URL}/admin`;

export type NotifyPayload =
  | { type: "contact"; name?: string; email?: string; message: string }
  | { type: "document"; name?: string; kind: string; project?: string }
  | { type: "submission"; name?: string; kind: string };

/* ── The template ────────────────────────────────────────────────────────
 * Email is not the web: no external stylesheet, no <style> block that
 * survives Gmail, no flexbox, no CSS variables. Everything here is inline
 * styles on nested tables, which is the one layout that renders the same in
 * Gmail, Outlook, and Apple Mail.
 *
 * Deliberately light-background: a dark card that inherits Gmail's dark mode
 * ends up dark-on-dark, and there is no media query that reliably fixes it
 * across clients. A white card with the site's cyan as the only accent reads
 * correctly in both modes.
 *
 * Every message is the same three parts — who did what (title), the detail
 * worth reading (body), and the one action that follows (button) — so
 * there's one template rather than three ad-hoc strings.
 */
const BG = "#f1f5f9";
const CARD = "#ffffff";
const INK = "#0f172a";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const ACCENT = "#0891b2";

interface Template {
  subject: string;
  preheader: string; // the grey line inboxes show next to the subject
  eyebrow: string;
  title: string;
  bodyHtml: string;
  action?: { label: string; href: string };
  footnote?: string;
}

function button(label: string, href: string): string {
  // A padded <a>, not a styled <button>: Outlook drops button styling but
  // renders a link with padding correctly.
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 4px;">
    <tr><td style="border-radius:8px;background:${ACCENT};">
      <a href="${esc(href)}" style="display:inline-block;padding:12px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(label)}</a>
    </td></tr>
  </table>`;
}

function render(t: Template): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.subject)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(t.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BG};padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${CARD};border:1px solid ${LINE};border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

        <tr><td style="padding:20px 32px;border-bottom:1px solid ${LINE};">
          <span style="font-size:15px;font-weight:700;color:${INK};letter-spacing:-0.01em;">${esc(SITE_NAME)}</span>
          <span style="font-size:13px;color:${MUTED};"> · admin</span>
        </td></tr>

        <tr><td style="padding:32px;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:0.07em;text-transform:uppercase;color:${ACCENT};">${esc(t.eyebrow)}</p>
          <h1 style="margin:0 0 16px;font-size:21px;line-height:1.35;font-weight:700;color:${INK};letter-spacing:-0.02em;">${esc(t.title)}</h1>
          ${t.bodyHtml}
          ${t.action ? button(t.action.label, t.action.href) : ""}
          ${t.footnote ? `<p style="margin:22px 0 0;padding-top:18px;border-top:1px solid ${LINE};font-size:13px;line-height:1.6;color:${MUTED};">${t.footnote}</p>` : ""}
        </td></tr>

        <tr><td style="padding:16px 32px 22px;border-top:1px solid ${LINE};font-size:12px;line-height:1.6;color:${MUTED};">
          Sent automatically by ${esc(SITE_NAME)} because you're listed as an admin.
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** Label/value rows — the facts of the notification, so they don't have to be
 * read out of a paragraph. */
function facts(rows: [string, string][]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 4px;">
    ${rows
      .map(
        ([label, value]) => `<tr>
      <td style="padding:7px 0;font-size:13px;color:${MUTED};width:96px;vertical-align:top;white-space:nowrap;">${esc(label)}</td>
      <td style="padding:7px 0;font-size:14px;color:${INK};vertical-align:top;font-weight:500;">${esc(value)}</td>
    </tr>`
      )
      .join("")}
  </table>`;
}

function build(payload: NotifyPayload): Template & { replyTo?: string } {
  if (payload.type === "contact") {
    const who = payload.name || "A visitor";
    return {
      subject: `${who} sent a message — ${SITE_NAME}`,
      preheader: payload.message.replace(/\s+/g, " ").slice(0, 120),
      eyebrow: "Contact form",
      title: `${who} sent a message`,
      replyTo: payload.email,
      bodyHtml:
        facts([
          ["From", payload.name || "—"],
          ["Email", payload.email || "not given"],
        ]) +
        `<div style="margin:18px 0 0;padding:16px 18px;background:${BG};border-left:3px solid ${ACCENT};border-radius:0 8px 8px 0;">
          <p style="margin:0;font-size:15px;line-height:1.65;color:${INK};white-space:pre-wrap;">${esc(payload.message)}</p>
        </div>`,
      footnote: payload.email
        ? `Replying to this email goes straight to <strong style="color:${INK};">${esc(payload.email)}</strong>.`
        : "They left no email address, so there's no way to reply from here.",
    };
  }

  if (payload.type === "document") {
    const who = payload.name || "Someone";
    return {
      subject: payload.project
        ? `${payload.project} — ${payload.kind} uploaded`
        : `${payload.kind} uploaded — ${SITE_NAME}`,
      preheader: `${who} uploaded the ${payload.kind}. It publishes itself — no action needed.`,
      eyebrow: "Project document",
      title: `${who} uploaded the ${payload.kind}`,
      bodyHtml:
        facts([
          ["Uploaded by", who],
          ["Document", payload.kind],
          ...(payload.project ? ([["Project", payload.project]] as [string, string][]) : []),
        ]) +
        `<p style="margin:18px 0 0;font-size:15px;line-height:1.65;color:${INK};">
          It publishes itself to Zenodo and archive.org — there is nothing to approve.
        </p>`,
      action: { label: "Open the documents queue", href: ADMIN_URL },
      footnote:
        "This is a notice, not a request. Only open the queue if the upload reports a failure.",
    };
  }

  const who = payload.name || "Someone";
  return {
    subject: `${payload.kind} awaiting approval — ${SITE_NAME}`,
    preheader: `${who} submitted a ${payload.kind} and it's waiting for you.`,
    eyebrow: "Needs approval",
    title: `${who} submitted a ${payload.kind}`,
    bodyHtml:
      facts([
        ["Submitted by", who],
        ["Type", payload.kind],
      ]) +
      `<p style="margin:18px 0 0;font-size:15px;line-height:1.65;color:${INK};">
        It stays off the site until you publish it.
      </p>`,
    action: { label: "Review it", href: ADMIN_URL },
  };
}

export async function notifyAdmin(payload: NotifyPayload): Promise<void> {
  const apiKey = env.resendApiKey;
  const adminEmail = env.adminEmails[0];
  if (!apiKey || !adminEmail) return; // not configured — a courtesy notification, never a hard dependency

  const template = build(payload);

  try {
    const body: Record<string, unknown> = {
      from: FROM,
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
    // The old version fire-and-forgot the response, so a rejected key or a
    // malformed payload looked exactly like a delivered email.
    if (!res.ok) {
      console.warn("notifyAdmin: Resend returned", res.status, (await res.text().catch(() => "")).slice(0, 200));
    }
  } catch (e) {
    console.warn("notifyAdmin failed:", e instanceof Error ? e.message : e);
  }
}
