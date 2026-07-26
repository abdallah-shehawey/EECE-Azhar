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
// dependency chain (jwks-rsa -> jose) hit a CJS/ESM interop bug on Vercel's
// runtime (ERR_REQUIRE_ESM — jwks-rsa@4.1.0's `require('jose')` resolving
// jose@6's ESM-only webapi build). A static top-level import loads the module
// eagerly, so it crashed every route that merely IMPORTED this file, even ones
// that never call an Auth function; the dynamic import confines the blast
// radius to callers of getAdminAuth().
//
// The interop bug itself is FIXED — package.json overrides jwks-rsa's jose to
// 5.x, which ships a CJS build (see that entry's note). Keep the dynamic import
// anyway: it kept the failure survivable once and it keeps Auth's cold-start
// cost off the routes that don't need it. Anything that breaks this import
// again takes down every signed-in write on the site, so requireUser() reports
// it as its own distinct failure rather than a plain "invalid token".
let cachedAuth: import("firebase-admin/auth").Auth | undefined;
export async function getAdminAuth(): Promise<import("firebase-admin/auth").Auth> {
  if (!cachedAuth) {
    const { getAuth } = await import("firebase-admin/auth");
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}
