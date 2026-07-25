// Zenodo deposition + publish.
//
// Zenodo is the PRIMARY destination: it mints a DOI, which is what makes a
// thesis citable and is the single most valuable thing this whole feature
// produces. Internet Archive is the mirror.
//
// Env: ZENODO_TOKEN  (Zenodo → Applications → Personal access tokens,
//                     scopes: deposit:write, deposit:actions)
//      ZENODO_SANDBOX = "1" to target sandbox.zenodo.org while testing.
//
// ⚠️ Test on the sandbox first. A published Zenodo record CANNOT be deleted —
// only new versions can be added. Publishing a test record to production is
// permanent and will sit in the department's list forever.

const SANDBOX = () => process.env.ZENODO_SANDBOX === '1';
// The public site host, NOT the API host. Record and download links are built
// from this: hardcoding zenodo.org would hand out dead links for every sandbox
// test, which is exactly when someone is checking whether the links work.
const SITE = () => (SANDBOX() ? 'https://sandbox.zenodo.org' : 'https://zenodo.org');
const API = () => `${SITE()}/api`;

const TOKEN = () => {
  const t = process.env.ZENODO_TOKEN;
  if (!t) throw new Error('Missing ZENODO_TOKEN');
  return t;
};

async function zfetch(path, opts = {}) {
  const r = await fetch(`${API()}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${TOKEN()}`,
      ...(opts.headers || {}),
    },
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!r.ok) {
    // Zenodo returns useful field-level errors; surface them rather than a bare
    // status code, because "400" tells the admin nothing actionable.
    const detail = json && json.errors
      ? json.errors.map((e) => `${e.field}: ${e.message}`).join('; ')
      : (json && json.message) || text.slice(0, 200);
    throw new Error(`Zenodo ${r.status}: ${detail}`);
  }
  return json;
}

// Zenodo's license field wants an SPDX-ish id, not the human label we show.
const LICENSE_ID = {
  'CC BY 4.0': 'cc-by-4.0',
  'CC BY-NC 4.0': 'cc-by-nc-4.0',
  'CC BY-SA 4.0': 'cc-by-sa-4.0',
  'All rights reserved': 'other-closed',
};

// Zenodo has a publication_type for each of these, so a proposal is filed as a
// proposal rather than mislabelled as a thesis.
const PUBLICATION_TYPE = { thesis: 'thesis', proposal: 'proposal' };

function buildMetadata(project, doc, kind) {
  const team = Array.isArray(project.team) ? project.team : Object.values(project.team || {});
  const creators = team
    .map((m) => String(m.name || '').trim())
    .filter(Boolean)
    .map((name) => ({ name, affiliation: project.university || 'Al-Azhar University' }));

  // Zenodo rejects a deposition with no creators. A project with an empty team
  // is a data problem, but it shouldn't hard-fail the publish — fall back to
  // the department so the record is still valid.
  if (!creators.length) {
    creators.push({ name: project.department || 'Al-Azhar University', affiliation: 'Al-Azhar University' });
  }

  const tracks = []
    .concat(project.track || project.tracks || [])
    .map((t) => String(t || '').trim())
    .filter(Boolean);

  const license = LICENSE_ID[doc.license] || 'cc-by-4.0';
  const closed = license === 'other-closed';

  return {
    metadata: {
      upload_type: 'publication',
      publication_type: PUBLICATION_TYPE[kind] || 'thesis',
      // The title has to say which document this is, or a project with both ends
      // up as two Zenodo records with identical titles and no way to tell them
      // apart in a search result.
      title: kind === 'proposal'
        ? `${project.name || project._key} — Project proposal`
        : (project.name || project._key),
      // Zenodo renders a subset of HTML here; plain text is safest since the
      // project description is student-authored Markdown.
      description: String(
        (kind === 'proposal' ? 'Project proposal. ' : '') +
        (project.description || 'Final year project, Faculty of Engineering, Al-Azhar University.')
      ).slice(0, 4000),
      creators,
      keywords: ['final year project', 'graduation project', kind === 'proposal' ? 'proposal' : 'thesis', project.department, ...tracks].filter(Boolean),
      // "closed" would make the file unreadable, which defeats the point of
      // archiving. All-rights-reserved still gets an open-access file — the
      // licence governs reuse, not visibility.
      access_right: 'open',
      license: closed ? 'cc-by-nc-nd-4.0' : license,
      communities: process.env.ZENODO_COMMUNITY ? [{ identifier: process.env.ZENODO_COMMUNITY }] : undefined,
      contributors: project.supervisor
        ? [{ name: project.supervisor, type: 'Supervisor', affiliation: project.university || 'Al-Azhar University' }]
        : undefined,
      publication_date: new Date().toISOString().slice(0, 10),
      language: 'eng',
    },
  };
}

// Full flow: create → upload file → set metadata → publish.
// `stream` is a Node readable piped straight from R2; nothing is buffered.
async function publish({ project, doc, kind, stream, size }) {
  // 1. Empty deposition — gives us the bucket URL to PUT the file into.
  const dep = await zfetch('/deposit/depositions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });

  const bucket = dep.links && dep.links.bucket;
  if (!bucket) throw new Error('Zenodo did not return a bucket URL');

  // 2. File. The bucket API takes a raw PUT with no multipart wrapper, which is
  // why we can stream: duplex:'half' is required by Node for a stream body.
  //
  // The content type MUST be application/octet-stream. Zenodo's bucket endpoint
  // accepts nothing else and answers 415 "Invalid 'Content-Type' header" — being
  // honest and sending application/pdf is exactly what breaks it. The file is
  // still stored and served as a PDF; this header describes the transfer, not
  // the document.
  const fileName = doc.fileName.replace(/[^\w.\- ]+/g, '_');
  const put = await fetch(`${bucket}/${encodeURIComponent(fileName)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${TOKEN()}`,
      'Content-Type': 'application/octet-stream',
      ...(size ? { 'Content-Length': String(size) } : {}),
    },
    body: stream,
    duplex: 'half',
  });
  if (!put.ok) {
    const t = await put.text();
    throw new Error(`Zenodo file upload ${put.status}: ${t.slice(0, 200)}`);
  }

  // 3. Metadata.
  await zfetch(`/deposit/depositions/${dep.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildMetadata(project, doc, kind)),
  });

  // 4. Publish — irreversible. Everything above is a draft until this line.
  const published = await zfetch(`/deposit/depositions/${dep.id}/actions/publish`, {
    method: 'POST',
  });

  return {
    doi: published.doi || (published.metadata && published.metadata.doi) || '',
    zenodoRecordId: String(published.id || dep.id),
    zenodoUrl: (published.links && (published.links.record_html || published.links.html)) ||
      `${SITE()}/records/${published.id || dep.id}`,
    downloadUrl: `${SITE()}/records/${published.id || dep.id}/files/${encodeURIComponent(fileName)}?download=1`,
  };
}

module.exports = { publish };
