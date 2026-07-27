/*
 * Publish firestore.rules to production.
 *
 * `firebase deploy --only firestore:rules` cannot do this here: firebase-tools
 * wants an interactive login, and pointing it at the Admin SDK service account
 * instead 403s before it starts (that key has no `serviceusage.services.get`).
 * The Firebase Rules REST API takes the same credential and does the whole job
 * in two calls — upload a ruleset, then point the live release at it.
 *
 * Rules are NOT deployed by a git push or by `vercel deploy`. Every change to
 * firestore.rules needs this script run by hand, or production keeps enforcing
 * the previous version while the repo says otherwise.
 *
 *   npm run rules:publish              # publish
 *   npm run rules:publish -- --dry     # show what would be published
 *   npm run rules:publish -- --check   # what is production enforcing right now?
 *
 * --check exists because nothing else can answer that question: the repo file
 * and the live release drift apart silently, and the only visible symptom is a
 * PERMISSION_DENIED nobody expected.
 *
 * Run `npm run rules:test` first — this replaces the live rules the moment it
 * succeeds, and a broken ruleset locks every reader out of the site.
 */
import fs from "node:fs";
import path from "node:path";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { scriptEnv } from "./lib/env";

const API = "https://firebaserules.googleapis.com/v1";
const RULES_FILE = path.join(__dirname, "..", "firestore.rules");
const dryRun = process.argv.includes("--dry");
const checkOnly = process.argv.includes("--check");

function app(): App {
  return (
    getApps()[0] ??
    initializeApp({
      credential: cert({
        projectId: scriptEnv.firebaseAdmin.projectId,
        clientEmail: scriptEnv.firebaseAdmin.clientEmail,
        privateKey: scriptEnv.firebaseAdmin.privateKey,
      }),
    })
  );
}

async function token(): Promise<string> {
  const t = await app().options.credential!.getAccessToken();
  return t.access_token;
}

async function call<T>(method: string, url: string, accessToken: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

async function main() {
  if (scriptEnv.useFirebaseEmulator) {
    throw new Error("USE_FIREBASE_EMULATOR=1 — refusing to publish rules against the emulator config.");
  }

  const projectId = scriptEnv.firebaseAdmin.projectId;
  const source = fs.readFileSync(RULES_FILE, "utf8");
  console.log(`firestore.rules → ${projectId} (${source.split("\n").length} lines)`);

  if (dryRun) {
    console.log("--dry: nothing was published.");
    return;
  }

  const accessToken = await token();

  if (checkOnly) {
    const release = await call<{ rulesetName: string; updateTime: string }>(
      "GET",
      `${API}/projects/${projectId}/releases/cloud.firestore`,
      accessToken
    );
    const live = await call<{ source: { files: { content: string }[] } }>("GET", `${API}/${release.rulesetName}`, accessToken);
    const liveSource = live.source.files[0]?.content ?? "";
    console.log(`live ruleset: ${release.rulesetName.split("/").pop()} (updated ${release.updateTime})`);
    console.log(liveSource.trim() === source.trim() ? "MATCHES firestore.rules ✓" : "DIFFERS from firestore.rules ✗ — publish");
    return;
  }

  // 1. Upload the ruleset. This also compiles it — a syntax error fails here,
  //    before anything live has moved.
  const ruleset = await call<{ name: string }>("POST", `${API}/projects/${projectId}/rulesets`, accessToken, {
    source: { files: [{ name: "firestore.rules", content: source }] },
  });
  console.log(`ruleset created: ${ruleset.name}`);

  // 2. Point the live release at it. PATCH, not POST: the release already
  //    exists and creating it a second time is a 409.
  const release = await call<{ name: string; rulesetName: string }>(
    "PATCH",
    `${API}/projects/${projectId}/releases/cloud.firestore`,
    accessToken,
    { release: { name: `projects/${projectId}/releases/cloud.firestore`, rulesetName: ruleset.name } }
  );
  console.log(`live: ${release.name} → ${release.rulesetName}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
