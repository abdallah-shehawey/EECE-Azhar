// POST /api/thesis-publish   — ADMIN ONLY
//
// The approval gate. Nothing reaches a public archive without a human in the
// department pressing a button, because publication is effectively permanent:
// a Zenodo record cannot be deleted, and removing an IA item is a support
// request, not an API call.
//
// Deliberately ONE DESTINATION PER INVOCATION. Two reasons:
//   1. vercel.json caps functions at 60s. Streaming a 100 MB file to Zenodo and
//      then again to IA does not reliably fit in one invocation.
//   2. Each destination gets its own retry. When IA fails and Zenodo didn't,
//      re-running only the IA half is a click, not a re-upload.
//
// Request:  { projectKey, target: "zenodo" | "ia" }
// Response: { success, thesis }

const { verifyUser, isAdminByUidOrEmail, preflight } = require('./_lib/auth');
const { getProject, patchThesis, appendAudit } = require('./_lib/db');
const { getStream, del, isStagingKey } = require('./_lib/r2');
const zenodo = require('./_lib/zenodo');
const archive = require('./_lib/archive');

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });
  if (!(await isAdminByUidOrEmail(user.uid, user.email))) {
    return res.status(403).json({ error: 'Admins only' });
  }

  const { projectKey, target } = req.body || {};
  if (!projectKey || !['zenodo', 'ia'].includes(target)) {
    return res.status(400).json({ error: 'Missing projectKey or target' });
  }

  const project = await getProject(projectKey);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const thesis = project.thesis;
  if (!thesis || !thesis.r2Key || !isStagingKey(thesis.r2Key)) {
    return res.status(400).json({ error: 'No staged book for this project' });
  }
  if (thesis.status === 'publishing') {
    return res.status(409).json({ error: 'Already publishing — wait for it to finish or fail.' });
  }
  if (target === 'zenodo' && thesis.doi) {
    return res.status(409).json({ error: 'Already on Zenodo. Use Replace to publish a new version.' });
  }
  if (target === 'ia' && thesis.archiveUrl) {
    return res.status(409).json({ error: 'Already mirrored on archive.org.' });
  }
  // Zenodo first, always. The IA item embeds the DOI as a cross-reference, so
  // mirroring before the DOI exists produces a record that points nowhere.
  if (target === 'ia' && !thesis.doi) {
    return res.status(409).json({ error: 'Publish to Zenodo first — the mirror links back to the DOI.' });
  }

  // Claim the job. Any second click now gets the 409 above instead of starting
  // a duplicate upload to a public archive.
  await patchThesis(projectKey, {
    status: 'publishing',
    error: '',
    approvedByUid: thesis.approvedByUid || user.uid,
    approvedAt: thesis.approvedAt || Date.now(),
  });

  try {
    const { body, size } = await getStream(thesis.r2Key);

    let result;
    if (target === 'zenodo') {
      result = await zenodo.publish({ project, thesis, stream: body, size });
      await patchThesis(projectKey, {
        doi: result.doi,
        zenodoUrl: result.zenodoUrl,
        zenodoRecordId: result.zenodoRecordId,
        downloadUrl: result.downloadUrl,
        // Zenodo alone is "partial": the book is live and citable, but the
        // mirror is still outstanding.
        status: 'partial',
        error: '',
      });
    } else {
      result = await archive.publish({ project, thesis, stream: body, size });
      await patchThesis(projectKey, {
        archiveIdentifier: result.archiveIdentifier,
        archiveUrl: result.archiveUrl,
        status: 'published',
        error: '',
      });

      // Both destinations hold a copy now, so the buffer has done its job.
      // This is the ONLY place a staged file is deleted on success.
      try { await del(thesis.r2Key); } catch (e) { console.warn('staging cleanup failed:', e.message); }
      await patchThesis(projectKey, { r2Key: '' });
    }

    await appendAudit(projectKey, {
      at: Date.now(),
      action: 'thesis_published',
      uid: user.uid,
      email: user.email || '',
      name: user.email || '',
      role: 'admin',
      changes: [{ field: 'thesis', note: `published to ${target === 'zenodo' ? 'Zenodo' : 'archive.org'}` }],
    });

    const fresh = await getProject(projectKey);
    return res.status(200).json({ success: true, thesis: fresh.thesis });
  } catch (e) {
    console.error(`thesis-publish (${target}) error:`, e.message);

    // Roll the status back to something the admin can act on, and KEEP the
    // staged file. Deleting it here would destroy the only copy and force the
    // student to upload again — the single worst outcome this feature has.
    await patchThesis(projectKey, {
      status: thesis.doi ? 'partial' : 'failed',
      error: String(e.message || 'Publish failed').slice(0, 300),
    });

    return res.status(502).json({ error: e.message || 'Publish failed' });
  }
}

module.exports = handler;
