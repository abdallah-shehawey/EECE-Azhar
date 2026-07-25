// POST /api/thesis-sign
//
// Step 1 of the upload. Hands the browser a short-lived presigned PUT so the
// file can go straight to R2. This function never sees a single byte of the
// PDF — that is the entire point, and it is what keeps a 60 MB book from
// hitting Vercel's 4.5 MB request-body ceiling.
//
// Request:  { projectKey, kind, fileName, size }   kind: "thesis" | "proposal"
// Response: { uploadUrl, r2Key, expiresIn }

const crypto = require('crypto');
const { verifyUser, canEditProject, preflight } = require('./_lib/auth');
const { getProject, rateLimit, asKind, KIND_LABEL } = require('./_lib/db');
const { presignPut, STAGING_PREFIX } = require('./_lib/r2');

const MAX_BYTES = 100 * 1024 * 1024; // 100 MB — see spec §3
const MIN_BYTES = 50 * 1024;         // 50 KB — catches empty/truncated files
const URL_TTL = 600;                 // 10 minutes

async function handler(req, res) {
  if (preflight(req, res, ['POST'])) return;

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });

  const { projectKey, fileName, size } = req.body || {};
  const kind = asKind(req.body && req.body.kind);
  const label = KIND_LABEL[kind];
  if (!projectKey || !fileName || typeof size !== 'number') {
    return res.status(400).json({ error: 'Missing projectKey, fileName or size' });
  }

  // Rate limit BEFORE the authorization read, so a hostile caller can't make us
  // do database work on every attempt. 12 signatures per 10 minutes is far below
  // anything useful for farming URLs, and well clear of the honest worst case:
  // a student on a bad connection whose upload keeps dying gets a *fresh
  // signature per retry*, so the limit is really a retry budget. At 5 it was
  // spending itself on failures and locking the student out of the fix.
  const allowed = await rateLimit(`thesisSign_${user.uid}`, 12, 10 * 60 * 1000);
  if (!allowed) {
    return res.status(429).json({ error: 'Too many upload attempts. Try again in a few minutes.' });
  }

  if (!(await canEditProject(user.uid, projectKey, user.email))) {
    // Same message whether the project is missing or simply isn't theirs —
    // don't let a stranger enumerate which project keys exist.
    return res.status(403).json({ error: 'You are not on this project' });
  }

  const project = await getProject(projectKey);
  if (!project) return res.status(403).json({ error: 'You are not on this project' });

  // Refuse to start a second upload over a document that is mid-publish.
  // Replacing a "pending" one is fine (the student spotted a mistake); replacing
  // one currently being pushed to Zenodo would orphan the in-flight transfer.
  const st = project[kind] && project[kind].status;
  if (st === 'publishing') {
    return res.status(409).json({ error: `This ${label} is being published right now. Wait for it to finish.` });
  }

  if (!/\.pdf$/i.test(fileName)) {
    return res.status(400).json({ error: `The ${label} must be a PDF file.` });
  }
  if (size > MAX_BYTES) {
    return res.status(400).json({ error: 'File too large. Maximum is 100 MB.' });
  }
  if (size < MIN_BYTES) {
    return res.status(400).json({ error: 'File too small — it looks empty or incomplete.' });
  }

  // The user's filename NEVER becomes the object key. It is attacker-controlled
  // text; a UUID is not. The original name is kept only as display metadata,
  // written in /commit and escaped wherever it's rendered.
  //
  // Both kinds share the staging/thesis/ prefix deliberately: it is a buffer,
  // not storage, and the bucket's 7-day lifecycle rule is already scoped to that
  // one prefix. A second prefix would need a second lifecycle rule that someone
  // would eventually forget to add, and abandoned proposals would pile up.
  const r2Key = `${STAGING_PREFIX}${crypto.randomUUID()}.pdf`;

  try {
    const uploadUrl = await presignPut(r2Key, { expiresIn: URL_TTL });
    return res.status(200).json({ success: true, uploadUrl, r2Key, expiresIn: URL_TTL });
  } catch (e) {
    console.error('thesis-sign error:', e.message);
    return res.status(500).json({ error: 'Could not start the upload. Try again.' });
  }
}

module.exports = handler;
