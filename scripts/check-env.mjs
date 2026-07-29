#!/usr/bin/env node
//
// Does every credential actually WORK? Not "is the variable set" — that only
// proves someone typed something. Each check below performs the smallest real
// call the feature depends on, so a wrong-but-present key fails here instead of
// failing later in front of a student uploading a 60 MB book.
//
//   node --env-file=.env.local scripts/check-env.mjs
//
// Everything it does is read-only or self-cleaning: the R2 check writes a 5-byte
// object and deletes it, and nothing is published to Zenodo or archive.org —
// those two are permanent by design and must never be touched by a health check.

const results = [];
const mask = (v) => {
  if (!v) return '(unset)';
  const flat = v.replace(/\r?\n/g, '\\n'); // a PEM key must print on one line
  return flat.length <= 8 ? `**** (${flat.length} chars)` : `${flat.slice(0, 4)}…${flat.slice(-4)} (${flat.length} chars)`;
};

async function check(name, detail, fn) {
  process.stdout.write(`… ${name}`);
  try {
    const note = await fn();
    results.push([true, name]);
    console.log(`\r\x1b[2K\x1b[32m✓\x1b[0m ${name} — ${note}`);
  } catch (e) {
    results.push([false, name]);
    console.log(`\r\x1b[2K\x1b[31m✗\x1b[0m ${name} — ${e.message}`);
    if (detail) console.log(`    ${detail}`);
  }
}

const env = process.env;

// ── 1. Presence, before anything is called ────────────────────────────────
const REQUIRED = [
  'CLOUDFLARE_ACCOUNT_ID', 'R2_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
  'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY',
  'ZENODO_TOKEN', 'IA_ACCESS_KEY', 'IA_SECRET_KEY', 'RESEND_API_KEY',
];
const missing = REQUIRED.filter((k) => !env[k]);
console.log('Environment:');
for (const k of REQUIRED) console.log(`   ${k.padEnd(24)} ${mask(env[k])}`);
console.log(`   ${'FIREBASE_DATABASE_URL'.padEnd(24)} ${env.FIREBASE_DATABASE_URL || env.FIREBASE_DB_URL || '(unset)'}`);
console.log(`   ${'ZENODO_SANDBOX'.padEnd(24)} ${env.ZENODO_SANDBOX === '1' ? '1 → sandbox.zenodo.org (safe)' : 'unset → zenodo.org (PERMANENT publishing)'}`);
if (missing.length) {
  console.error(`\nMissing: ${missing.join(', ')}`);
  process.exit(1);
}
console.log('\nLive checks:');

// ── 2. R2: the credential the upload actually rides on ────────────────────
const { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
const HOST = `${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`;
const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${HOST}`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});
const probeKey = `staging/thesis/${crypto.randomUUID()}.pdf`;

await check('R2 presigned PUT (the book upload path)', 'The upload will fail at the "uploading" stage.', async () => {
  // Exactly what /api/thesis-sign hands the browser, followed by exactly what
  // the browser does with it.
  const url = await getSignedUrl(s3, new PutObjectCommand({
    Bucket: env.R2_BUCKET_NAME, Key: probeKey, ContentType: 'application/pdf',
  }), { expiresIn: 120, signableHeaders: new Set(['content-type']) });
  const put = await fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: '%PDF-\n',
  });
  if (!put.ok) throw new Error(`PUT ${put.status}: ${(await put.text()).slice(0, 120)}`);
  const head = await s3.send(new HeadObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: probeKey }));
  await s3.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: probeKey }));
  return `wrote ${head.ContentLength}B to ${env.R2_BUCKET_NAME}, read it back, deleted it`;
});

// ── 3. R2 CORS: invisible to the server, fatal in the browser ─────────────
await check('R2 CORS preflight', 'Run: node --env-file=.env.local scripts/r2-cors.mjs', async () => {
  const res = await fetch(`https://${env.R2_BUCKET_NAME}.${HOST}/preflight-probe`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://eece-azhar.vercel.app',
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  const allow = res.headers.get('access-control-allow-origin');
  if (!allow) throw new Error(`${res.status}, no access-control-allow-origin → every browser upload dies as "Network error during upload"`);
  return `allowed for ${allow}`;
});

// ── 4. Firebase Admin: token verification + RTDB writes ──────────────────
await check('Firebase Admin SDK', 'Check FIREBASE_PRIVATE_KEY still has its \\n escapes.', async () => {
  // The modular entry points, the same ones lib/firebase/admin.ts uses.
  // `(await import('firebase-admin')).default` is NOT the legacy `admin`
  // namespace under v13 — it has no `.credential`, so the whole check used to
  // fail with "Cannot read properties of undefined (reading 'cert')" and
  // blamed the private key for it.
  const { initializeApp, cert, deleteApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getDatabase } = await import('firebase-admin/database');
  const app = initializeApp({
    credential: cert({
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    }),
    databaseURL: env.FIREBASE_DATABASE_URL || env.FIREBASE_DB_URL,
  }, 'envcheck');
  // Minting a custom token exercises the private key itself — a read alone
  // could pass on a cached connection.
  await getAuth(app).createCustomToken('env-check-probe');
  // RTDB rather than Firestore on purpose: .env.local carries
  // FIRESTORE_EMULATOR_HOST, which the Firestore SDK honours unconditionally,
  // so a Firestore read here would prove a local emulator works.
  const snap = await getDatabase(app).ref('projects').once('value');
  const n = snap.numChildren();
  await deleteApp(app);
  return `signed a token, read ${n} projects from RTDB`;
});

