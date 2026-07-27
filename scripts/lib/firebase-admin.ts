// Firebase Admin init for standalone scripts. See scripts/lib/env.ts for why
// this doesn't reuse lib/firebase/admin.ts (that one imports "server-only").
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { scriptEnv } from "./env";

function getAdminApp() {
  const existing = getApps()[0];
  if (existing) return existing;
  return initializeApp({
    credential: cert({
      projectId: scriptEnv.firebaseAdmin.projectId,
      clientEmail: scriptEnv.firebaseAdmin.clientEmail,
      privateKey: scriptEnv.firebaseAdmin.privateKey,
    }),
  });
}

export const adminDb = getFirestore(getAdminApp());

/** Firebase Auth, for the scripts that have to reconcile accounts against
 * student records (scripts/doctor.ts) — an account is the one thing that is
 * NOT in Firestore, so "does this person actually have a login?" cannot be
 * answered from adminDb alone. */
export const adminAuth = getAuth(getAdminApp());

// Optional fields (e.g. Department.group, Student.photo) are built as
// `undefined` in plain TS objects throughout these scripts; Firestore
// rejects `undefined` outright rather than treating it as "field absent".
adminDb.settings({
  ignoreUndefinedProperties: true,
  ...(scriptEnv.useFirebaseEmulator && scriptEnv.firestoreEmulatorHost
    ? { host: scriptEnv.firestoreEmulatorHost, ssl: false }
    : {}),
});
