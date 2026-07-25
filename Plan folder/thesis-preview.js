// POST /api/thesis-preview   — ADMIN ONLY
//
// A 15-minute signed GET so the admin can actually read the PDF before
// approving it. Approving a book you haven't opened defeats the entire point of
// having an approval gate.
//
// Short TTL on purpose: this is the only route by which an unapproved,
// unpublished document can be read, and the link shouldn't outlive the review.
//
// Request: { projectKey, kind }

const { verifyUser, isAdminByUidOrEmail, preflight } = require('./_lib/auth');
const { getDoc, asKind } = require('./_lib/db');
const { presignGet, isStagingKey } = require('./_lib/r2');

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  if (!(await isAdminByUidOrEmail(user.uid, user.email))) return res.status(403).json({ error: 'Admins only' });

  const { projectKey } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  if (!projectKey) return res.status(400).json({ error: 'Missing projectKey' });

  const t = await getDoc(projectKey, kind);
  if (!t || !t.r2Key || !isStagingKey(t.r2Key)) {
    return res.status(404).json({ error: 'No staged file to preview' });
  }

  const url = await presignGet(t.r2Key, { expiresIn: 900 });
  return res.status(200).json({ success: true, url, expiresIn: 900 });
}

module.exports = handler;
