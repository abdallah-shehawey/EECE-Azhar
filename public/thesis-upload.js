/*
 * thesis-upload.js — client side of the project-document uploads.
 *
 * Three documents, one pipeline: the project BOOK (the final report — the
 * thing the whole feature exists for) and the two extras a team picks from
 * when it adds anything beside it, the PROPOSAL and the PRESENTATION. They
 * differ only in which child of the project record they live under and how the
 * archives label them; sign → upload → commit → Zenodo → archive.org is
 * identical for all three, and runs end to end without anyone approving
 * anything.
 *
 * The extras share ONE slot until they are used. A project that has neither is
 * offered a single "Proposal or presentation" row where the kind is chosen at
 * upload time; once one is uploaded it becomes a row of its own under its own
 * name, and the slot stays behind offering whichever kind is still free. Add
 * both and the project simply ends up with three rows. That shape exists so a
 * card never shows two empty prompts for documents most teams will never
 * upload, while still naming exactly what is there once something is.
 *
 * Loaded as a plain script alongside portal.js, matching the rest of the site.
 * Everything hangs off window.Thesis so portal.js and script.js can both reach
 * it without an import graph.
 *
 * The direct-to-R2 upload is the one constraint the whole file is shaped by: a
 * fetch() to a serverless function the way profile photos work dies at 4.5 MB,
 * and books are 10–60 MB.
 */
