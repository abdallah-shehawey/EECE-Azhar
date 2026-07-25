// POST /api/thesis-abort
//
// The user cancelled mid-upload, or closed the editor while a PUT was in
// flight. Deletes the staged object so nothing is orphaned.
//
// This only ever touches a key that is (a) shaped like one of ours and (b) NOT
// currently referenced by the project record. Deleting a referenced key would
// destroy a book the database still advertises.
//
// Request: { projectKey, kind, r2Key }

const { verifyUser, canEditProject, preflight } = require('./_lib/auth');
const { getDoc, asKind } = require('./_lib/db');
const { del, isStagingKey } = require('./_lib/r2');

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });

  const { projectKey, r2Key } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  if (!projectKey || !isStagingKey(r2Key)) {
    return res.status(400).json({ error: 'Invalid request' });
  }
  if (!(await canEditProject(user.uid, projectKey, user.email))) {
    return res.status(403).json({ error: 'You are not on this project' });
  }

  // Refuse to delete the object the record currently points at. A cancel should
  // never be able to destroy the previously committed file — if the user wants
  // to replace it, that goes through sign → commit, which swaps them safely.
  const doc = await getDoc(projectKey, kind);
  if (doc && doc.r2Key === r2Key) {
    return res.status(409).json({ error: 'That upload is already committed — use Replace instead.' });
  }

  try {
    await del(r2Key);
  } catch (e) {
    // Already gone is a success from the caller's point of view.
    console.warn('abort delete:', e.message);
  }
  return res.status(200).json({ success: true });
}

module.exports = handler;
