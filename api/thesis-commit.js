// POST /api/thesis-commit
//
// Step 2. The browser has finished its PUT to R2; this is where the server
// decides whether what actually landed is acceptable, and only then records it.
//
// Everything here re-checks facts the client asserted earlier, because between
// /sign and now the client controlled the bytes. The claimed size in /sign was
// a hint; the object's real size is the truth.
//
// Request:  { projectKey, kind, r2Key, fileName, license }
// Response: { success, kind, doc }

const { verifyUser, canEditProject, isAdminByUidOrEmail, preflight } = require('./_lib/auth');
const { getProject, patchDoc, appendAudit, asKind, KIND_LABEL } = require('./_lib/db');
const { head, readHeadBytes, del, looksLikePdf, isStagingKey } = require('./_lib/r2');

const MAX_BYTES = 100 * 1024 * 1024;
const MIN_BYTES = 50 * 1024;

const LICENSES = new Set([
  'CC BY 4.0', 'CC BY-NC 4.0', 'CC BY-SA 4.0', 'All rights reserved',
]);

// Keep a readable name for display, but strip anything that could cause trouble
// downstream — path separators, control characters, absurd length. This is
// belt-and-braces: the UI escapes it too.
function safeDisplayName(name) {
  return String(name || 'thesis.pdf')
    .replace(/[\\/\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'thesis.pdf';
}

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });

  const { projectKey, r2Key, fileName, license } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  const label = KIND_LABEL[kind];
  if (!projectKey || !r2Key) {
    return res.status(400).json({ error: 'Missing projectKey or r2Key' });
  }

  // A key that isn't ours is refused before any R2 call. Without this, a caller
  // could pass the key of a student's profile photo and have us validate — and
  // on failure, DELETE — an object that has nothing to do with them.
  if (!isStagingKey(r2Key)) {
    return res.status(400).json({ error: 'Invalid upload reference' });
  }

  if (!(await canEditProject(user.uid, projectKey, user.email))) {
    return res.status(403).json({ error: 'You are not on this project' });
  }

  const project = await getProject(projectKey);
  if (!project) return res.status(403).json({ error: 'You are not on this project' });

  // If a previous file is already staged for this kind, remember its key so we
  // can clean it up after this one is accepted. Otherwise a student who
  // re-uploads twice leaves orphans behind that only the lifecycle rule will
  // eventually catch.
  const prevKey = project[kind] && project[kind].r2Key;

  let meta;
  try {
    meta = await head(r2Key);
  } catch {
    // The object isn't there — the PUT failed, or the URL expired mid-upload.
    return res.status(400).json({ error: 'Upload not found. Please try uploading again.' });
  }

  // --- Validation. Any failure deletes the object: an unreferenced file we
  // --- already know is bad has no reason to sit in the bucket.
  const reject = async (message) => {
    try { await del(r2Key); } catch (e) { console.warn('cleanup failed:', e.message); }
    return res.status(400).json({ error: message });
  };

  if (meta.size > MAX_BYTES) return reject('File too large. Maximum is 100 MB.');
  if (meta.size < MIN_BYTES) return reject('File too small — it looks empty or incomplete.');

  let firstBytes;
  try {
    firstBytes = await readHeadBytes(r2Key, 8);
  } catch {
    return reject('Could not read the uploaded file. Please try again.');
  }

  // The real check. A .exe renamed to .pdf dies here, and so does a .docx, and
  // so does an HTML file crafted to be served back as a page.
  if (!looksLikePdf(firstBytes)) {
    return reject('That file is not a real PDF.');
  }

  const doc = {
    status: 'pending',
    fileName: safeDisplayName(fileName),
    sizeBytes: meta.size,
    r2Key,
    doi: '',
    zenodoUrl: '',
    zenodoRecordId: '',
    archiveUrl: '',
    archiveIdentifier: '',
    downloadUrl: '',
    license: LICENSES.has(license) ? license : 'CC BY 4.0',
    uploadedByUid: user.uid,
    uploadedByName: user.email || '',
    uploadedAt: Date.now(),
    approvedByUid: '',
    approvedAt: 0,
    error: '',
  };

  try {
    // Every field of the model is present here, so this update is set-shaped:
    // it replaces the object rather than merging into it. That's what a fresh
    // upload needs — a stale DOI or error from a previous attempt must not
    // survive into the new one.
    await patchDoc(projectKey, kind, doc);

    // Drop the superseded staging object only AFTER the new record is safely
    // written. If this order were reversed and the write failed, we'd have
    // deleted a book the database still points at.
    if (prevKey && prevKey !== r2Key && isStagingKey(prevKey)) {
      try { await del(prevKey); } catch (e) { console.warn('old staging cleanup failed:', e.message); }
    }

    await appendAudit(projectKey, {
      at: Date.now(),
      action: `${kind}_uploaded`,
      uid: user.uid,
      email: user.email || '',
      name: user.email || '',
      role: (await isAdminByUidOrEmail(user.uid, user.email)) ? 'admin' : 'member',
      changes: [{ field: kind, note: `uploaded ${doc.fileName} (${Math.round(meta.size / 1024 / 1024)} MB)` }],
    });

    // Tell the admin there's something to approve. A failure here must not fail
    // the upload — the book is safely staged either way, it just means the
    // admin finds it in the approvals list instead of their inbox.
    try {
      const base = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '';
      if (base) {
        await fetch(`${base}/api/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            // "submission" is the only approval-shaped type api/notify.js
            // knows. Anything else is answered with 400 "Unknown notification
            // type" and the admin silently never hears about the upload.
            type: 'submission',
            name: user.email || '',
            kind: `${label === 'book' ? 'project book' : 'proposal'} for "${project.name || projectKey}"`,
          }),
        });
      }
    } catch (e) {
      console.warn('notify failed:', e.message);
    }

    return res.status(200).json({ success: true, kind, doc });
  } catch (e) {
    console.error('thesis-commit error:', e.message);
    return res.status(500).json({ error: 'Could not save the upload. Try again.' });
  }
}

module.exports = handler;
