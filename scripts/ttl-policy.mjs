#!/usr/bin/env node
//
// Read or enable the Firestore TTL policy on rateLimits/expiresAt.
//
//   node --env-file=.env.local scripts/ttl-policy.mjs         # show current state
//   node --env-file=.env.local scripts/ttl-policy.mjs --set   # enable the policy
//
// Why this exists: lib/rate-limit.server.ts writes an `expiresAt` timestamp on
// every rate-limit document, but a field named expiresAt deletes NOTHING on its
// own — Firestore only acts on it once a TTL policy names that exact field on
// that exact collection group. Without the policy the collection grows one
// document per (IP or uid) that has ever touched the contact form or an upload,
// kept forever to enforce a ten-minute window.
//
// It is a project-level setting, not code, so it survives no deploy and is
// invisible in `git log` — hence a script that can at least SHOW you whether it
// is on. `firebase` CLI has no command for TTL, and `gcloud firestore fields
// ttls update` needs the gcloud SDK installed; this talks to the same REST API
// directly with the service account already in .env.local.
//
// STATUS ON THIS PROJECT (checked 2026-08-03): --set CANNOT work, and neither
// can the console. TTL is a Blaze-plan feature; this project is on Spark, so
// the PATCH answers:
//
//     403: Project eece-azhar-6f18d has billing disabled. Please enable it.
//
// The Cloud console surfaces the same failure as "Missing or insufficient
// permissions" and only shows the real reason behind "View details", which is
// what makes this worth writing down. It is NOT a narrowed service-account
// key: the project owner's own account gets the identical refusal.
//
// The cleanup therefore lives in code — lib/rate-limit-sweep.server.ts, run
// from /api/cron/publish. If the project is ever moved to Blaze, `--set` here
// will start working and the sweep becomes a harmless no-op.
//
// GET still works on any plan, so this script remains useful for confirming
// which of the two mechanisms is in play.

import { JWT } from 'google-auth-library';

const COLLECTION_GROUP = 'rateLimits';
const FIELD = 'expiresAt';

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

if (!projectId || !clientEmail || !privateKey) {
  console.error('Missing FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY.');
  console.error('Run with:  node --env-file=.env.local scripts/ttl-policy.mjs');
  process.exit(1);
}

// The database id is literally "(default)" for a project that never created a
// named one — it is a path segment, not a placeholder.
const FIELD_URL =
  `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)` +
  `/collectionGroups/${COLLECTION_GROUP}/fields/${FIELD}`;

const auth = new JWT({
  email: clientEmail,
  key: privateKey,
  scopes: ['https://www.googleapis.com/auth/datastore'],
});

async function call(method, body) {
  const { token } = await auth.getAccessToken();
  const url = method === 'PATCH' ? `${FIELD_URL}?updateMask=ttlConfig` : FIELD_URL;
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, json };
}

function describe(field) {
  const ttl = field?.ttlConfig;
  if (!ttl) return 'NOT set — documents are never deleted.';
  // ttlConfig.state: CREATING | ACTIVE | NEEDS_REPAIR
  return `set, state = ${ttl.state ?? 'ACTIVE'}`;
}

const apply = process.argv.includes('--set');

const before = await call('GET');
if (!before.ok) {
  // A field with no per-field config has never been written and returns 404 on
  // some projects; that is "no policy", not an error worth exiting on.
  if (before.status === 404) {
    console.log(`${COLLECTION_GROUP}.${FIELD}: NOT set — documents are never deleted.`);
  } else {
    console.error(`GET failed (${before.status}):`, JSON.stringify(before.json, null, 2));
    process.exit(1);
  }
} else {
  console.log(`${COLLECTION_GROUP}.${FIELD}: ${describe(before.json)}`);
}

if (!apply) {
  console.log('\nRead-only. Re-run with --set to enable the policy.');
  process.exit(0);
}

console.log(`\nEnabling TTL on ${COLLECTION_GROUP}.${FIELD} …`);
const res = await call('PATCH', { ttlConfig: {} });
if (!res.ok) {
  console.error(`PATCH failed (${res.status}):`, JSON.stringify(res.json, null, 2));
  if (res.status === 403) {
    console.error(
      '\nThis service account cannot change index/TTL configuration. Do it once in the\n' +
        'console instead: Firestore -> TTL -> Create policy -> collection group\n' +
        `"${COLLECTION_GROUP}", field "${FIELD}".`
    );
  }
  process.exit(1);
}

// The PATCH returns a long-running operation; the policy is not live until its
// state reaches ACTIVE, which takes a few minutes on a collection of any size.
console.log('Accepted. Firestore is applying it in the background.');
console.log('Re-run this script without --set in a few minutes; it should say state = ACTIVE.');
