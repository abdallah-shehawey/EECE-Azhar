// Internet Archive upload via the IA S3-compatible endpoint.
//
// IA is the MIRROR. Zenodo runs first because it produces the DOI; if IA fails
// the book is still published and citable, and the mirror can be retried.
//
// Env: IA_ACCESS_KEY, IA_SECRET_KEY  (from https://archive.org/account/s3.php)
//
// Note the auth scheme: `authorization: LOW <key>:<secret>`. It is a plain
// shared secret in a header — there is no signed-URL equivalent, which is
// precisely why this call can never be made from a browser.

const IA_S3 = 'https://s3.us.archive.org';

function creds() {
  const key = process.env.IA_ACCESS_KEY;
  const secret = process.env.IA_SECRET_KEY;
  if (!key || !secret) throw new Error('Missing IA_ACCESS_KEY / IA_SECRET_KEY');
  return `LOW ${key}:${secret}`;
}

// IA identifiers: lowercase ASCII, no spaces, 5–100 chars, and permanent. Once
// an identifier exists it cannot be renamed or reused, so the slug must be
// deterministic and collision-checked before we commit to it.
function slugify(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function identifierExists(id) {
  try {
    const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!r.ok) return false;
    const j = await r.json();
    // An unused identifier returns an empty object rather than a 404.
    return !!(j && j.metadata && j.metadata.identifier);
  } catch {
    return false;
  }
}

async function buildIdentifier(project, kind) {
  // The proposal gets its own identifier suffix. IA identifiers are permanent
  // and unique, so without it the proposal would collide with the book's item
  // and land as a second file inside it.
  const suffix = kind === 'proposal' ? '-proposal' : '';
  const base = `azhar-eece-${slugify(project.classYear || '2026')}-${slugify(project.name || project._key)}`
    .slice(0, 80 - suffix.length).replace(/-+$/g, '') + suffix;
  // An Arabic-only project name slugifies to nothing; fall back to the key so
  // we never produce a bare "azhar-eece-2026-".
  const safeBase = /[a-z0-9]$/.test(base) ? base : `azhar-eece-${slugify(project._key) || Date.now()}${suffix}`;

  if (!(await identifierExists(safeBase))) return safeBase;
  for (let i = 2; i <= 20; i++) {
    const candidate = `${safeBase}-${i}`;
    if (!(await identifierExists(candidate))) return candidate;
  }
  throw new Error('Could not find a free archive.org identifier');
}

// x-archive-meta-* headers must be plain ASCII. Non-ASCII values get dropped
// rather than sent — a mangled header is worse than an absent one.
function metaHeader(value) {
  const s = String(value || '').replace(/[\r\n]+/g, ' ').trim();
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(s) && s ? s : null;
}

const LICENSE_URL = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-NC 4.0': 'https://creativecommons.org/licenses/by-nc/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
};

async function publish({ project, doc, kind, stream, size }) {
  const identifier = await buildIdentifier(project, kind);
  const fileName = doc.fileName.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_');

  const team = Array.isArray(project.team) ? project.team : Object.values(project.team || {});
  const creators = team.map((m) => String(m.name || '').trim()).filter(Boolean);

  const headers = {
    authorization: creds(),
    'Content-Type': 'application/pdf',
    'x-archive-auto-make-bucket': '1',
    // Without this, a re-upload to an existing identifier replaces the whole
    // item. Keep-old-version preserves history instead.
    'x-archive-keep-old-version': '1',
    'x-archive-meta-mediatype': 'texts',
    'x-archive-meta-collection': 'opensource',
    ...(size ? { 'Content-Length': String(size) } : {}),
  };

  const put = (name, value) => { const v = metaHeader(value); if (v) headers[name] = v; };
  put('x-archive-meta-title', kind === 'proposal'
    ? `${project.name || project._key} - Project proposal`
    : (project.name || project._key));
  put('x-archive-meta-description', String(project.description || '').slice(0, 900));
  put('x-archive-meta-subject', ['graduation project', kind === 'proposal' ? 'proposal' : 'thesis', project.department, ...[].concat(project.track || project.tracks || [])].filter(Boolean).join(';'));
  put('x-archive-meta-language', 'eng');
  put('x-archive-meta-date', String(project.classYear || new Date().getFullYear()));
  put('x-archive-meta-licenseurl', LICENSE_URL[doc.license] || '');
  put('x-archive-meta-contributor', project.university || 'Al-Azhar University');
  // Cross-link the mirror back to the DOI, so anyone landing here first finds
  // the citable record.
  put('x-archive-meta-external-identifier', doc.doi ? `urn:doi:${doc.doi}` : '');
  // IA takes multiple creators as numbered headers.
  creators.slice(0, 10).forEach((name, i) => {
    put(`x-archive-meta${i === 0 ? '' : String(i + 1).padStart(2, '0')}-creator`, name);
  });

  const r = await fetch(`${IA_S3}/${identifier}/${encodeURIComponent(fileName)}`, {
    method: 'PUT',
    headers,
    body: stream,
    duplex: 'half',
  });

  if (!r.ok) {
    const t = await r.text();
    throw new Error(`archive.org ${r.status}: ${t.slice(0, 200)}`);
  }

  // IA's derive pipeline (page images, OCR, full-text search) runs afterwards
  // and takes minutes. We deliberately do NOT wait for it — the details page
  // fills itself in, and blocking here would blow the function timeout.
  return {
    archiveIdentifier: identifier,
    archiveUrl: `https://archive.org/details/${identifier}`,
    archiveDownloadUrl: `https://archive.org/download/${identifier}/${encodeURIComponent(fileName)}`,
  };
}

module.exports = { publish, slugify };
