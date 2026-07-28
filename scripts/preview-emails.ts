/**
 * Render every admin notification to an .html file so the template can be
 * eyeballed (and screenshotted) without sending mail.
 *
 * Uses only notifyAdmin()'s public API: the Resend call is intercepted, so
 * nothing leaves the machine and no quota is spent.
 *
 *   npx tsx scripts/preview-emails.ts [outDir]
 */
// lib/env.server validates the whole server config at import time, and this
// script only ever reaches the template. Placeholders keep that validation
// happy without needing (or touching) real credentials.
process.env.RESEND_API_KEY ||= "preview-not-a-real-key";
process.env.ADMIN_EMAILS ||= "admin@example.com";
for (const [k, v] of Object.entries({
  FIREBASE_PROJECT_ID: "preview",
  FIREBASE_CLIENT_EMAIL: "preview@example.com",
  FIREBASE_PRIVATE_KEY: "preview",
  CLOUDFLARE_ACCOUNT_ID: "preview",
  R2_ACCESS_KEY_ID: "preview",
  R2_SECRET_ACCESS_KEY: "preview",
  R2_BUCKET_NAME: "preview",
})) {
  process.env[k] ||= v;
}

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NotifyPayload } from "../lib/notify.server";

const outDir = process.argv[2] || join(process.cwd(), ".email-preview");

const SAMPLES: { file: string; payload: NotifyPayload }[] = [
  {
    file: "submission.html",
    payload: { type: "submission", name: "Abdelrahman Adwe", kind: "student profile" },
  },
  {
    file: "document.html",
    payload: {
      type: "document",
      name: "Ahmed Taha",
      kind: "graduation book",
      project: "Application On Ad Hoc Using Wireless Sensor Networks",
    },
  },
  {
    file: "contact.html",
    payload: {
      type: "contact",
      name: "Mohamed Saeed",
      email: "mohamed.saeed@example.com",
      message:
        "Assalamu alaikum,\n\nI graduated in 2024 and my card isn't on the yearbook. Could you add me, or tell me how to claim it myself?\n\nThanks a lot.",
    },
  },
];

async function main() {
  const captured: { file: string; html: string; subject: string }[] = [];

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    captured.push({ file: "", html: body.html, subject: body.subject });
    return new Response('{"id":"preview"}', { status: 200 });
  }) as typeof fetch;

  const { notifyAdmin } = await import("../lib/notify.server");

  mkdirSync(outDir, { recursive: true });
  for (const { file, payload } of SAMPLES) {
    captured.length = 0;
    await notifyAdmin(payload);
    if (!captured.length) throw new Error(`no email produced for ${file}`);
    writeFileSync(join(outDir, file), captured[0].html);
    console.log(`${file.padEnd(18)} ${captured[0].subject}`);
  }
  globalThis.fetch = realFetch;
  console.log(`\nwrote ${SAMPLES.length} previews to ${outDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
