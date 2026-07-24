/*
 * thesis-upload.js — client side of the book upload.
 *
 * Loaded as a plain script (no module) alongside portal.js, matching the rest
 * of the site. Everything it exposes hangs off window.Thesis so portal.js and
 * script.js can both reach it without an import graph.
 *
 * The whole file exists because of one constraint: the PDF must go straight
 * from the browser to R2 with a presigned PUT. A fetch() to /api/upload the way
 * profile photos work would die at 4.5 MB.
 */
(function () {
  "use strict";

  var MAX_BYTES = 100 * 1024 * 1024;   // hard cap — server enforces it too
  var WARN_BYTES = 30 * 1024 * 1024;   // soft warning, never blocks
  var MIN_BYTES = 50 * 1024;

  var LICENSES = ["CC BY 4.0", "CC BY-NC 4.0", "CC BY-SA 4.0", "All rights reserved"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmtSize(bytes) {
    var mb = (Number(bytes) || 0) / 1024 / 1024;
    return mb >= 10 ? Math.round(mb) + " MB" : mb.toFixed(1) + " MB";
  }

  // portal.js already builds the Bearer header for /api/upload; reuse it rather
  // than growing a second way to authenticate.
  function authHeaders() {
    if (typeof window.apiAuthHeaders === "function") return window.apiAuthHeaders();
    return Promise.resolve({ "Content-Type": "application/json" });
  }

  function post(path, body) {
    return authHeaders().then(function (headers) {
      return fetch(path, { method: "POST", headers: headers, body: JSON.stringify(body) });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok || json.error) throw new Error(json.error || ("Request failed (" + res.status + ")"));
        return json;
      });
    });
  }

  /* ── The upload itself ────────────────────────────────────────────────
   * XHR, not fetch, purely for upload.onprogress. fetch() gives no upload
   * progress events, and a 60 MB file on Egyptian mobile data behind a bare
   * spinner is indistinguishable from a hang — people cancel and retry, which
   * makes it worse.
   */
  function putToR2(url, file, onProgress) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open("PUT", url, true);
      // Must match the ContentType pinned into the signature, or R2 rejects it.
      xhr.setRequestHeader("Content-Type", "application/pdf");
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
      };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error("Upload failed (" + xhr.status + ")"));
      };
      xhr.onerror = function () { reject(new Error("Network error during upload")); };
      xhr.onabort = function () { reject(Object.assign(new Error("cancelled"), { cancelled: true })); };
      xhr.send(file);
      resolve._xhr = xhr;
      if (onProgress) onProgress.xhr = xhr;
    });
  }

  /*
   * Full flow. Returns { thesis } on success.
   * `handle` is mutated with .abort() so a caller can cancel from anywhere.
   */
  function uploadThesis(opts) {
    var projectKey = opts.projectKey;
    var file = opts.file;
    var license = opts.license || "CC BY 4.0";
    var onProgress = opts.onProgress || function () {};
    var onStage = opts.onStage || function () {};
    var handle = opts.handle || {};

    var r2Key = null;
    var xhrRef = { xhr: null };
    var cancelled = false;

    handle.abort = function () {
      cancelled = true;
      if (xhrRef.xhr) try { xhrRef.xhr.abort(); } catch (e) {}
      // Fire-and-forget: if the object was already created in R2, clean it up.
      // No await — the user has already moved on, and a failed cleanup is
      // caught by the bucket's 7-day lifecycle rule anyway.
      if (r2Key) post("/api/thesis-abort", { projectKey: projectKey, r2Key: r2Key }).catch(function () {});
    };

    // Client-side checks first. These duplicate the server's, on purpose: the
    // server's are the ones that matter for security, these are the ones that
    // give the student an answer in 10ms instead of after a 60 MB upload.
    if (!/\.pdf$/i.test(file.name)) return Promise.reject(new Error("The book must be a PDF file."));
    if (file.size > MAX_BYTES) return Promise.reject(new Error("File too large. Maximum is 100 MB."));
    if (file.size < MIN_BYTES) return Promise.reject(new Error("File too small — it looks empty or incomplete."));

    onStage("signing");
    return post("/api/thesis-sign", {
      projectKey: projectKey, fileName: file.name, size: file.size,
    }).then(function (res) {
      if (cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
      r2Key = res.r2Key;
      onStage("uploading");
      return new Promise(function (resolve, reject) {
        var xhr = new XMLHttpRequest();
        xhrRef.xhr = xhr;
        xhr.open("PUT", res.uploadUrl, true);
        xhr.setRequestHeader("Content-Type", "application/pdf");
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable) onProgress(e.loaded / e.total);
        };
        xhr.onload = function () {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error("Upload failed (" + xhr.status + "). The link may have expired — try again."));
        };
        xhr.onerror = function () { reject(new Error("Network error during upload.")); };
        xhr.onabort = function () { reject(Object.assign(new Error("cancelled"), { cancelled: true })); };
        xhr.send(file);
      });
    }).then(function () {
      if (cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
      onStage("committing");
      return post("/api/thesis-commit", {
        projectKey: projectKey, r2Key: r2Key, fileName: file.name, license: license,
      });
    }).then(function (res) {
      onStage("done");
      return res;
    }).catch(function (err) {
      // A failure after the object exists leaves a staged file nothing points
      // at. Clean it up rather than waiting a week for the lifecycle rule.
      if (r2Key && !err.cancelled) {
        post("/api/thesis-abort", { projectKey: projectKey, r2Key: r2Key }).catch(function () {});
      }
      throw err;
    });
  }

  /* ── Editor section ───────────────────────────────────────────────────
   * Rendered by portal.js inside openProjectEditor, between "GitHub repo" and
   * "Team". Five states, per the spec.
   */
  function renderSection(project, opts) {
    var t = (project && project.thesis) || { status: "none" };
    var status = t.status || "none";
    var isAdmin = !!(opts && opts.isAdmin);

    var head = '<label class="field-label" style="margin-top:0.6rem;">Thesis / Project Book</label>';

    if (status === "published" || status === "partial") {
      var chip = status === "published"
        ? '<span class="th-chip th-ok">Published ✓</span>'
        : '<span class="th-chip th-warn">Published — mirror pending</span>';
      var links = [];
      if (t.doi) links.push('<a href="https://doi.org/' + esc(t.doi) + '" target="_blank" rel="noopener noreferrer">DOI: ' + esc(t.doi) + '</a>');
      if (t.zenodoUrl) links.push('<a href="' + esc(t.zenodoUrl) + '" target="_blank" rel="noopener noreferrer">Read on Zenodo</a>');
      if (t.archiveUrl) links.push('<a href="' + esc(t.archiveUrl) + '" target="_blank" rel="noopener noreferrer">Mirror on archive.org</a>');
      return head +
        '<div class="th-box th-done">' +
          '<div class="th-row"><span class="th-icon">📕</span>' +
          '<span class="th-name">' + esc(t.fileName) + '</span>' +
          '<span class="th-size">' + fmtSize(t.sizeBytes) + '</span>' + chip + '</div>' +
          '<div class="th-links">' + links.join(" · ") + '</div>' +
          (status === "partial" && isAdmin
            ? '<button type="button" class="btn-secondary th-retry-ia">↻ Retry the archive.org mirror</button>' : "") +
          (isAdmin ? '<button type="button" class="btn-secondary th-replace">Replace book</button>' : "") +
        '</div>';
    }

    if (status === "pending" || status === "publishing") {
      return head +
        '<div class="th-box th-wait">' +
          '<div class="th-row"><span class="th-icon">📕</span>' +
          '<span class="th-name">' + esc(t.fileName) + '</span>' +
          '<span class="th-size">' + fmtSize(t.sizeBytes) + '</span>' +
          '<span class="th-chip th-warn">' +
            (status === "publishing" ? "Publishing…" : "Waiting for admin approval") +
          '</span></div>' +
          (status === "pending" ? '<button type="button" class="btn-secondary th-replace">Replace book</button>' : "") +
        '</div>';
    }

    if (status === "failed") {
      return head +
        '<div class="th-box th-fail">' +
          '<div class="th-row"><span class="th-icon">⚠️</span>' +
          '<span class="th-name">' + esc(t.fileName || "Upload failed") + '</span>' +
          '<span class="th-chip th-err">Failed</span></div>' +
          (t.error ? '<p class="th-error">' + esc(t.error) + '</p>' : "") +
          (isAdmin ? '<button type="button" class="btn-secondary th-retry">↻ Retry publishing</button>' : "") +
          '<button type="button" class="btn-secondary th-replace">Upload a different file</button>' +
        '</div>';
    }

    // status === "none"
    var prevError = t.error
      ? '<p class="th-error">Previous attempt: ' + esc(t.error) + '</p>' : "";
    return head + prevError +
      '<div class="th-drop" tabindex="0" role="button" aria-label="Upload the project book">' +
        '<div class="th-drop-icon">📕</div>' +
        '<p class="th-drop-title">Upload the project book (PDF)</p>' +
        '<p class="th-drop-hint">Max 100 MB · PDF only · Published to Zenodo with a DOI, and mirrored on Internet Archive. Not stored on our server.</p>' +
        '<button type="button" class="btn-primary th-browse">Choose a file</button>' +
        '<input type="file" class="th-file" accept="application/pdf,.pdf" hidden />' +
      '</div>' +
      '<label class="field-label" style="margin-top:0.5rem;">License</label>' +
      '<select class="field-input th-license">' +
        LICENSES.map(function (l) {
          return '<option value="' + esc(l) + '"' + (l === "CC BY 4.0" ? " selected" : "") + ">" + esc(l) + "</option>";
        }).join("") +
      '</select>' +
      '<p class="field-hint">CC BY lets others reuse the work with credit — the usual choice for an academic archive.</p>' +
      '<div class="th-progress" hidden>' +
        '<div class="th-bar"><div class="th-bar-fill"></div></div>' +
        '<div class="th-progress-row"><span class="th-pct">0%</span>' +
        '<button type="button" class="btn-secondary th-cancel">Cancel</button></div>' +
      '</div>' +
      '<p class="th-status" hidden></p>';
  }

  /*
   * Wire the rendered section up. Call once, right after injecting the HTML.
   * `root` is the container element; `ctx` carries { projectKey, onSaved }.
   */
  function bindSection(root, ctx) {
    if (!root) return;
    var drop = root.querySelector(".th-drop");
    var input = root.querySelector(".th-file");
    var browse = root.querySelector(".th-browse");
    var licenseSel = root.querySelector(".th-license");
    var progress = root.querySelector(".th-progress");
    var fill = root.querySelector(".th-bar-fill");
    var pct = root.querySelector(".th-pct");
    var cancelBtn = root.querySelector(".th-cancel");
    var statusEl = root.querySelector(".th-status");
    var handle = {};

    function say(msg, kind) {
      if (!statusEl) return;
      statusEl.hidden = false;
      statusEl.textContent = msg;
      statusEl.className = "th-status" + (kind ? " th-status-" + kind : "");
    }

    function start(file) {
      if (!file) return;
      if (file.size > WARN_BYTES && file.size <= MAX_BYTES) {
        say("الملف كبير شوية (" + fmtSize(file.size) + ") — لو تقدر تضغطه هيبقى أسهل على زمايلك يحمّلوه.", "warn");
      }
      if (progress) progress.hidden = false;
      if (drop) drop.classList.add("is-busy");

      uploadThesis({
        projectKey: ctx.projectKey,
        file: file,
        license: licenseSel ? licenseSel.value : "CC BY 4.0",
        handle: handle,
        onStage: function (stage) {
          if (stage === "signing") say("Preparing…");
          if (stage === "committing") say("Checking the file…");
        },
        onProgress: function (ratio) {
          var p = Math.round(ratio * 100);
          if (fill) fill.style.width = p + "%";
          if (pct) pct.textContent = p + "%";
        },
      }).then(function (res) {
        say("Uploaded ✓ — the admin will review it shortly.", "ok");
        if (ctx.onSaved) ctx.onSaved(res.thesis);
      }).catch(function (err) {
        if (progress) progress.hidden = true;
        if (drop) drop.classList.remove("is-busy");
        if (err && err.cancelled) { say("Upload cancelled."); return; }
        say(err.message || "Upload failed.", "err");
      });
    }

    if (browse && input) browse.addEventListener("click", function () { input.click(); });
    if (drop && input) {
      drop.addEventListener("click", function (e) {
        if (e.target.closest("button")) return;
        input.click();
      });
      drop.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
      });
      // Drag-and-drop. dragover must preventDefault or the browser navigates to
      // the dropped file and the editor is gone.
      ["dragenter", "dragover"].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-over"); });
      });
      ["dragleave", "drop"].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("is-over"); });
      });
      drop.addEventListener("drop", function (e) {
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) start(f);
      });
    }
    if (input) input.addEventListener("change", function () { start(input.files[0]); });
    if (cancelBtn) cancelBtn.addEventListener("click", function () { if (handle.abort) handle.abort(); });

    // If the editor closes mid-upload, abort — otherwise the XHR keeps running
    // against a dead UI and leaves a staged object nobody will ever claim.
    ctx.abortAll = function () { if (handle.abort) handle.abort(); };
  }

  /* ── Public card / modal fragments ────────────────────────────────── */

  // Grid card badge. Nothing at all when there's no book: a "no book" marker on
  // a public grid reads as a shaming badge on students who haven't finished.
  function cardBadge(project) {
    var t = project && project.thesis;
    if (!t || (t.status !== "published" && t.status !== "partial")) return "";
    var href = t.doi ? "https://doi.org/" + t.doi : (t.zenodoUrl || t.archiveUrl);
    if (!href) return "";
    return '<a class="project-book-chip" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" ' +
      'title="Read the project book" data-book="1">📕 Book</a>';
  }

  // Detail-modal row.
  function detailRow(project, viewer) {
    var t = project && project.thesis;
    var canEdit = !!(viewer && viewer.canEdit);
    if (!t || (t.status !== "published" && t.status !== "partial")) {
      if (!canEdit) return "";  // strangers see nothing
      return '<div class="pd-detail pd-book-empty">' +
        '<span class="pd-detail-label">Book</span>' +
        '<button type="button" class="btn-secondary pd-add-book">➕ Add the project book</button></div>';
    }
    var bits = [];
    if (t.doi) bits.push('<a href="https://doi.org/' + esc(t.doi) + '" target="_blank" rel="noopener noreferrer">DOI: ' + esc(t.doi) + '</a>');
    if (t.zenodoUrl) bits.push('<a href="' + esc(t.zenodoUrl) + '" target="_blank" rel="noopener noreferrer">Read on Zenodo</a>');
    if (t.archiveUrl) bits.push('<a href="' + esc(t.archiveUrl) + '" target="_blank" rel="noopener noreferrer">Mirror on archive.org</a>');
    if (t.downloadUrl) bits.push('<a href="' + esc(t.downloadUrl) + '" target="_blank" rel="noopener noreferrer">Download PDF</a>');
    return '<div class="pd-detail pd-book">' +
      '<span class="pd-detail-label">📕 Book</span>' +
      '<span class="pd-detail-value">' + esc(t.fileName) + ' · ' + fmtSize(t.sizeBytes) + '</span>' +
      '<div class="pd-book-links">' + bits.join(" · ") + '</div></div>';
  }

  // The nudge banner. Session-scoped dismissal — remind once, never nag.
  function nudgeHtml(project) {
    var t = project && project.thesis;
    if (t && t.status && t.status !== "none") return "";
    try {
      if (sessionStorage.getItem("thNudge_" + (project._key || "")) === "1") return "";
    } catch (e) {}
    return '<div class="th-nudge">' +
      '<span class="th-nudge-icon">📕</span>' +
      '<div><strong>This project has no book yet.</strong><br>' +
      'Adding the final report gives it a DOI, makes it citable, and preserves it for the students after you.</div>' +
      '<button type="button" class="th-nudge-x" aria-label="Dismiss">×</button></div>';
  }

  function bindNudge(root, projectKey) {
    var n = root && root.querySelector(".th-nudge");
    if (!n) return;
    n.querySelector(".th-nudge-x").addEventListener("click", function () {
      try { sessionStorage.setItem("thNudge_" + projectKey, "1"); } catch (e) {}
      n.remove();
    });
    // Scroll the upload area into view once, so the banner has somewhere to
    // point. requestAnimationFrame so the editor has finished laying out.
    requestAnimationFrame(function () {
      var drop = root.querySelector(".th-drop");
      if (drop) drop.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  window.Thesis = {
    MAX_BYTES: MAX_BYTES, WARN_BYTES: WARN_BYTES, LICENSES: LICENSES,
    uploadThesis: uploadThesis,
    renderSection: renderSection, bindSection: bindSection,
    cardBadge: cardBadge, detailRow: detailRow,
    nudgeHtml: nudgeHtml, bindNudge: bindNudge,
    fmtSize: fmtSize,
  };
})();
