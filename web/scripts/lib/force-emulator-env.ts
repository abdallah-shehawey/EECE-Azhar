/**
 * Side-effect-only module: forces every Firestore/Auth Admin call in this
 * process at the local emulator. Import this FIRST, before ./firebase-admin,
 * in any script that writes fixture data.
 *
 * Must live in its own module and be imported ahead of ./firebase-admin.
 * ESM hoists all `import` declarations in a file above any other top-level
 * statement, so setting these env vars inline in the same file as the
 * ./firebase-admin import (as scripts/seed.ts used to) runs AFTER
 * ./firebase-admin (and ./env, which reads these vars) has already
 * initialized — the assignment has no effect and the script silently
 * targets production. Two import statements, by contrast, execute in the
 * written order, so this file's body runs before ./firebase-admin's.
 *
 * Real incident: `npm run seed` ran against production Firestore this way
 * on 2026-07-25, writing 42 fixture students + 14 fixture "Sample Project"
 * docs into the real database. Cleaned up the same day by
 * scripts/cleanup-seed-contamination-2026-07-25.ts.
 */
process.env.USE_FIREBASE_EMULATOR = "1";
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