(function () {
  "use strict";

  const MAX_BYTES = 100 * 1024 * 1024;   // hard cap — server enforces it too
  const WARN_BYTES = 30 * 1024 * 1024;   // soft warning, never blocks
  const MIN_BYTES = 50 * 1024;

  const LICENSES = ["CC BY 4.0", "CC BY-NC 4.0", "CC BY-SA 4.0", "All rights reserved"];

  // Everything that differs between the documents, in one place. Mirrors
  // lib/thesis/constants.ts KIND_META — the server owns the archive metadata,
  // this owns the words.
  //
  // NONE is mandatory. A project card exists long before its book does, and
  // someone opening the editor to fix a typo in the supervisor's name must be
  // able to save and leave without ever touching this. `nudge` is the only
  // asymmetry left: the book gets one dismissible reminder, the extras are
  // offered and never asked for. Nothing here blocks a save.
  const KINDS = {
    thesis: {
      key: "thesis",
      noun: "project book",
      title: "Project book",
      short: "Book",
      hint: "The final report of the project.",
      nudge: true,
    },
    proposal: {
      key: "proposal",
      noun: "proposal",
      title: "Proposal",
      short: "Proposal",
      hint: "The initial proposal of the project.",
      nudge: false,
    },
    presentation: {
      key: "presentation",
      noun: "presentation",
      title: "Presentation",
      short: "Presentation",
      hint: "The slides the project was presented with.",
      nudge: false,
    },
  };
  const KIND_LIST = ["thesis", "proposal", "presentation"];
  // The two that share a slot. The book is not one of them: it is the document
  // the feature is about and always gets its own block.
  const EXTRA_KINDS = ["proposal", "presentation"];
  const EXTRAS_TITLE = "Proposal or presentation";

  /* ── Icons ────────────────────────────────────────────────────────────
   * Stroked 24×24 line icons, the same family as the Supervisor / GitHub
   * marks in the details rectangle they sit next to. An emoji next to those
   * would be the one thing in the row that isn't drawn to the same grid.
   */
  const ICON = {
    thesis: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
    proposal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/><path d="M9 13h6M9 17h4"/></svg>',
    presentation: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h20"/><path d="M4 3v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3"/><path d="m9 21 3-4 3 4"/></svg>',
    // The empty shared slot, before a kind has been chosen — deliberately
    // neither of the two icons, so nothing suggests a choice has been made.
    extras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H9a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7Z"/><polyline points="15 2 15 7 20 7"/><path d="M4 8v12a2 2 0 0 0 2 2h9"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><path d="M12 3v13"/></svg>',
    open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><path d="M12 15V3"/></svg>',
  };

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtSize(bytes) {
    const mb = (Number(bytes) || 0) / 1024 / 1024;
    return mb >= 10 ? Math.round(mb) + " MB" : mb.toFixed(1) + " MB";
  }

  // Treat a missing document object exactly like status "none" — every caller
  // goes through this so no one has to remember to.
  const docOf = (project, kind) => (project && project[kind]) || { status: "none" };
  const statusOf = (project, kind) => docOf(project, kind).status || "none";
  const isLive = (d) => !!d && (d.status === "published" || d.status === "partial");

  // Is there a document here at all? A rejected or removed one leaves an empty
  // record behind (status "", sometimes with the reason in `error`), and that
  // has to read as "nothing uploaded" — otherwise the shared slot would never
  // offer that kind again.
  const hasDoc = (d) => !!d && !!d.status && d.status !== "none";

  // Where "Open" goes: archive.org first, because its details page reads the PDF
  // in the browser — one click and the book is on screen. A DOI or a Zenodo
  // record is a landing page you still have to click through, so they are the
  // fallbacks, in that order, for a document whose mirror hasn't landed yet.
  const openHref = (d) =>
    (d && (d.archiveUrl || d.zenodoUrl || (d.doi ? "https://doi.org/" + d.doi : ""))) || "";

  // Both download sources, in preference order, skipping whichever is missing.
  // Two copies exist precisely so that one of them being down is survivable —
  // hiding the second one behind "whichever we like best" throws that away, and
  // the day Zenodo is slow is exactly the day someone needs the mirror.
  const downloadSources = (d) => {
    if (!d) return [];
    return [
      { label: "From Zenodo", href: d.downloadUrl || "" },
      // Older records were published before archiveDownloadUrl was stored; the
      // details page still gets them to the file in one more click.
      { label: "From archive.org", href: d.archiveDownloadUrl || d.archiveUrl || "" },
    ].filter((s) => s.href);
  };

  // Best single public link for a document — the grid chip, where there is room
  // for exactly one. Same preference as Open.
  const publicHref = openHref;

  // portal.js already builds the Bearer header for /api/upload; reuse it rather
  // than growing a second way to authenticate.
  function authHeaders() {
    if (typeof window.apiAuthHeaders === "function") return window.apiAuthHeaders();
    return Promise.resolve({ "Content-Type": "application/json" });
  }

  function post(path, body) {
    return authHeaders()
      .then((headers) => fetch(path, { method: "POST", headers, body: JSON.stringify(body) }))
      .then((res) =>
        res.json().catch(() => ({})).then((json) => {
          if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
          return json;
        }));
  }

  /* ── The upload itself ────────────────────────────────────────────────
   * XHR, not fetch, purely for upload.onprogress. fetch() gives no upload
   * progress events, and a 60 MB file on Egyptian mobile data behind a bare
   * spinner is indistinguishable from a hang — people cancel and retry, which
   * makes it worse.
   *
   * Returns { kind, doc }. `handle` is mutated with .abort() so a caller can
   * cancel from anywhere.
   */
  function uploadDoc(opts) {
    const projectKey = opts.projectKey;
    const kind = KINDS[opts.kind] ? opts.kind : "thesis";
    const file = opts.file;
    const license = opts.license || "CC BY 4.0";
    const onProgress = opts.onProgress || function () {};
    const onStage = opts.onStage || function () {};
    const handle = opts.handle || {};

    let r2Key = null;
    let xhr = null;
    let cancelled = false;
    let committed = false;

    handle.abort = function () {
      cancelled = true;
      if (xhr) { try { xhr.abort(); } catch (e) { /* already finished */ } }
      // Fire-and-forget: if the object was already created in R2, clean it up.
      // No await — the user has already moved on, and a failed cleanup is
      // caught by the bucket's 7-day lifecycle rule anyway.
      if (r2Key) post("/api/thesis/abort", { projectId: projectKey, kind, r2Key }).catch(() => {});
    };

    // Client-side checks first. These duplicate the server's, on purpose: the
    // server's are the ones that matter for security, these are the ones that
    // give the student an answer in 10ms instead of after a 60 MB upload.
    if (!/\.pdf$/i.test(file.name)) return Promise.reject(new Error("It must be a PDF file."));
    if (file.size > MAX_BYTES) return Promise.reject(new Error("File too large. Maximum is 100 MB."));
    if (file.size < MIN_BYTES) return Promise.reject(new Error("File too small — it looks empty or incomplete."));

    onStage("signing");
    return post("/api/thesis/sign", { projectId: projectKey, kind, fileName: file.name, size: file.size })
      .then((res) => {
        if (cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
        r2Key = res.r2Key;
        onStage("uploading");
        return new Promise((resolve, reject) => {
          xhr = new XMLHttpRequest();
          xhr.open("PUT", res.uploadUrl, true);
          // Must match the ContentType pinned into the signature, or R2 rejects it.
          xhr.setRequestHeader("Content-Type", "application/pdf");
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) onProgress(e.loaded / e.total);
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) resolve();
            else reject(new Error(`Upload failed (${xhr.status}). The link may have expired — try again.`));
          };
          xhr.onerror = () => reject(new Error("Network error during upload."));
          xhr.onabort = () => reject(Object.assign(new Error("cancelled"), { cancelled: true }));
          xhr.send(file);
        });
      })
      .then(() => {
        if (cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
        onStage("committing");
        return post("/api/thesis/commit", { projectId: projectKey, kind, r2Key, fileName: file.name, license });
      })
      .then((res) => {
        committed = true;
        return publishBoth(res && res.doc);
      })
      .then((res) => {
        onStage("done");
        return res;
      })
      .catch((err) => {
        // A failure BEFORE the commit leaves a staged file nothing points at.
        // Clean it up rather than waiting a week for the lifecycle rule. After
        // the commit the record points at that file, and deleting it would
        // destroy the only copy — /api/thesis-abort refuses that anyway, but the
        // request has no business being sent.
        if (r2Key && !committed && !err.cancelled) {
          post("/api/thesis/abort", { projectId: projectKey, kind, r2Key }).catch(() => {});
        }
        throw err;
      });

    /* Publishing runs itself here, instead of waiting for an admin to approve.
     * Sequential, one destination per call: each leg streams the whole file
     * through a 60-second function, and Zenodo has to go first because the
     * archive.org item embeds the DOI it mints.
     *
     * A failure here is NOT an upload failure, and must never be reported as
     * one — the file is committed and safe in staging. What comes back is the
     * document in the state the server actually left it in ("partial" once the
     * DOI exists, "failed" before that), which is exactly the state that draws
     * the matching retry button.
     */
    function publishBoth(doc) {
      const base = doc || {};
      const asDoc = (over) => ({ kind, doc: Object.assign({}, base, over) });

      onStage("publishing");
      return post("/api/thesis/publish", { projectId: projectKey, kind, target: "zenodo" }).then(
        (z) => {
          onStage("mirroring");
          const withDoi = (z && z.doc) || base;
          return post("/api/thesis/publish", { projectId: projectKey, kind, target: "ia" }).then(
            (m) => ({ kind, doc: (m && m.doc) || withDoi }),
            (err) => ({ kind, doc: Object.assign({}, withDoi, { status: "partial", error: err.message || "" }) })
          );
        },
        (err) => asDoc({ status: "failed", error: err.message || "" })
      );
    }
  }

  /* ── Editor section ───────────────────────────────────────────────────
   * Rendered by portal.js inside openProjectEditor, between "GitHub repo" and
   * "Team". The book gets a fixed block; the extras share one host that is
   * redrawn whole whenever a document is added or removed, because adding one
   * changes what the shared slot is still offering. Each block re-renders
   * itself in place — the editor around it holds unsaved form fields and must
   * never be rebuilt from under them.
   */

  // The drop zone, for a known kind. `locked` renders it inert: the shared slot
  // shows one before a kind has been picked, because an empty frame is a
  // clearer "not yet" than a zone that opens a file dialog and then refuses.
  function dropHtml(kind, locked) {
    const meta = KINDS[kind];
    if (locked) {
      return `<div class="th-drop is-locked" tabindex="0" role="button" aria-label="Pick proposal or presentation first">
          <span class="th-drop-icon">${ICON.extras}</span>
          <p class="th-drop-title">Which one are you adding?</p>
          <p class="th-drop-hint">Pick Proposal or Presentation above, then choose the PDF.</p>
          <span class="th-browse">${ICON.upload}<span>Choose a file</span></span>
          <input type="file" class="th-file" accept="application/pdf,.pdf" hidden />
        </div>`;
    }
    return `<div class="th-drop" tabindex="0" role="button" aria-label="Upload the ${esc(meta.noun)} (PDF)">
        <span class="th-drop-icon">${ICON[kind]}</span>
        <p class="th-drop-title">Upload the ${esc(meta.noun)}</p>
        <p class="th-drop-hint">PDF · up to 100 MB</p>
        <span class="th-browse">${ICON.upload}<span>Choose a file</span></span>
        <input type="file" class="th-file" accept="application/pdf,.pdf" hidden />
      </div>`;
  }

  const progressHtml = `<div class="th-progress" hidden>
        <div class="th-bar"><div class="th-bar-fill"></div></div>
        <div class="th-progress-row">
          <span class="th-pct">0%</span>
          <button type="button" class="th-btn th-cancel">Cancel</button>
        </div>
      </div>
      <p class="th-status" hidden></p>`;

  // Replace and Remove are open to whoever can open this editor — the team, not
  // just the admin. A team owns its own documents; making them mail someone to
  // undo a wrong upload is how a wrong file stays up.
  const MANAGE_BTNS =
    `<button type="button" class="th-btn th-replace">Replace</button>
     <button type="button" class="th-btn th-q-danger th-remove">Remove</button>`;

  function sectionInner(doc, kind) {
    const meta = KINDS[kind];
    const status = (doc && doc.status) || "none";

    const fileLine = (chip) =>
      `<div class="th-row">
         <span class="th-icon">${ICON[kind]}</span>
         <span class="th-name">${esc(doc.fileName || meta.title)}</span>
         ${doc.sizeBytes ? `<span class="th-size">${fmtSize(doc.sizeBytes)}</span>` : ""}
         ${chip}
       </div>`;

    if (status === "published" || status === "partial") {
      const chip = status === "published"
        ? '<span class="th-chip th-ok">Published</span>'
        : '<span class="th-chip th-warn">Live — mirror pending</span>';
      // Where it lives, in a sentence — not a row of identifiers. The person in
      // this editor uploaded a PDF and wants to know it landed safely; a raw
      // DOI is an answer to a question they never asked, and it made the
      // heaviest-looking line on the whole form. Same call the public card
      // already makes in detailRows(): the DOI travels as the link's title,
      // where a citation can still be copied from without spending a chip on it.
      const where = [];
      if (doc.zenodoUrl || doc.doi) {
        const href = doc.zenodoUrl || `https://doi.org/${doc.doi}`;
        const cite = doc.doi ? ` title="DOI ${esc(doc.doi)}"` : "";
        where.push(`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${cite}>Zenodo</a>`);
      }
      if (doc.archiveUrl) {
        where.push(`<a href="${esc(doc.archiveUrl)}" target="_blank" rel="noopener noreferrer">archive.org</a>`);
      }
      const savedTo = where.length
        ? `<p class="th-saved-to">Saved to ${where.join(" and ")}.</p>`
        : "";
      // archive.org read this PDF and refused it as damaged. Saying so plainly
      // beats the raw 400 body it used to print — a wall of XML naming a
      // "BadContent" code — and the retry button is dropped with it, because
      // the same file earns the same refusal every time. The way forward is
      // Replace (in MANAGE_BTNS), so that is all that's left on offer.
      const rejected = status === "partial" && doc.mirrorRejected;
      const mirrorNote = rejected
        ? `<p class="th-note">archive.org checked this PDF and wouldn't take a copy — it reads as damaged to their
             reader. Nothing is lost: the ${esc(meta.noun)} is live on Zenodo and its DOI works. For the archive.org
             copy as well, re-export the PDF and use Replace.</p>`
        : "";
      return `<div class="th-box th-done">
          ${fileLine(chip)}
          ${savedTo}
          ${mirrorNote}
          <div class="th-actions">
            ${status === "partial" && !rejected ? '<button type="button" class="th-btn th-retry-ia">↻ Retry the archive.org mirror</button>' : ""}
            ${MANAGE_BTNS}
          </div>
        </div>`;
    }

    // "pending" is no longer a queue to sit in — publishing starts by itself the
    // moment an upload commits. Reaching this state and staying there means the
    // publish never ran (the tab was closed mid-way, most likely), so it offers
    // the button that finishes the job rather than a note about waiting.
    if (status === "pending" || status === "publishing") {
      const chip = `<span class="th-chip th-warn">${status === "publishing" ? "Publishing…" : "Uploaded — not published yet"}</span>`;
      return `<div class="th-box th-wait">
          ${fileLine(chip)}
          ${status === "pending" ? `<div class="th-actions">
            <button type="button" class="th-btn th-retry">Publish now</button>
            ${MANAGE_BTNS}
          </div>` : ""}
        </div>`;
    }

    // The retries below are open to anyone who can open this editor — i.e. the
    // team. Publishing is theirs to finish now, so gating the recovery from a
    // failed publish behind the admin would strand them.
    if (status === "failed") {
      return `<div class="th-box th-fail">
          ${fileLine('<span class="th-chip th-err">Failed</span>')}
          ${doc.error ? `<p class="th-error">${esc(doc.error)}</p>` : ""}
          <div class="th-actions">
            <button type="button" class="th-btn th-retry">↻ Retry publishing</button>
            ${MANAGE_BTNS}
          </div>
        </div>`;
    }

    // status === "none" — the drop zone. A rejected upload leaves its reason
    // behind in `error`; showing it here is the only place the students ever
    // find out why their book came back.
    return `${doc.error ? `<p class="th-error">Previous attempt: ${esc(doc.error)}</p>` : ""}
      ${dropHtml(kind, false)}
      ${progressHtml}`;
  }

  // Replacing an existing document: the same drop zone, plus a way back. The
  // record is NOT cleared here — the swap happens server-side in /commit once a
  // new file has actually landed and passed validation, so backing out has to
  // leave exactly what was there before.
  function replaceInner(doc, kind) {
    return `<p class="th-replace-note">Uploading a new file replaces <strong>${esc(doc.fileName || KINDS[kind].title)}</strong>.</p>
      ${dropHtml(kind, false)}
      ${progressHtml}
      <div class="th-actions"><button type="button" class="th-btn th-keep">Keep the current one</button></div>`;
  }

  function sectionHtml(doc, kind, replacing) {
    const meta = KINDS[kind];
    return `<div class="th-sec" data-kind="${kind}">
        <div class="th-sec-head">
          <span class="th-sec-title">${esc(meta.title)}</span>
          <span class="th-sec-opt">optional</span>
        </div>
        <div class="th-sec-body">${replacing ? replaceInner(doc, kind) : sectionInner(doc, kind)}</div>
      </div>`;
  }

  /* The shared slot. `free` is whichever extras are still unused, in order;
   * with one left there is nothing to choose, so it renders as that kind's own
   * block and the chooser disappears rather than presenting a single option. */
  function addSlotHtml(docs, free, pick) {
    const single = free.length === 1;
    const title = single ? KINDS[free[0]].title : EXTRAS_TITLE;
    const chooser = single
      ? ""
      : `<div class="th-pick" role="radiogroup" aria-label="Which document is this?">
          ${free.map((k) => `<button type="button" class="th-pick-btn${pick === k ? " is-on" : ""}" data-pick="${k}" role="radio" aria-checked="${pick === k ? "true" : "false"}">
              <span class="th-pick-icon">${ICON[k]}</span><span>${esc(KINDS[k].short)}</span>
            </button>`).join("")}
        </div>`;
    return `<div class="th-sec th-sec-add" data-add-slot="1">
        <div class="th-sec-head">
          <span class="th-sec-title">${esc(title)}</span>
          <span class="th-sec-opt">optional</span>
        </div>
        ${chooser}
        <div class="th-sec-body">${addSlotInner(docs, free, single ? free[0] : pick)}</div>
      </div>`;
  }

  function addSlotInner(docs, free, pick) {
    // A rejection reason belongs to one specific kind, and in a shared slot it
    // has to say which — "Previous attempt" alone would look like it was about
    // whatever the reader is uploading now.
    const errors = free
      .filter((k) => (docs[k] || {}).error)
      .map((k) => `<p class="th-error">Previous ${esc(KINDS[k].noun)} attempt: ${esc(docs[k].error)}</p>`)
      .join("");
    return `${errors}${dropHtml(pick || free[0], !pick)}${progressHtml}`;
  }

  // Every extra: the used ones as their own blocks, then the shared slot for
  // whatever is left. Nothing at all once both are uploaded.
  //
  // A kind whose upload is IN FLIGHT counts as used, and renders as an empty
  // placeholder: the block it is uploading in already exists on the page, with
  // the progress bar the running request writes into, and renderExtras moves
  // that live node in here rather than drawing a second one. This is what lets
  // the proposal and the presentation upload at the same time — the moment one
  // of them claims the shared slot, the slot reopens for the other.
  function extrasHtml(docs, pick, replacing, uploading) {
    const isUploading = (k) => !!(uploading && uploading.has(k));
    const isFree = (k) => !hasDoc(docs[k]) && !(replacing && replacing.has(k)) && !isUploading(k);
    const used = EXTRA_KINDS.filter((k) => !isFree(k));
    const free = EXTRA_KINDS.filter(isFree);
    return (
      used.map((k) => (isUploading(k)
        ? `<div class="th-sec-live" data-kind="${k}"></div>`
        : sectionHtml(docs[k], k, replacing && replacing.has(k)))).join("") +
      (free.length ? addSlotHtml(docs, free, free.indexOf(pick) >= 0 ? pick : "") : "")
    );
  }

  // The book block plus the extras host. portal.js drops this straight into the
  // editor.
  function renderSection(project) {
    const docs = {};
    KIND_LIST.forEach((k) => { docs[k] = docOf(project || {}, k); });
    return `<label class="field-label" style="margin-top:0.6rem;">Documents</label>
      <div class="th-sections">
        ${sectionHtml(docs.thesis, "thesis", false)}
        <div class="th-extras">${extrasHtml(docs, "")}</div>
      </div>`;
  }

  /*
   * Wire the rendered sections up. Call once, right after injecting the HTML.
   * `ctx` carries { projectKey, project, isAdmin, focus, onSaved }.
   */
  function bindSection(root, ctx) {
    if (!root || !root.querySelector(".th-sections")) return;
    // Live copy of every document. Each action updates this rather than
    // re-reading the project, so a re-render never resurrects a stale state.
    const docs = {};
    KIND_LIST.forEach((k) => { docs[k] = Object.assign({}, docOf((ctx && ctx.project) || {}, k)); });
    const handles = {};
    // Kinds whose block is showing a drop zone over a document that still
    // exists. Not folded into `docs`, precisely so backing out costs nothing.
    const replacing = new Set();
    // Kinds with an upload running right now. A document only lands in `docs`
    // when its upload settles, so without this the shared slot would still
    // consider the kind free and there would be nowhere to drop the second one.
    const uploading = new Set();
    let pick = "";

    const extrasHost = root.querySelector(".th-extras");
    const secOf = (kind) => root.querySelector('.th-sec[data-kind="' + kind + '"]');

    function renderBook() {
      const sec = secOf("thesis");
      if (!sec) return;
      sec.querySelector(".th-sec-body").innerHTML = replacing.has("thesis")
        ? replaceInner(docs.thesis, "thesis")
        : sectionInner(docs.thesis, "thesis");
      bindZone(sec, () => "thesis", renderBook);
    }

    // Redrawn whole rather than per block: uploading a proposal turns the
    // shared slot into a Presentation-only one, and removing it turns it back.
    function renderExtras() {
      if (!extrasHost) return;
      // A block with an upload running is MOVED through the redraw, never
      // rebuilt: its progress bar, status line and Cancel button are the ones
      // the running request holds references to, and a fresh copy would leave
      // that upload updating nodes nobody can see. Detaching them here is safe
      // — the Map is the reference that keeps them (and their listeners) alive
      // until they are put back.
      const live = new Map();
      extrasHost.querySelectorAll(".th-sec[data-live-kind]").forEach((el) => live.set(el.dataset.liveKind, el));
      extrasHost.innerHTML = extrasHtml(docs, pick, replacing, uploading);
      extrasHost.querySelectorAll(".th-sec-live[data-kind]").forEach((ph) => {
        const el = live.get(ph.dataset.kind);
        if (el) ph.replaceWith(el);
      });
      // Only the freshly drawn ones — a moved block is still bound from the
      // call that created it, and binding it twice would start two uploads per
      // dropped file.
      extrasHost.querySelectorAll(".th-sec[data-kind]:not([data-live-kind])").forEach((sec) => {
        bindZone(sec, () => sec.dataset.kind, renderExtras);
      });
      const slot = extrasHost.querySelector(".th-sec-add");
      if (slot) bindAddSlot(slot);
    }

    /* The shared slot becomes the block of whatever was just dropped into it.
     *
     * The slot is the only place either extra can be dropped, so an upload
     * running inside it used to block the other one until it finished. Here it
     * takes the node over instead — retitled, chooser gone, progress bar still
     * the one the request is writing into — and renderExtras puts a fresh slot
     * underneath for whatever is still free. Two uploads, side by side.
     *
     * `data-live-kind` is also what pins this node's kind: the slot's kind
     * used to be read from `pick`, which the NEW slot below is free to change. */
    function claimSlot(sec, kind) {
      uploading.add(kind);
      sec.dataset.liveKind = kind;
      sec.dataset.kind = kind; // so secOf()/focus can still find it
      delete sec.dataset.addSlot;
      sec.classList.remove("th-sec-add");
      const title = sec.querySelector(".th-sec-title");
      if (title) title.textContent = KINDS[kind].title;
      const chooser = sec.querySelector(".th-pick");
      if (chooser) chooser.remove();
      pick = "";
      renderExtras();
    }

    function bindAddSlot(slot) {
      // The SAME "still free" test extrasHtml drew this slot with — a kind that
      // is uploading is not free, however empty `docs` still looks. Disagreeing
      // with the renderer here left the reopened slot showing one kind with no
      // chooser and nothing preselected, so dropping a file into it did nothing
      // at all.
      const free = EXTRA_KINDS.filter((k) => !hasDoc(docs[k]) && !replacing.has(k) && !uploading.has(k));
      if (free.length === 1) pick = free[0];
      slot.querySelectorAll(".th-pick-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          pick = btn.dataset.pick;
          renderExtras();
          // Keep the eye where the click was: the body underneath just changed
          // from "which one?" to a live drop zone.
          const again = extrasHost.querySelector('.th-pick-btn[data-pick="' + pick + '"]');
          if (again) again.focus();
        });
      });
      // `data-live-kind` first: once an upload has claimed this node it is that
      // kind's block for good, whatever the slot below is currently set to.
      bindZone(slot, () => slot.dataset.liveKind || pick, renderExtras);
    }

    /* One block's worth of wiring — the book, an extra, or the shared slot.
     * `getKind` is a function because the slot's kind is whatever is currently
     * picked, which changes without the element being replaced. */
    function bindZone(sec, getKind, rerender) {
      const isSlot = !!sec.dataset.addSlot;
      const drop = sec.querySelector(".th-drop");
      const input = sec.querySelector(".th-file");
      const browse = sec.querySelector(".th-browse");
      const progress = sec.querySelector(".th-progress");
      const fill = sec.querySelector(".th-bar-fill");
      const pctEl = sec.querySelector(".th-pct");
      const cancelBtn = sec.querySelector(".th-cancel");
      const statusEl = sec.querySelector(".th-status");

      function say(msg, tone) {
        if (!statusEl) return;
        statusEl.hidden = false;
        statusEl.textContent = msg;
        statusEl.className = "th-status" + (tone ? " th-status-" + tone : "");
      }

      // The slot before a kind is picked. Rather than opening a file dialog and
      // then refusing the file, it says what is missing and points at it.
      function needsPick() {
        if (!isSlot || getKind()) return false;
        say("Pick proposal or presentation first.", "warn");
        const chooser = sec.querySelector(".th-pick");
        if (chooser) {
          chooser.classList.remove("is-flash");
          // Reflow, or re-adding the class in the same frame animates nothing.
          void chooser.offsetWidth;
          chooser.classList.add("is-flash");
        }
        return true;
      }

      function start(file) {
        const kind = getKind();
        if (!file || !kind) return;
        // Take the shared slot over before anything is sent, so the other extra
        // has somewhere to be dropped while this one runs.
        if (isSlot && !sec.dataset.liveKind) claimSlot(sec, kind);
        const handle = handles[kind] || (handles[kind] = {});
        if (file.size > WARN_BYTES && file.size <= MAX_BYTES) {
          // English, like every other string the site shows. This was the one
          // Arabic sentence in the whole interface, and it only appeared for
          // files over 30 MB — so it read as a glitch rather than a choice.
          say(`That's a big file (${fmtSize(file.size)}). It will still upload — compressing it just makes it quicker for your classmates to download.`, "warn");
        }
        if (progress) progress.hidden = false;
        if (drop) drop.classList.add("is-busy");

        uploadDoc({
          projectKey: ctx.projectKey,
          kind,
          file,
          handle,
          onStage: (stage) => {
            if (stage === "signing") say("Preparing…");
            if (stage === "committing") say("Checking the file…");
            // The two publishing legs are slow (the whole file is streamed out
            // again, twice) and they happen after the progress bar has already
            // reached 100%. Without a word here it looks frozen at the finish.
            // Neutral wording on purpose: the student's job is to pick a PDF,
            // not to learn where it ends up. The archives are named only in the
            // links that appear once it is actually published.
            if (stage === "publishing") say("Publishing… this can take a minute.");
            if (stage === "mirroring") say("Almost done — saving a backup copy…");
          },
          onProgress: (ratio) => {
            const p = Math.round(ratio * 100);
            if (fill) fill.style.width = p + "%";
            if (pctEl) pctEl.textContent = p + "%";
          },
        }).then((res) => {
          docs[kind] = res.doc || docs[kind];
          replacing.delete(kind);
          uploading.delete(kind);
          delete sec.dataset.liveKind;
          rerender();
          if (ctx.onSaved) ctx.onSaved(kind, docs[kind]);
        }).catch((err) => {
          uploading.delete(kind);
          const claimed = !!sec.dataset.liveKind;
          delete sec.dataset.liveKind;
          if (progress) progress.hidden = true;
          if (drop) drop.classList.remove("is-busy");
          const msg = err && err.cancelled ? "" : (err.message || "Upload failed.");
          // A block that was the shared slot has to go back to being one — it
          // is holding a kind that has no document and nothing running. The
          // reason rides along in `docs` so the redrawn slot can show it
          // ("Previous proposal attempt: …") instead of losing it.
          if (claimed) {
            if (msg) docs[kind] = Object.assign({}, docs[kind], { error: msg });
            rerender();
            return;
          }
          say(msg || "Upload cancelled.", msg ? "err" : undefined);
        });
      }

      if (browse && input) browse.addEventListener("click", (e) => {
        e.stopPropagation();
        if (needsPick()) return;
        input.click();
      });
      if (drop && input) {
        drop.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          if (needsPick()) return;
          input.click();
        });
        drop.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (needsPick()) return;
            input.click();
          }
        });
        // Drag-and-drop over the whole block, not just the picker. dragover must
        // preventDefault or the browser navigates to the dropped file and the
        // editor — with everything unsaved in it — is gone.
        ["dragenter", "dragover"].forEach((ev) =>
          drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
        ["dragleave", "drop"].forEach((ev) =>
          drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
        drop.addEventListener("drop", (e) => {
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (!f) return;
          if (needsPick()) return;
          start(f);
        });
      }
      if (input) input.addEventListener("change", () => start(input.files[0]));
      if (cancelBtn) cancelBtn.addEventListener("click", () => {
        const h = handles[getKind()];
        if (h && h.abort) h.abort();
      });

      // Replace / keep — a pair. Nothing is destroyed by either: the record
      // stays exactly as it is until a new file has landed and been validated.
      const replaceBtn = sec.querySelector(".th-replace");
      if (replaceBtn) replaceBtn.addEventListener("click", () => {
        replacing.add(getKind());
        rerender();
      });
      const keepBtn = sec.querySelector(".th-keep");
      if (keepBtn) keepBtn.addEventListener("click", () => {
        replacing.delete(getKind());
        rerender();
      });

      // Remove — the team's own delete, not just the admin's. What is already
      // on the public archives stays there and the confirm says so; this takes
      // the document off the project and frees the stored file.
      const removeBtn = sec.querySelector(".th-remove");
      if (removeBtn) removeBtn.addEventListener("click", () => {
        const kind = getKind();
        const doc = docs[kind] || {};
        const published = isLive(doc);
        const warn = `Remove the ${KINDS[kind].noun} from this project?` +
          (published
            ? "\n\nThe copies already published to the public archives stay there — they cannot be deleted. This only takes it off the project."
            : "\n\nThe uploaded file will be deleted.");
        if (!window.confirm(warn)) return;
        removeBtn.disabled = true;
        const original = removeBtn.textContent;
        removeBtn.textContent = "Removing…";
        post("/api/thesis/remove", { projectId: ctx.projectKey, kind })
          .then(() => {
            docs[kind] = { status: "none" };
            replacing.delete(kind);
            rerender();
            if (ctx.onSaved) ctx.onSaved(kind, docs[kind]);
          })
          .catch((err) => {
            removeBtn.disabled = false;
            removeBtn.textContent = original;
            say(err.message || "Could not remove it.", "err");
          });
      });

      // Retries. `failed`/`pending` restart at Zenodo (nothing published yet);
      // `partial` retries only the archive.org half, which is why the two are
      // separate buttons rather than one that guesses.
      //
      // Restarting at Zenodo carries on into the mirror by itself, the same way
      // a fresh upload does — stopping at "partial" would ask the user to press
      // a second button for a step they never asked to split.
      const retry = (target, btn) => {
        const kind = getKind();
        btn.disabled = true;
        const original = btn.textContent;
        btn.textContent = "Publishing…";
        post("/api/thesis/publish", { projectId: ctx.projectKey, kind, target })
          .then((res) => {
            if (target !== "zenodo") return res;
            btn.textContent = "Mirroring…";
            return post("/api/thesis/publish", { projectId: ctx.projectKey, kind, target: "ia" })
              // The DOI is live either way; a failed mirror leaves "partial",
              // which renders its own retry button.
              .catch(() => res);
          })
          .then((res) => {
            docs[kind] = res.doc || docs[kind];
            rerender();
            if (ctx.onSaved) ctx.onSaved(kind, docs[kind]);
          })
          .catch((err) => {
            btn.disabled = false;
            btn.textContent = original;
            const box = sec.querySelector(".th-box");
            if (box) {
              let p = box.querySelector(".th-error");
              if (!p) { p = document.createElement("p"); p.className = "th-error"; box.appendChild(p); }
              p.textContent = err.message || "Publishing failed.";
            }
          });
      };
      const retryBtn = sec.querySelector(".th-retry");
      if (retryBtn) retryBtn.addEventListener("click", () => retry("zenodo", retryBtn));
      const retryIaBtn = sec.querySelector(".th-retry-ia");
      if (retryIaBtn) retryIaBtn.addEventListener("click", () => retry("ia", retryIaBtn));

      // A document left at "partial" is finished SERVER-SIDE, by the scheduled
      // job (lib/thesis/finish-mirrors.server.ts), not from here.
      //
      // This used to fire an automatic retry whenever anyone opened the editor
      // of a document sitting at "partial". Two things were wrong with that. A
      // project nobody opened stayed half-archived indefinitely — the mirror
      // was waiting on a visitor. And the retry ran as whoever opened the page,
      // so the edit history credited the mirror to someone who had merely
      // looked at the project: the site owner kept appearing as the publisher
      // of other teams' documents they had never touched.
      //
      // The manual "Retry the archive.org mirror" button above is still here
      // for anyone who wants it finished right now, and that one IS a real
      // action by a real person, so attributing it to them is correct.
    }

    renderBook();
    renderExtras();

    // If the editor closes mid-upload, abort — otherwise the XHR keeps running
    // against a dead UI and leaves a staged object nobody will ever claim.
    ctx.abortAll = function () {
      KIND_LIST.forEach((k) => { if (handles[k] && handles[k].abort) handles[k].abort(); });
    };

    // Opened from "Add the project book" / "Add a proposal or presentation" in
    // the detail card: put that block on screen instead of making them hunt for
    // it. A kind that has no block of its own yet lives in the shared slot, so
    // focusing it means preselecting it there.
    if (ctx.focus) {
      let target = secOf(ctx.focus);
      if (!target && EXTRA_KINDS.indexOf(ctx.focus) >= 0) {
        pick = ctx.focus;
        renderExtras();
      }
      if (!target) target = root.querySelector(".th-sec-add");
      if (target) {
        requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.classList.add("is-flash");
          setTimeout(() => target.classList.remove("is-flash"), 1600);
        });
      }
    }

    /*
     * Replace the document state with the authoritative one.
     *
     * The editor opens from the R2 shard, and that projection carries ONLY
     * documents that reached "published" or "partial"
     * (lib/publish/build.ts::toPublicDocument). So a book whose publish failed,
     * or one still on its way out, arrives here as "no book at all" — and the
     * team that uploaded it is shown an empty drop zone over a file that is
     * already staged, with no Retry and no Remove. The likely next move is to
     * upload the same book a second time. Only the admin queue could see it.
     *
     * firestore.rules allows anyone to read a project, so the caller can fetch
     * the real record and hand it back here. Called once, right after the
     * editor opens.
     *
     * Refuses while anything is in flight. The read is fired the moment the
     * editor opens, so it normally lands on an untouched form — but swapping
     * the state out from under a running upload, or under someone who has
     * already pressed Replace, would be worse than being stale.
     */
    return function applyDocs(fresh) {
      if (!fresh || replacing.size) return false;
      if (KIND_LIST.some((k) => handles[k] && handles[k].abort)) return false;
      let changed = false;
      KIND_LIST.forEach((k) => {
        const next = docOf(fresh, k);
        if (JSON.stringify(next) === JSON.stringify(docs[k])) return;
        docs[k] = Object.assign({}, next);
        changed = true;
      });
      if (changed) {
        renderBook();
        renderExtras();
        // The nudge above the sections came from the same stale snapshot. Once
        // a book turns out to exist, "this project has no book yet" is simply
        // false, and it sits directly over the block now saying otherwise.
        if (hasDoc(docs.thesis)) {
          const nudge = root.querySelector(".th-nudge");
          if (nudge) nudge.remove();
        }
      }
      return changed;
    };
  }

  /* ── Public card / modal fragments ────────────────────────────────── */

  // Grid-card chips. Nothing at all when there's no document: a "no book"
  // marker on a public grid reads as a shaming badge on students who haven't
  // finished.
  function cardBadge(project) {
    return KIND_LIST.map((kind) => {
      const d = docOf(project, kind);
      if (!isLive(d)) return "";
      const href = publicHref(d);
      if (!href) return "";
      const tone = kind === "thesis" ? "" : ` is-${kind}`;
      return `<a class="project-book-chip${tone}" href="${esc(href)}"
         target="_blank" rel="noopener noreferrer" data-book="1"
         title="Open the ${esc(KINDS[kind].noun)}">${ICON[kind]}<span>${esc(KINDS[kind].short)}</span></a>`;
    }).join("");
  }

  // Rows for the detail card's Supervisor / GitHub rectangle. Same shape as
  // those rows so the block reads as one list, not as a bolted-on section.
  //
  // A stranger sees a row only once there is something to open. Members and the
  // admin also see the empty prompts — the Book row, and ONE row for the extras
  // that names both of them ("Proposal or presentation") until one exists. That
  // shared row is the only hint that uploading either is even possible, and
  // keeping it as one row is what stops the card growing two permanent
  // placeholders for documents most teams never add.
  function detailRows(project, viewer) {
    const canEdit = !!(viewer && viewer.canEdit);
    const rows = [];

    const rowFor = (kind) => {
      const d = docOf(project, kind);
      const meta = KINDS[kind];
      const label = `<span class="pd-detail-icon">${ICON[kind]}</span>
        <span class="pd-detail-label">${esc(meta.short)}</span>`;

      // Two actions, not four links. Whoever opens this card wants to read the
      // book or keep a copy of it; DOI, Zenodo and archive.org are answers to a
      // question they never asked, and four chips on one row read as a form.
      //
      // The DOI still travels with the row — as the link's title, where a
      // citation can be copied from without spending a chip on it.
      if (isLive(d)) {
        const links = [];
        const cite = d.doi ? ` title="DOI ${esc(d.doi)}"` : "";
        if (openHref(d)) {
          links.push(`<a href="${esc(openHref(d))}" target="_blank" rel="noopener noreferrer" class="pd-doc-link is-open"${cite}>${ICON.open}<span>Open</span></a>`);
        }

        // One source: a plain chip, because a menu with a single item is a menu
        // that wastes a click.
        //
        // Two: a popover. Not a <details>, and not an absolutely positioned
        // panel — this row lives inside .pd-body, which is overflow-y:auto, so
        // anything positioned in normal flow is clipped by that scroll box the
        // moment the row sits near its bottom edge. A popover renders in the top
        // layer, above every ancestor's overflow, and brings light-dismiss and
        // Escape with it. popovertarget means there is still no listener to
        // bind, which matters: script.js rebuilds this card from a string
        // whenever the project data changes.
        const sources = downloadSources(d);
        if (sources.length === 1) {
          links.push(`<a href="${esc(sources[0].href)}" target="_blank" rel="noopener noreferrer" class="pd-doc-link"${cite}>${ICON.download}<span>Download</span></a>`);
        } else if (sources.length > 1) {
          // Stable per document, and unique on a page that can only ever show
          // one project's card at a time.
          const menuId = `dl-${String(project && project._key || "p").replace(/[^\w-]/g, "")}-${kind}`;
          links.push(`<button type="button" class="pd-doc-link pd-doc-dl" popovertarget="${menuId}" style="anchor-name:--${menuId}"${cite}>${ICON.download}<span>Download</span></button>
            <div id="${menuId}" popover class="pd-doc-menu-list" style="position-anchor:--${menuId}">
              ${sources.map((s) => `<a href="${esc(s.href)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a>`).join("")}
            </div>`);
        }

        return `<div class="pd-detail pd-detail-doc">
            ${label}
            <span class="pd-doc-links">${links.join("")}</span>
          </div>`;
      }

      if (!canEdit) return "";

      // Mid-flight states, for the team only. Without this the button would
      // read "Add the project book" to someone who uploaded one an hour ago.
      const status = d.status || "none";
      if (status === "pending" || status === "publishing") {
        return `<div class="pd-detail pd-detail-doc">
            ${label}
            <span class="pd-detail-val pd-doc-waiting">${status === "publishing" ? "Publishing…" : "Uploaded — open the editor to publish it"}</span>
          </div>`;
      }

      return `<div class="pd-detail pd-detail-doc">
          ${label}
          <button type="button" class="pd-doc-btn" data-add-doc="${kind}">
            ${ICON.plus}<span>Add the ${esc(meta.noun)}</span>
          </button>
        </div>`;
    };

    rows.push(rowFor("thesis"));

    // The extras: a row each for what exists, then at most one prompt. With
    // both still free the prompt names both and the choice is made in the
    // editor; with one left it names that one, because offering "proposal or
    // presentation" for a slot that can only take a presentation is a lie.
    const free = EXTRA_KINDS.filter((k) => !hasDoc(docOf(project, k)));
    EXTRA_KINDS.filter((k) => free.indexOf(k) === -1).forEach((k) => rows.push(rowFor(k)));

    if (canEdit && free.length === 1) {
      rows.push(rowFor(free[0]));
    } else if (canEdit && free.length > 1) {
      rows.push(`<div class="pd-detail pd-detail-doc">
          <span class="pd-detail-icon">${ICON.extras}</span>
          <span class="pd-detail-label">${esc(EXTRAS_TITLE)}</span>
          <button type="button" class="pd-doc-btn" data-add-doc="extras">
            ${ICON.plus}<span>Add a proposal or a presentation</span>
          </button>
        </div>`);
    }

    return rows.join("");
  }

  // The nudge banner — the book only. Nobody needs to be chased for an optional
  // document. Session-scoped dismissal: remind once, never nag.
  function nudgeHtml(project) {
    if (!project || !project._key) return "";          // brand-new project, nothing to nudge about
    if (statusOf(project, "thesis") !== "none") return "";
    try {
      if (sessionStorage.getItem("thNudge_" + project._key) === "1") return "";
    } catch (e) { /* private mode — just show it */ }
    return `<div class="th-nudge">
        <span class="th-nudge-icon">${ICON.thesis}</span>
        <div>This project has no book yet — you can add it whenever you like.</div>
        <button type="button" class="th-nudge-x" aria-label="Dismiss">&times;</button>
      </div>`;
  }

  function bindNudge(root, projectKey) {
    const n = root && root.querySelector(".th-nudge");
    if (!n) return;
    n.querySelector(".th-nudge-x").addEventListener("click", () => {
      try { sessionStorage.setItem("thNudge_" + projectKey, "1"); } catch (e) { /* ignore */ }
      n.remove();
    });
  }

  /* ── Admin queue ──────────────────────────────────────────────────────
   * No longer a gate: teams publish their own documents the moment they upload
   * them. What lands here is what did not make it out — a publish that failed,
   * a mirror still missing, an upload whose tab was closed before publishing
   * started — plus Reject, which is now a cleanup tool rather than a veto.
   */

  // Every project carrying a document that stopped somewhere on the way out.
  function pendingList(projects) {
    const out = [];
    (projects || []).forEach((p) => {
      KIND_LIST.forEach((kind) => {
        const d = p && p[kind];
        if (!d || !d.status) return;
        if (["pending", "publishing", "partial", "failed"].indexOf(d.status) === -1) return;
        out.push({ project: p, kind, doc: d });
      });
    });
    // Oldest upload first: the person who has been waiting longest gets looked
    // at first.
    return out.sort((a, b) => (a.doc.uploadedAt || 0) - (b.doc.uploadedAt || 0));
  }

  function queueCardHtml(item) {
    const { project, kind, doc } = item;
    const meta = KINDS[kind];
    const status = doc.status;
    const chip = {
      pending: '<span class="th-chip th-warn">Not published yet</span>',
      publishing: '<span class="th-chip th-warn">Publishing…</span>',
      partial: '<span class="th-chip th-warn">Mirror pending</span>',
      failed: '<span class="th-chip th-err">Failed</span>',
    }[status] || "";

    // What the admin can do next, per state. `partial` already has a DOI, so
    // its only remaining step is the mirror; `failed` never got one.
    const actions = [];
    if (status === "pending") {
      actions.push('<button type="button" class="th-btn th-q-preview">Preview PDF</button>');
      actions.push('<button type="button" class="th-btn th-q-primary th-q-publish" data-target="zenodo">Publish now</button>');
      actions.push('<button type="button" class="th-btn th-q-danger th-q-reject">Reject</button>');
    } else if (status === "partial") {
      actions.push('<button type="button" class="th-btn th-q-preview">Preview PDF</button>');
      actions.push('<button type="button" class="th-btn th-q-primary th-q-publish" data-target="ia">Mirror on archive.org</button>');
    } else if (status === "failed") {
      actions.push('<button type="button" class="th-btn th-q-preview">Preview PDF</button>');
      actions.push('<button type="button" class="th-btn th-q-primary th-q-publish" data-target="zenodo">Retry publishing</button>');
      actions.push('<button type="button" class="th-btn th-q-danger th-q-reject">Reject</button>');
    }

    return `<div class="th-q-card" data-key="${esc(project._key || "")}" data-kind="${kind}">
        <div class="th-q-head">
          <span class="th-q-icon">${ICON[kind]}</span>
          <div class="th-q-titles">
            <strong class="th-q-proj">${esc(project.name || project._key || "Untitled project")}</strong>
            <span class="th-q-sub">${esc(meta.title)} · ${esc(doc.fileName || "")} · ${fmtSize(doc.sizeBytes)}</span>
          </div>
          ${chip}
        </div>
        <div class="th-q-meta">Uploaded by ${esc(doc.uploadedByName || "—")}${doc.uploadedAt ? " · " + new Date(doc.uploadedAt).toLocaleDateString() : ""}</div>
        ${doc.error ? `<p class="th-error">${esc(doc.error)}</p>` : ""}
        ${doc.doi ? `<div class="th-links"><a href="https://doi.org/${esc(doc.doi)}" target="_blank" rel="noopener noreferrer">DOI ${esc(doc.doi)}</a></div>` : ""}
        <div class="th-actions th-q-actions">${actions.join("")}</div>
        <p class="th-status th-q-status" hidden></p>
      </div>`;
  }

  // Render into `host` and wire the buttons. `onChanged` refetches the site's
  // data so the grid and the detail card pick the change up too.
  function renderAdminQueue(host, projects, onChanged) {
    if (!host) return 0;
    const items = pendingList(projects);
    if (!items.length) {
      host.innerHTML = "";
      host.hidden = true;
      return 0;
    }
    host.hidden = false;
    host.innerHTML = `<div class="th-q-head-row">
        <h3 class="th-q-title">Project documents that need attention <span class="pending-badge">${items.length}</span></h3>
        <p class="th-q-note">Teams publish their own documents now. These are the ones that stopped on the way out — publishing is permanent once it goes through.</p>
      </div>
      <div class="th-q-list">${items.map(queueCardHtml).join("")}</div>`;

    host.querySelectorAll(".th-q-card").forEach((card) => {
      const projectKey = card.dataset.key;
      const kind = card.dataset.kind;
      const statusEl = card.querySelector(".th-q-status");
      const buttons = Array.prototype.slice.call(card.querySelectorAll("button"));

      const say = (msg, tone) => {
        statusEl.hidden = false;
        statusEl.textContent = msg;
        statusEl.className = "th-status th-q-status" + (tone ? " th-status-" + tone : "");
      };
      const busy = (on) => buttons.forEach((b) => { b.disabled = on; });

      const previewBtn = card.querySelector(".th-q-preview");
      if (previewBtn) previewBtn.addEventListener("click", () => {
        busy(true);
        say("Getting a preview link…");
        post("/api/thesis/preview", { projectId: projectKey, kind })
          .then((res) => {
            busy(false);
            statusEl.hidden = true;
            // Opened rather than embedded: the link is signed and short-lived,
            // and a new tab is the one place a PDF always renders.
            window.open(res.url, "_blank", "noopener,noreferrer");
          })
          .catch((err) => { busy(false); say(err.message || "Preview failed.", "err"); });
      });

      const publishBtn = card.querySelector(".th-q-publish");
      if (publishBtn) publishBtn.addEventListener("click", () => {
        const target = publishBtn.dataset.target;
        const noun = KINDS[kind].noun;
        const warn = target === "zenodo"
          ? `Publish this ${noun}?\n\nIt goes to Zenodo and then to archive.org. It gets a permanent DOI — a published Zenodo record CANNOT be deleted, only superseded by a new version.`
          : `Mirror this ${noun} on archive.org?\n\nRemoving an archive.org item is a support request, not a button.`;
        if (!window.confirm(warn)) return;
        busy(true);
        say(target === "zenodo" ? "Publishing to Zenodo… this can take a minute." : "Uploading the mirror…");
        // One click finishes the job. Starting at Zenodo carries straight on into
        // the mirror, the same as a fresh upload does — the split into two calls
        // is a 60-second function limit, not a decision anyone should be asked
        // to make twice.
        post("/api/thesis/publish", { projectId: projectKey, kind, target })
          .then((res) => {
            if (target !== "zenodo") return res;
            say("Published ✓ — uploading the mirror…", "ok");
            // The DOI is already live; a failed mirror leaves "partial", which
            // keeps its own retry button. It must not turn a success into an
            // error message.
            return post("/api/thesis/publish", { projectId: projectKey, kind, target: "ia" }).catch(() => res);
          })
          .then(() => {
            say("Done ✓", "ok");
            if (onChanged) onChanged();
          })
          .catch((err) => { busy(false); say(err.message || "Publishing failed.", "err"); });
      });

      const rejectBtn = card.querySelector(".th-q-reject");
      if (rejectBtn) rejectBtn.addEventListener("click", () => {
        // The reason is written back onto the record and is the only thing the
        // students will see, so it isn't optional.
        const reason = window.prompt("Why is it being rejected? The team sees this message.", "");
        if (reason === null) return;
        if (!reason.trim()) { say("A reason is required — the team only sees this.", "err"); return; }
        busy(true);
        say("Rejecting…");
        post("/api/thesis/reject", { projectId: projectKey, kind, reason: reason.trim() })
          .then(() => {
            say("Rejected — the staged file was deleted.", "ok");
            if (onChanged) onChanged();
          })
          .catch((err) => { busy(false); say(err.message || "Reject failed.", "err"); });
      });
    });

    return items.length;
  }

  window.Thesis = {
    MAX_BYTES, WARN_BYTES, LICENSES, KINDS: KIND_LIST, EXTRA_KINDS,
    uploadDoc,
    renderSection, bindSection,
    cardBadge, detailRows,
    nudgeHtml, bindNudge,
    pendingList, renderAdminQueue,
    fmtSize,
  };
})();
