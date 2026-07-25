// Firebase Admin handle — the ONLY thing allowed to write projects/*/thesis.
//
// Why the Admin SDK when api/upload.js avoids it: the spec requires that the
// thesis subtree be non-writable by clients. Enforcing that means the rules say
// ".write": false for that path, and something with privileged credentials has
// to do the writing. There is no way around it — a client-writable status field
// means any signed-in student can mark their own book "published" without an
// admin ever seeing it.
//
// Env vars (Vercel → Settings → Environment Variables):
//   FIREBASE_PROJECT_ID
//   FIREBASE_CLIENT_EMAIL
//   FIREBASE_PRIVATE_KEY      ← paste with real newlines OR \n escapes; both work
//   FIREBASE_DATABASE_URL     ← https://<project>-default-rtdb.firebaseio.com

const admin = require('firebase-admin');

let app = null;

function getApp() {
  if (app) return app;
  if (admin.apps.length) { app = admin.apps[0]; return app; }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // Vercel's UI stores multi-line values with literal \n; a pasted PEM keeps
  // real newlines. Normalise both to the same thing.
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const databaseURL = process.env.FIREBASE_DATABASE_URL || process.env.FIREBASE_DB_URL;

  if (!projectId || !clientEmail || !privateKey || !databaseURL) {
    throw new Error('Missing Firebase Admin credentials in environment variables');
  }

  app = admin.initializeApp({
    credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
    databaseURL,
  });
  return app;
}

const rtdb = () => getApp().database();

// The two document kinds a project can carry. Both run through exactly the same
// pipeline — sign, commit, approve, publish — and differ only in which child of
// the project they live under and how they're described to the archives. The
// proposal is optional; the book is the one the nudge asks for.
const KINDS = ['thesis', 'proposal'];
// What to call each one in a message a student reads. "thesis" is the field
// name, not a word anyone here uses out loud.
const KIND_LABEL = { thesis: 'book', proposal: 'proposal' };
const isKind = (k) => KINDS.includes(k);
// Normalise once, at the edge. Every endpoint funnels the client's `kind`
// through this, so an absent value keeps the pre-proposal behaviour and a
// bogus one can never be turned into a database path.
const asKind = (k) => (isKind(k) ? k : 'thesis');

// Read a project record. Returns null if it doesn't exist, so callers can 404
// instead of writing a document onto a key that was never a project.
async function getProject(key) {
  const snap = await rtdb().ref(`projects/${key}`).once('value');
  return snap.exists() ? { ...snap.val(), _key: key } : null;
}

// Merge into projects/{key}/{kind}. Always an update, never a set — a set would
// silently wipe fields a concurrent step just wrote (e.g. the IA mirror landing
// while Zenodo's DOI is still being saved).
async function patchDoc(key, kind, patch) {
  await rtdb().ref(`projects/${key}/${asKind(kind)}`).update(patch);
}

async function getDoc(key, kind) {
  const snap = await rtdb().ref(`projects/${key}/${asKind(kind)}`).once('value');
  return snap.val() || null;
}

async function clearDoc(key, kind) {
  await rtdb().ref(`projects/${key}/${asKind(kind)}`).remove();
}

// Append to the existing tamper-evident audit trail portal.js already reads.
// A failure here must never fail the operation itself — the work is already
// done and the log is secondary — so it only warns.
async function appendAudit(projectKey, entry) {
  try {
    await rtdb().ref(`projectAudit/${projectKey}`).push(entry);
  } catch (e) {
    console.warn('Audit write failed:', e.message);
  }
}

// Fixed-window rate limit, stored server-side. Returns true if ALLOWED.
//
// Fixed window (not sliding) is a deliberate simplification: the worst case is
// a user getting 2× the quota across a window boundary, which for "stop someone
// farming presigned URLs" is entirely fine and costs one read + one write.
async function rateLimit(bucketKey, max, windowMs) {
  const ref = rtdb().ref(`serverMeta/rateLimit/${bucketKey}`);
  const now = Date.now();
  const result = await ref.transaction((cur) => {
    if (!cur || now - cur.start > windowMs) return { start: now, count: 1 };
    if (cur.count >= max) return; // abort → committed === false
    return { start: cur.start, count: cur.count + 1 };
  });
  return result.committed;
}

module.exports = {
  rtdb, KINDS, KIND_LABEL, isKind, asKind,
  getProject, patchDoc, getDoc, clearDoc, appendAudit, rateLimit,
};
