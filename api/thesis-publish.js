// POST /api/thesis-publish   — the team that owns the project, or the admin
//
// There is no approval gate. A team publishes its own book and proposal, and the
// browser calls this itself the moment an upload is committed; the admin queue
// is now where documents that STOPPED on the way out get retried, not where they
// wait for permission. Owner's decision — the students own their work.
//
// What that costs, so nobody rediscovers it the hard way: publication is
// effectively permanent. A Zenodo record cannot be deleted (only superseded by a
// new version) and removing an archive.org item is a support request, not an API
// call. Whatever a team uploads is what the department publishes under its name.
// The defences that remain are the ones in /commit — real PDF, size bounds, and
// only members of that project — plus Reject, which is now a cleanup tool rather
// than a gate.
//
// Deliberately ONE DESTINATION PER INVOCATION. Two reasons:
//   1. vercel.json caps functions at 60s. Streaming a 100 MB file to Zenodo and
//      then again to IA does not reliably fit in one invocation.
//   2. Each destination gets its own retry. When IA fails and Zenodo didn't,
//      re-running only the IA half is a click, not a re-upload.
//
// Request:  { projectKey, kind, target: "zenodo" | "ia" }
// Response: { success, kind, doc }

const { verifyUser, isAdminByUidOrEmail, canEditProject, preflight } = require('./_lib/auth');
const { getProject, patchDoc, appendAudit, asKind, KIND_LABEL } = require('./_lib/db');
const { getStream, del, isStagingKey } = require('./_lib/r2');
const zenodo = require('./_lib/zenodo');
const archive = require('./_lib/archive');

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });

  const { projectKey, target } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  const label = KIND_LABEL[kind];
  if (!projectKey || !['zenodo', 'ia'].includes(target)) {
    return res.status(400).json({ error: 'Missing projectKey or target' });
  }

  // Same authorization as uploading: this is the second half of one action.
  // Anyone who could put the file there can finish sending it out.
  const admin = await isAdminByUidOrEmail(user.uid, user.email);
  if (!admin && !(await canEditProject(user.uid, projectKey, user.email))) {
    return res.status(403).json({ error: 'You are not on this project' });
  }

  const project = await getProject(projectKey);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const doc = project[kind];
  if (!doc || !doc.r2Key || !isStagingKey(doc.r2Key)) {
    return res.status(400).json({ error: `No staged ${label} for this project` });
  }
  if (doc.status === 'publishing') {
    return res.status(409).json({ error: 'Already publishing — wait for it to finish or fail.' });
  }
  if (target === 'zenodo' && doc.doi) {
    return res.status(409).json({ error: 'Already on Zenodo. Use Replace to publish a new version.' });
  }
  if (target === 'ia' && doc.archiveUrl) {
    return res.status(409).json({ error: 'Already mirrored on archive.org.' });
  }
  // Zenodo first, always. The IA item embeds the DOI as a cross-reference, so
  // mirroring before the DOI exists produces a record that points nowhere.
  if (target === 'ia' && !doc.doi) {
    return res.status(409).json({ error: 'Publish to Zenodo first — the mirror links back to the DOI.' });
  }

  // Claim the job. Any second click now gets the 409 above instead of starting
  // a duplicate upload to a public archive.
  await patchDoc(projectKey, kind, {
    status: 'publishing',
    error: '',
    approvedByUid: doc.approvedByUid || user.uid,
    approvedAt: doc.approvedAt || Date.now(),
  });

  try {
    const { body, size } = await getStream(doc.r2Key);

    let result;
    if (target === 'zenodo') {
      result = await zenodo.publish({ project, doc, kind, stream: body, size });
      await patchDoc(projectKey, kind, {
        doi: result.doi,
        zenodoUrl: result.zenodoUrl,
        zenodoRecordId: result.zenodoRecordId,
        downloadUrl: result.downloadUrl,
        // Zenodo alone is "partial": the document is live and citable, but the
        // mirror is still outstanding.
        status: 'partial',
        error: '',
      });
    } else {
      result = await archive.publish({ project, doc, kind, stream: body, size });
      await patchDoc(projectKey, kind, {
        archiveIdentifier: result.archiveIdentifier,
        archiveUrl: result.archiveUrl,
        // Kept, not recomputed later: the stored file name is sanitised at
        // upload time and the client has no way to reproduce that rule.
        archiveDownloadUrl: result.archiveDownloadUrl || '',
        status: 'published',
        error: '',
      });

      // Both destinations hold a copy now, so the buffer has done its job.
      // This is the ONLY place a staged file is deleted on success.
      try { await del(doc.r2Key); } catch (e) { console.warn('staging cleanup failed:', e.message); }
      await patchDoc(projectKey, kind, { r2Key: '' });
    }

    await appendAudit(projectKey, {
      at: Date.now(),
      action: `${kind}_published`,
      uid: user.uid,
      email: user.email || '',
      name: user.email || '',
      role: admin ? 'admin' : 'member',
      changes: [{ field: kind, note: `published to ${target === 'zenodo' ? 'Zenodo' : 'archive.org'}` }],
    });

    const fresh = await getProject(projectKey);
    return res.status(200).json({ success: true, kind, doc: fresh[kind] });
  } catch (e) {
    console.error(`thesis-publish (${target}) error:`, e.message);

    // Roll the status back to something the admin can act on, and KEEP the
    // staged file. Deleting it here would destroy the only copy and force the
    // student to upload again — the single worst outcome this feature has.
    await patchDoc(projectKey, kind, {
      status: doc.doi ? 'partial' : 'failed',
      error: String(e.message || 'Publish failed').slice(0, 300),
    });

    return res.status(502).json({ error: e.message || 'Publish failed' });
  }
}

module.exports = handler;
