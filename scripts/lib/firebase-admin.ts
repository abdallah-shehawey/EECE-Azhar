// Firebase Admin init for standalone scripts. See scripts/lib/env.ts for why
// this doesn't reuse lib/firebase/admin.ts (that one imports "server-only").
import { cert, getApps, initializeApp } from "firebase-admin/app";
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

// Optional fields (e.g. Department.group, Student.photo) are built as
// `undefined` in plain TS objects throughout these scripts; Firestore
// rejects `undefined` outright rather than treating it as "field absent".
adminDb.settings({
  ignoreUndefinedProperties: true,
  ...(scriptEnv.useFirebaseEmulator && scriptEnv.firestoreEmulatorHost
    ? { host: scriptEnv.firestoreEmulatorHost, ssl: false }
    : {}),
});
