// POST /api/thesis-reject   — ADMIN ONLY
//
// Admin looked at the staged PDF and it isn't acceptable (wrong file, scan of
// the wrong document, missing sections). Deletes the staging object and clears
// the record so the students can upload again.
//
// Refuses once anything has been published: at that point the archives hold a
// copy and clearing the record here would only orphan the link, not undo it.
//
// Request: { projectKey, kind, reason }

const { verifyUser, isAdminByUidOrEmail, preflight } = require('./_lib/auth');
const { getProject, clearDoc, patchDoc, appendAudit, asKind, KIND_LABEL } = require('./_lib/db');
const { del, isStagingKey } = require('./_lib/r2');

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  if (!(await isAdminByUidOrEmail(user.uid, user.email))) return res.status(403).json({ error: 'Admins only' });

  const { projectKey, reason } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  if (!projectKey) return res.status(400).json({ error: 'Missing projectKey' });

  const project = await getProject(projectKey);
  if (!project || !project[kind]) return res.status(404).json({ error: 'Nothing to reject' });

  const t = project[kind];
  if (t.doi || t.archiveUrl) {
    return res.status(409).json({
      error: `This ${KIND_LABEL[kind]} is already published to a public archive and cannot be un-published from here.`,
    });
  }
  if (t.status === 'publishing') {
    return res.status(409).json({ error: 'Publishing in progress — wait for it to finish or fail.' });
  }

  if (t.r2Key && isStagingKey(t.r2Key)) {
    try { await del(t.r2Key); } catch (e) { console.warn('reject cleanup failed:', e.message); }
  }

  // Clear, then re-write only the reason. The students need to see WHY when
  // they open the editor — a silently emptied field would just look like a bug.
  await clearDoc(projectKey, kind);
  await patchDoc(projectKey, kind, {
    status: 'none',
    error: String(reason || 'Rejected by the admin.').slice(0, 300),
  });

  await appendAudit(projectKey, {
    at: Date.now(),
    action: `${kind}_rejected`,
    uid: user.uid,
    email: user.email || '',
    name: user.email || '',
    role: 'admin',
    changes: [{ field: kind, note: String(reason || 'rejected').slice(0, 200) }],
  });

  return res.status(200).json({ success: true });
}

module.exports = handler;
