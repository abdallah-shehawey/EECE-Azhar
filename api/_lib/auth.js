// Shared auth for the thesis endpoints.
//
// Deliberately mirrors api/upload.js: token verification goes through
// identitytoolkit's accounts:lookup rather than firebase-admin, so the two
// upload paths behave identically and there's only one thing to reason about.
//
// Authorization (who may touch WHICH project) is a separate question and needs
// to read the database, so that part does use the Admin SDK — see _lib/db.js.

const { rtdb } = require('./db');

// The site's public web API key (it already ships in portal.js). Its only job
// here is to scope verification to THIS Firebase project, so a token minted by
// some other app is rejected.
const FIREBASE_API_KEY = 'AIzaSyCvR7PmDavZsOgEdDcBQRcmIBvb1tgVP88';

async function verifyUser(req) {
  const header = req.headers.authorization || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!idToken) return null;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!r.ok) return null;
    const data = await r.json();
    const user = data.users && data.users[0];
    return user ? { uid: user.localId, email: user.email || '' } : null;
  } catch {
    return null;
  }
}

// Admin check. Reads the same source of truth the RTDB rules use, so the API
// and the rules can never disagree about who is an admin.
//
// The existing site checks auth.token.email === 'shehawey9@gmail.com' in the
// rules. We check both: the email (matching the existing pattern) and an
// admins/{uid} node (forward-looking, so adding more admins is a data change,
// not a code change).
async function isAdmin(uid) {
  if (!uid) return false;
  try {
    // Check admins/{uid} node first (the preferred path)
    const snap = await rtdb().ref(`admins/${uid}`).once('value');
    if (snap.val() === true) return true;
    // Fallback: check if the user's email is the known admin email.
    // This keeps compatibility with the existing rules that check email.
    // We look up the user's email from profiles or rely on the caller
    // passing it — but since verifyUser returns email, the endpoints
    // that need this can check themselves.
    return false;
  } catch {
    return false;
  }
}

// Convenience: check admin by uid OR email (matches existing rules pattern).
async function isAdminByUidOrEmail(uid, email) {
  if (await isAdmin(uid)) return true;
  // Match the existing database.rules.json pattern
  return email === 'shehawey9@gmail.com';
}

// May this uid write to this project's thesis?
// Admin: any project. Member: only projects whose memberUids contains them.
//
// Note the truthy check rather than === true. portal.js briefly stores the
// team-entry key in memberUids[uid] before it settles to `true`
// (ensureProjectMembership), so a strict comparison would lock a legitimate
// member out during that window.
async function canEditProject(uid, projectKey, email) {
  if (!uid || !projectKey) return false;
  if (await isAdminByUidOrEmail(uid, email)) return true;
  try {
    const snap = await rtdb().ref(`projects/${projectKey}/memberUids/${uid}`).once('value');
    return !!snap.val();
  } catch {
    return false;
  }
}

// One place for the CORS + method preamble every endpoint repeats.
// Returns true if the request was already answered (preflight or wrong method).
function preflight(req, res, methods = ['POST']) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '));
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.status(200).end(); return true; }
  if (!methods.includes(req.method)) {
    res.status(405).json({ error: 'Method not allowed' });
    return true;
  }
  return false;
}

module.exports = { verifyUser, isAdmin, isAdminByUidOrEmail, canEditProject, preflight };
