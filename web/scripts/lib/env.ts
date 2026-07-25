// Env access for standalone scripts (migrate / seed / publish / budget).
//
// Deliberately does NOT import lib/env.server.ts: that module does
// `import "server-only"`, which throws unconditionally outside Next's
// bundler (there is no build step remapping it to the empty shim when a
// plain `tsx scripts/whatever.ts` runs it — verified by hand while wiring
// this up). Scripts get their own copy of the same shape instead.
import path from "node:path";

try {
  process.loadEnvFile(path.join(__dirname, "..", "..", ".env.local"));
} catch {
  // Missing .env.local is fine in CI, where real env vars are already set.
}

// The Google Cloud client libraries auto-detect FIRESTORE_EMULATOR_HOST /
// FIREBASE_AUTH_EMULATOR_HOST directly from process.env and redirect ALL
// traffic there — independent of and ahead of anything this file or its
// callers decide. .env.local keeps both set (so `npm run emu` /
// `rules:test` work), so when USE_FIREBASE_EMULATOR isn't "1" they must be
// stripped here, or every "real" Firestore/Auth call silently retries
// against a nonexistent emulator until it times out. (Cost ~10 minutes and
// two confused re-runs to track down — see scripts/migrate-rtdb-to-firestore.ts.)
if (process.env.USE_FIREBASE_EMULATOR !== "1") {
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

export const scriptEnv = {
  firebaseAdmin: {
    projectId: required("FIREBASE_PROJECT_ID"),
    clientEmail: required("FIREBASE_CLIENT_EMAIL"),
    privateKey: required("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n"),
  },
  r2: {
    accountId: required("CLOUDFLARE_ACCOUNT_ID"),
    accessKeyId: required("R2_ACCESS_KEY_ID"),
    secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    bucketName: required("R2_BUCKET_NAME"),
  },
  r2PublicBase: process.env.NEXT_PUBLIC_R2_PUBLIC_BASE ?? "",
  // Legacy RTDB REST access — the migration script only.
  rtdbUrl: process.env.FIREBASE_DATABASE_URL,
  rtdbSecret: process.env.FIREBASE_DB_SECRET,
  useFirebaseEmulator: process.env.USE_FIREBASE_EMULATOR === "1",
  firestoreEmulatorHost: process.env.FIRESTORE_EMULATOR_HOST,
};
