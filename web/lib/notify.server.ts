import "server-only";

// Admin notification emails via Resend — ported from api/notify.js, called
// as a plain function instead of a self-fetch to a second endpoint.
// A failure here must never fail the caller's operation — it only warns.
import { env } from "@/lib/env.server";

function esc(s: string | undefined): string {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

const FROM = "Azhar Engineers <onboarding@resend.dev>";

export type NotifyPayload =
  | { type: "contact"; name?: string; email?: string; message: string }
  | { type: "document"; name?: string; kind: string }
  | { type: "submission"; name?: string; kind: string };

export async function notifyAdmin(payload: NotifyPayload): Promise<void> {
  const apiKey = env.resendApiKey;
  const adminEmail = env.adminEmails[0];
  if (!apiKey || !adminEmail) return; // not configured — a courtesy notification, never a hard dependency

  let subject: string;
  let html: string;
  let replyTo: string | undefined;

  if (payload.type === "contact") {
    subject = `New message from ${payload.name || "a visitor"} — Azhar Engineers`;
    replyTo = payload.email;
    html = `<h2>New contact message</h2><p><strong>Name:</strong> ${esc(payload.name) || "—"}</p><p><strong>Email:</strong> ${esc(payload.email) || "—"}</p><p style="white-space:pre-wrap">${esc(payload.message)}</p>`;
  } else if (payload.type === "document") {
    subject = `${payload.kind} uploaded — Azhar Engineers`;
    html = `<h2>A project document was uploaded</h2><p><strong>${esc(payload.name) || "Someone"}</strong> uploaded the ${esc(payload.kind)}.</p><p>It publishes itself — nothing to approve. Check the admin documents queue only if it reports a failure.</p>`;
  } else {
    subject = `New ${payload.kind} awaiting approval — Azhar Engineers`;
    html = `<h2>New submission needs your approval</h2><p><strong>${esc(payload.name) || "Someone"}</strong> submitted a ${esc(payload.kind)}.</p><p>Open the admin panel to review it.</p>`;
  }

  try {
    const body: Record<string, unknown> = { from: FROM, to: [adminEmail], subject, html };
    if (replyTo) body.reply_to = replyTo;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.warn("notifyAdmin failed:", e instanceof Error ? e.message : e);
  }
}