// ── 5. The legacy REST secret the migration scripts use ──────────────────
await check('FIREBASE_DB_SECRET (scripts/ only)', null, async () => {
  if (!env.FIREBASE_DB_SECRET) throw new Error('unset — migrations in scripts/ will not run');
  const base = (env.FIREBASE_DATABASE_URL || env.FIREBASE_DB_URL || '').replace(/\/$/, '');
  // shallow=true returns keys only — no student e-mails travel over this check.
  // (It also cannot be combined with orderBy; the DB answers 400 if you try.)
  const r = await fetch(`${base}/students.json?auth=${env.FIREBASE_DB_SECRET}&shallow=true`);
  if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 120)}`);
  return `REST read accepted (${Object.keys(await r.json() || {}).length} students)`;
});

// ── 6. Zenodo: read-only. Never publishes. ───────────────────────────────
// Both hosts, always — a Zenodo token belongs to exactly one of them, and the
// interesting question is which. Checking only the host ZENODO_SANDBOX points at
// turns "your token is for the other Zenodo" into a bare 403.
await check('Zenodo token', 'Issue a second token at sandbox.zenodo.org/account/settings/applications/ for safe test runs.', async () => {
  const hosts = { production: 'https://zenodo.org', sandbox: 'https://sandbox.zenodo.org' };
  const accepted = [];
  for (const [label, site] of Object.entries(hosts)) {
    const r = await fetch(`${site}/api/deposit/depositions?size=1`, {
      headers: { Authorization: `Bearer ${env.ZENODO_TOKEN}` },
    });
    if (r.ok) accepted.push(label);
  }
  if (!accepted.length) throw new Error('rejected by both zenodo.org and sandbox.zenodo.org — the token is wrong or revoked');
  const wanted = env.ZENODO_SANDBOX === '1' ? 'sandbox' : 'production';
  if (!accepted.includes(wanted)) {
    throw new Error(`valid on ${accepted.join(' + ')}, but ZENODO_SANDBOX points at ${wanted}, where it is refused`);
  }
  return `valid on ${accepted.join(' + ')}; publishing would go to ${hosts[wanted]}`;
});

// ── 7. archive.org: quota probe, uploads nothing ─────────────────────────
await check('archive.org keys', 'From https://archive.org/account/s3.php', async () => {
  const r = await fetch('https://s3.us.archive.org/?check_limit=1', {
    headers: { Authorization: `LOW ${env.IA_ACCESS_KEY}:${env.IA_SECRET_KEY}` },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status}: ${JSON.stringify(body).slice(0, 120)}`);
  if (body.over_limit) throw new Error('accepted, but the account is over its rate limit right now');
  return `accepted (${body.detail?.accesskey_ration ?? '?'} concurrent uploads allowed)`;
});

// ── 8. Resend: lists domains, sends nothing ──────────────────────────────
await check('Resend API key', null, async () => {
  const r = await fetch('https://api.resend.com/domains', {
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
  });
  const body = await r.json().catch(() => ({}));
  // A sending-only key cannot list domains, and says so by name. That is a
  // correctly-scoped key, not a broken one — the site only ever sends.
  if (r.status === 401 && body.name === 'restricted_api_key') {
    return 'valid, scoped to sending only (cannot read account data — as it should be)';
  }
  if (!r.ok) throw new Error(`${r.status}: ${JSON.stringify(body).slice(0, 120)}`);
  const { data = [] } = body;
  return data.length ? `verified domains: ${data.map((d) => `${d.name} (${d.status})`).join(', ')}` : 'accepted (no custom domain, onboarding sender only)';
});

// ── 9. The deployed site, optionally ─────────────────────────────────────
// This says nothing about whether Vercel's *values* are right — only the real
// browser upload can prove that. What it does prove is that the functions boot:
// a missing or malformed variable takes the module down and answers 500, while
// a healthy function rejects an unsigned caller with a clean 401.
if (process.argv.includes('--prod')) {
  for (const origin of ['https://eece-azhar.vercel.app', 'https://eece57-azhar.vercel.app']) {
    await check(`${origin} /api/thesis-sign boots`, null, async () => {
      const r = await fetch(`${origin}/api/thesis-sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not-a-real-token' },
        body: JSON.stringify({ projectKey: 'probe', kind: 'thesis', fileName: 'probe.pdf', size: 1024 }),
      });
      const body = await r.text();
      if (r.status === 401) return 'rejects an unsigned caller with 401 — the function is alive';
      if (r.status >= 500) throw new Error(`${r.status}: ${body.slice(0, 160)} ← an env var is missing or malformed in Vercel`);
      throw new Error(`unexpected ${r.status}: ${body.slice(0, 160)}`);
    });
  }
}

const failed = results.filter(([ok]) => !ok);
console.log(failed.length ? `\n${failed.length} of ${results.length} checks failed.` : `\nAll ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
