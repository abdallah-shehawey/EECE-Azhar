import "server-only";

import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { env } from "@/lib/env.server";

function getAdminApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  return initializeApp({
    credential: cert({
      projectId: env.firebaseAdmin.projectId,
      clientEmail: env.firebaseAdmin.clientEmail,
      privateKey: env.firebaseAdmin.privateKey,
    }),
  });
}

// Next bundles this module separately per route/function; each bundle's
// top-level code re-runs in the same process. getApps() is backed by
// firebase-admin's real (externalized, process-wide) app registry, so a
// SECOND bundle's copy of this module finds the app the first one already
// registered — that's `getAdminApp()`'s existing guard. But `Firestore#settings()`
// may only be called ONCE ever on a given Firestore instance, and since
// getFirestore(app) for the same app returns that same shared instance
// across bundles too, a naive unconditional settings() call here throws
// "Firestore has already been initialized" the moment two routes needing
// this module land in the same worker (confirmed by hand: `next build`
// failed on exactly this once real, parseable credentials made it past the
// env-var checks for the first time). Only the bundle that actually created
// the app should configure it.
const appExistedAlready = getApps().length > 0;
const app = getAdminApp();

export const adminDb: Firestore = getFirestore(app);

if (!appExistedAlready) {
  // Optional schema fields are built as `undefined` in plain TS objects;
  // Firestore otherwise rejects `undefined` rather than treating it as absent.
  adminDb.settings({
    ignoreUndefinedProperties: true,
    ...(env.useFirebaseEmulator && env.firestoreEmulatorHost
      ? { host: env.firestoreEmulatorHost, ssl: false }
      : {}),
  });
}

// `firebase-admin/auth` is deliberately NOT a static import here. Its
// dependency chain (jwks-rsa -> jose) hits a real CJS/ESM interop bug on
// Vercel's runtime (ERR_REQUIRE_ESM — jwks-rsa@4.1.0's `require('jose')`
// resolves jose@6's ESM-only webapi build) — confirmed by hand: it crashed
// every route that merely IMPORTED this file, including ones that never
// call any Auth function, because a static top-level import loads the
// module eagerly regardless of use. A dynamic import at least confines the
// crash to routes that actually call getAdminAuth() — which as of phase 3
// is nothing yet. TODO(phase 5): fix jose/jwks-rsa for real (an npm
// `overrides` pin to a pre-ESM-only jose major is the likely fix) before
// wiring up real ID-token verification.
let cachedAuth: import("firebase-admin/auth").Auth | undefined;
export async function getAdminAuth(): Promise<import("firebase-admin/auth").Auth> {
  if (!cachedAuth) {
    const { getAuth } = await import("firebase-admin/auth");
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}
