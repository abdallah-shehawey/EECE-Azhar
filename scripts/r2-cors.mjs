#!/usr/bin/env node
//
// Read or set the CORS policy on the R2 bucket.
//
//   node --env-file=.env.local scripts/r2-cors.mjs          # show the policy
//   node --env-file=.env.local scripts/r2-cors.mjs --set    # write POLICY below
//   node --env-file=.env.local scripts/r2-cors.mjs --check  # preflight, as a browser
//
// Why this exists: the book/proposal upload is the only thing on the site that
// talks to R2 from the browser (profile images go through /api/upload, server
// side). Without a CORS policy the browser's preflight is refused, the PUT never
// leaves the machine, and the student is told "Network error during upload" —
// which sounds like their wifi and is not.
//
// NOTE ON CREDENTIALS: the R2 token in .env.local is an *object* token — it can
// read and write files but cannot read or change bucket configuration, so --set
// will answer "AccessDenied" with it. Either paste POLICY into the dashboard
// (R2 → the bucket → Settings → CORS Policy), or create an R2 API token with
// "Admin Read & Write" and run this. --check works with any token, and is the
// honest test: it asks R2 exactly what the browser asks.

import {
  S3Client, GetBucketCorsCommand, PutBucketCorsCommand,
} from '@aws-sdk/client-s3';

const POLICY = [
  {
    // The OLD (current, vanilla-JS) site: thesis/proposal book upload is the
    // only thing that talks to R2 from the browser there.
    AllowedOrigins: [
      'https://eece-azhar.vercel.app',
      'https://eece57-azhar.vercel.app',
      // The new (Next.js) site's official production domain — added here
      // by the owner directly in the R2 dashboard on 2026-07-25; mirrored
      // back into this file so it stays the source of truth.
      'https://azhar-engineers.vercel.app',
      'https://eece57-azhar-graduation-website.vercel.app',
      // Branch previews. One '*' per origin is all S3-style CORS allows.
      'https://eece57-azhar-*.vercel.app',
      // The local dev server, so an upload can be tried without deploying.
      'http://localhost:8080',
    ],
    AllowedMethods: ['PUT', 'GET'],
    AllowedHeaders: ['content-type'],
    ExposeHeaders: ['etag'],
    MaxAgeSeconds: 3600,
  },
  {
    // The consolidated site (repo root, since the old vanilla frontend and
    // the Next.js/Firestore/R2 backend merged into one app): EVERY visitor's
    // browser reads manifest.json + shards straight from R2 — this is the
    // primary public read path (Rewrite-architecture-plan.md §5.1), from
    // script.js now too, not just the old Next.js pages. GET-only.
    // Rule 1 above already covers eece-azhar/eece57-azhar/azhar-engineers
    // for GET (it allows PUT+GET), so this rule only needs to add the
    // origins Rule 1 doesn't have.
    AllowedOrigins: [
      'https://azhar-engineers.vercel.app',
      'https://azhar-engineers-lake.vercel.app',
      'http://localhost:3000',
    ],
    AllowedMethods: ['GET'],
    AllowedHeaders: [],
    MaxAgeSeconds: 3600,
  },
];

const { CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
const BUCKET = process.env.R2_BUCKET_NAME || 'eece-azhar-images';
if (!CLOUDFLARE_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
  console.error('Missing R2 credentials. Run with: node --env-file=.env.local scripts/r2-cors.mjs');
  process.exit(1);
}

const HOST = `${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`;
const client = new S3Client({
  region: 'auto',
  endpoint: `https://${HOST}`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

async function show(label) {
  try {
    const out = await client.send(new GetBucketCorsCommand({ Bucket: BUCKET }));
    console.log(label, JSON.stringify(out.CORSRules, null, 2));
  } catch (e) {
    console.log(label, `${e.name}: ${e.message}`);
    if (e.name === 'AccessDenied') console.log('  (object-scoped token — use the dashboard, or an Admin Read & Write token)');
  }
}

// The only check that matters: does R2 answer the browser's preflight with an
// allow header? Unsigned on purpose — a preflight carries no credentials.
async function check(origin = 'https://eece-azhar.vercel.app') {
  const res = await fetch(`https://${BUCKET}.${HOST}/preflight-probe`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  const allow = res.headers.get('access-control-allow-origin');
  console.log(`${origin} → ${res.status} allow-origin: ${allow || '(none)'}`);
  console.log(allow ? '  OK — the browser will be let through.' : '  BLOCKED — uploads fail as "Network error during upload."');
  return !!allow;
}

const mode = process.argv[2];
if (mode === '--check') {
  let ok = true;
  for (const o of POLICY[0].AllowedOrigins.filter((o) => !o.includes('*'))) ok = (await check(o)) && ok;
  process.exit(ok ? 0 : 1);
} else if (mode === '--set') {
  await show('before:');
  await client.send(new PutBucketCorsCommand({
    Bucket: BUCKET, CORSConfiguration: { CORSRules: POLICY },
  }));
  await show('after: ');
  await check();
} else {
  await show('current:');
  console.log('\nPolicy this script would write (paste-able into the dashboard):');
  console.log(JSON.stringify(POLICY, null, 2));
}
