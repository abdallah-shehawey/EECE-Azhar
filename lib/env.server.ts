import "server-only"; // importing this from a client component is a BUILD ERROR

// The Google Cloud client libraries auto-detect FIRESTORE_EMULATOR_HOST /
// FIREBASE_AUTH_EMULATOR_HOST directly from process.env and redirect ALL
// traffic there, independent of anything read below. .env.local keeps both
// set for emulator workflows, so when USE_FIREBASE_EMULATOR isn't "1" they
// must be stripped here, or every "real" Firestore/Auth call silently
// retries against a nonexistent emulator until it times out.
if (process.env.USE_FIREBASE_EMULATOR !== "1") {
  delete process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
}

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const env = {
  firebaseAdmin: {
    projectId: required("FIREBASE_PROJECT_ID", process.env.FIREBASE_PROJECT_ID),
    clientEmail: required("FIREBASE_CLIENT_EMAIL", process.env.FIREBASE_CLIENT_EMAIL),
    privateKey: required("FIREBASE_PRIVATE_KEY", process.env.FIREBASE_PRIVATE_KEY).replace(
      /\\n/g,
      "\n"
    ),
  },
  r2: {
    accountId: required("CLOUDFLARE_ACCOUNT_ID", process.env.CLOUDFLARE_ACCOUNT_ID),
    accessKeyId: required("R2_ACCESS_KEY_ID", process.env.R2_ACCESS_KEY_ID),
    secretAccessKey: required("R2_SECRET_ACCESS_KEY", process.env.R2_SECRET_ACCESS_KEY),
    bucketName: required("R2_BUCKET_NAME", process.env.R2_BUCKET_NAME),
  },
  adminEmails: (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  zenodo: {
    token: process.env.ZENODO_TOKEN,
    sandbox: process.env.ZENODO_SANDBOX === "1",
    community: process.env.ZENODO_COMMUNITY,
  },
  ia: {
    accessKey: process.env.IA_ACCESS_KEY,
    secretKey: process.env.IA_SECRET_KEY,
  },
  resendApiKey: process.env.RESEND_API_KEY,
  // Who the admin notifications come FROM. It was a literal in notify.server.ts,
  // which made the one change most likely to be needed — moving off Resend's
  // shared sandbox domain onto a verified one — a code edit and a redeploy
  // instead of an env var. `onboarding@resend.dev` is the fallback because it is
  // what the site has always sent as, but it is a TEST domain: it delivers only
  // to the Resend account owner's own address, and inboxes treat it accordingly.
  // Accepts a bare address or a full "Name <address>" (notify.server.ts::from).
  resendFrom: process.env.RESEND_FROM,
  cronSecret: process.env.CRON_SECRET,
  useFirebaseEmulator: process.env.USE_FIREBASE_EMULATOR === "1",
  firestoreEmulatorHost: process.env.FIRESTORE_EMULATOR_HOST,
  authEmulatorHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
};
