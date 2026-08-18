// ===== Scroll Restoration Fix =====
// Always start from top on page load/refresh
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

// ===== HTML escaping =====
// One module-level definition. This file used to redeclare the identical
// arrow function inside four separate render functions, which is how the
// project-card badge ended up interpolating a category straight into
// innerHTML with no escaping at all — the helper simply wasn't in scope
// there and nothing said so.
function escHtml(s) {
  return String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

/* ===== UI icon set =================================================
 *
 * One stroked, 24-grid line-icon system for every control on the site.
 *
 * It replaces the emoji the buttons used to carry (💾 Save, 📷, 🗑, ➕, ✎ …).
 * Emoji were never really icons here: each one is a full-colour bitmap drawn
 * by whatever font the reader's OS ships, so a single toolbar mixed Apple's
 * glossy floppy disk, Noto's flat one and Segoe's outline — three visual
 * languages in one row, none of them this site's. They also ignore
 * `currentColor`, so an icon could not follow the button it sat in, and the
 * user's own browser font override (which forces a family on everything)
 * left some of them boxed or missing entirely.
 *
 * These inherit colour, scale with the text, and are all drawn on the same
 * 24×24 grid at the same 1.9 stroke weight as PROJ_ICONS below — so a button
 * icon and a project-card icon read as one family.
 */
const UI_ICON_PATHS = {
  // A check, not a floppy disk. Nobody under thirty has saved to a diskette,
  // and the glyph is the single most dated thing in the interface.
  save: '<polyline points="20 6 9 17 4 12"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash:
    '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  camera:
    '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users:
    '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  // The graduation cap is this site's own subject matter — it stands in for
  // the 🚀 that used to mean "graduation project" for no particular reason.
  cap: '<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12.2V17c0 1.1 2.7 2.5 6 2.5s6-1.4 6-2.5v-4.8"/><path d="M22 10v5"/>',
  sparkle:
    '<path d="M12 3l1.8 4.9L18.7 9.7 13.8 11.5 12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8L12 3z"/><path d="M18.6 15.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9z"/>',
  upload:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  refresh:
    '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 7l-9.4 6.3a2 2 0 0 1-2.2 0L2 7"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L11.8 5.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12.2 18.8"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.7" y2="16.7"/>',
  lock: '<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9.5 12.2l1.8 1.8 3.4-3.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
  history: '<path d="M3.2 12a8.8 8.8 0 1 0 2.9-6.5L3 8"/><polyline points="3 3.4 3 8 7.6 8"/><polyline points="12 7.6 12 12 15 13.8"/>',
  alert: '<path d="M10.3 4L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9.5" x2="12" y2="14"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.8"/><path d="M21 15.5l-4.4-4.4L5 21"/>',
  back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  fileText:
    '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><polyline points="14 2.5 14 8 19.5 8"/><line x1="8.2" y1="13" x2="14.5" y2="13"/><line x1="8.2" y1="16.6" x2="12.5" y2="16.6"/>',
};

/**
 * Inline SVG for `name`. Returns "" for an unknown name rather than throwing,
 * so a typo drops the decoration instead of blanking the label beside it.
 */
function uiIcon(name, { cls = "", size = 18 } = {}) {
  const d = UI_ICON_PATHS[name];
  if (!d) return "";
  return `<svg class="ui-icon${cls ? " " + escHtml(cls) : ""}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
}
window.uiIcon = uiIcon;

/**
 * The "this project has no write-up yet" slot. A project's abstract is the
 * biggest thing on its card, so a project without one used to leave either a
 * blank hole or a placeholder that announced the absence in gradient type.
 * Neither reads well. This is the middle: a small mark and one quiet line,
 * centred in the space the description would have filled.
 *
 * Three views render it — the grid card, the detail modal and the profile's
 * project panel — so it is built once here. Each caller owns the container:
 * this returns only what goes inside a `.desc-empty` box.
 */
function emptyDescriptionInner() {
  return `<span class="de-mark">${uiIcon("fileText", { size: 20 })}</span>
      <span class="de-title">No description yet</span>
      <span class="de-sub">The team hasn't added one.</span>`;
}



// ===== Markdown → HTML renderer (XSS-safe) =====
// Written so a project's README can be pasted straight into the description
// field and come out looking like it does on GitHub. Supports: ATX headings,
// bold/italic/bold-italic, strikethrough, inline code, fenced code blocks
// (content kept verbatim), links, images, bare-URL autolinks, nested ordered/
// unordered lists, task lists, blockquotes, tables with column alignment,
// horizontal rules, and paragraphs.
//
// SAFETY: every piece of author text is HTML-escaped, and raw HTML tags in the
// source are never emitted — they show up as literal text. Descriptions are
// written by team members but rendered for the whole public site, so a stored
// <script>/<img onerror> must not be reachable. URLs are scheme-checked, which
// blocks javascript: hrefs. Do not "optimise" the escaping away.
//
// It parses in two passes — block structure first, then inline spans within
// each block — rather than running a chain of regexes over the whole document.
// That chain was the old bug: it happily rewrote `*` and `---` INSIDE fenced
// code blocks, so an ASCII directory tree came out mangled.
function renderMarkdown(raw) {
  if (!raw) return "";

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );

  // Only these schemes may reach an href/src. Notably excludes javascript:.
  const SAFE_URL = /^(?:https?:\/\/|mailto:|#|\/(?!\/))/i;

  // — Emphasis. Runs on already-escaped text, so it can't create tags. —
  const emph = (s) =>
    s
      .replace(/\*\*\*([\s\S]+?)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/___([\s\S]+?)___/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__([\s\S]+?)__/g, "<strong>$1</strong>")
      .replace(/(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, "<em>$1</em>")
      // The word-boundary guards keep snake_case identifiers intact.
      .replace(/(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])/g, "<em>$1</em>")
      .replace(/~~([\s\S]+?)~~/g, '<del class="md-del">$1</del>');

  // — Inline spans within one block of text. —
  function inline(src) {
    const held = [];
    // Park finished HTML behind a NUL-delimited index so later rules (which all
    // operate on escaped text) can't reach inside it.
    const hold = (html) => `\u0000${held.push(html) - 1}\u0000`;

    // Code spans come out first: their content must survive every rule verbatim.
    let s = String(src).replace(/(`+)([\s\S]+?)\1/g, (_m, _fence, code) =>
      hold(`<code class="md-inline-code">${esc(code)}</code>`)
    );

    s = esc(s);

    // A README's relative targets (V2V-STM32/README.md, images/x.png) point at
    // repo files that don't exist on this site, and javascript: must never become
    // an href. Both fail SAFE_URL and both degrade to the plain label — leaving
    // the raw [text](target) syntax on screen would just look like broken
    // Markdown, which is exactly what a pasted README would show.
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, url) =>
      SAFE_URL.test(url)
        ? hold(`<img class="md-img" src="${url}" alt="${alt}" loading="lazy">`)
        : hold(alt ? `<span class="md-img-alt">${alt}</span>` : "")
    );
    s = s.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, txt, url) =>
      SAFE_URL.test(url)
        ? hold(`<a href="${url}" target="_blank" rel="noopener noreferrer" class="md-link">${emph(txt)}</a>`)
        : hold(emph(txt))
    );
    // Bare URLs. Held links are already parked, so this can't double-wrap them.
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>()\u0000]+)/g, (_m, pre, url) =>
      pre + hold(`<a href="${url}" target="_blank" rel="noopener noreferrer" class="md-link">${url}</a>`)
    );

    s = emph(s);
    // Held HTML can itself contain placeholders — a badge is an image INSIDE a
    // link, a link label can be a code span — so one substitution pass leaves
    // bare \u0000N\u0000 markers in the output. Keep unwrapping until none
    // remain; each hold only references earlier holds, so depth <= held.length.
    for (let pass = 0; pass <= held.length && /\u0000\d+\u0000/.test(s); pass++) {
      s = s.replace(/\u0000(\d+)\u0000/g, (_m, i) => held[+i]);
    }
    return s;
  }

  const lines = String(raw).replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");

  const bullet = (ln) => {
    const m = ln.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    return m ? { indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3] } : null;
  };
  const isFence = (ln) => /^\s{0,3}(`{3,}|~{3,})/.test(ln);
  const isHr = (ln) => /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(ln);
  const isHeading = (ln) => /^\s{0,3}#{1,6}\s/.test(ln);
  const isQuote = (ln) => /^\s{0,3}>/.test(ln);
  // A table needs its delimiter row (|---|:--:|) directly under the header.
  const isTableAt = (i) =>
    lines[i].includes("|") &&
    i + 1 < lines.length &&
    /^[\s|:-]+$/.test(lines[i + 1]) &&
    /-/.test(lines[i + 1]) &&
    lines[i + 1].includes("|");
  const startsBlock = (i) =>
    isFence(lines[i]) || isHr(lines[i]) || isHeading(lines[i]) ||
    isQuote(lines[i]) || !!bullet(lines[i]) || isTableAt(i);

  // Nested lists: recurse whenever the indent grows.
  function parseList(start, baseIndent) {
    const ordered = bullet(lines[start]).ordered;
    const items = [];
    let i = start;

    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.trim()) {
        const next = i + 1;
        const nb = next < lines.length ? bullet(lines[next]) : null;
        if (nb && nb.indent >= baseIndent) { i++; continue; } // loose list, keep going
        break;
      }
      const mk = bullet(ln);
      if (!mk) {
        // A plain line indented under the last bullet continues that item.
        if (items.length && ln.search(/\S/) > baseIndent) {
          items[items.length - 1].lines.push(ln.trim());
          i++;
          continue;
        }
        break;
      }
      if (mk.indent < baseIndent) break;
      if (mk.indent > baseIndent) {
        const [subHtml, next] = parseList(i, mk.indent);
        if (items.length) items[items.length - 1].sub += subHtml;
        i = next;
        continue;
      }
      if (mk.ordered !== ordered) break; // a different list type starts here
      items.push({ lines: [mk.text], sub: "" });
      i++;
    }

    const lis = items
      .map((it) => {
        const text = it.lines.join("\n");
        const task = text.match(/^\[([ xX])\]\s+([\s\S]*)$/);
        if (task) {
          const checked = /[xX]/.test(task[1]) ? " checked" : "";
          return `<li class="md-li md-task"><input type="checkbox" class="md-check" disabled${checked}>${inline(task[2])}${it.sub}</li>`;
        }
        const cls = ordered ? "md-li-ol" : "md-li";
        return `<li class="${cls}">${inline(text).replace(/\n/g, "<br>")}${it.sub}</li>`;
      })
      .join("");

    const tag = ordered ? "ol" : "ul";
    return [`<${tag} class="md-${tag}">${lis}</${tag}>`, i];
  }

  const cells = (row) =>
    row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    // Fenced code — copied out verbatim, escaped, untouched by every other rule.
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([\w+#-]*)\s*$/);
    if (fence) {
      const marker = fence[1][0];
      const lang = fence[2];
      const buf = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s{0,3}\\${marker}{3,}\\s*$`).test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++; // consume the closing fence
      const langCls = lang ? ` data-lang="${esc(lang)}"` : "";
      out.push(`<pre class="md-code-block"${langCls}><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }

    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const lv = h[1].length;
      out.push(`<h${lv} class="md-heading md-h${lv}">${inline(h[2])}</h${lv}>`);
      i++;
      continue;
    }

    if (isHr(line)) { out.push('<hr class="md-hr">'); i++; continue; }

    if (isQuote(line)) {
      const buf = [];
      while (i < lines.length && isQuote(lines[i])) {
        buf.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i++;
      }
      // Recurse: a quote can hold any block, including lists and code.
      out.push(`<blockquote class="md-quote">${renderMarkdown(buf.join("\n"))}</blockquote>`);
      continue;
    }

    if (isTableAt(i)) {
      const head = cells(lines[i]);
      const align = cells(lines[i + 1]).map((c) =>
        /^:-+:$/.test(c) ? "center" : /:$/.test(c) ? "right" : /^:/.test(c) ? "left" : ""
      );
      const styleOf = (n) => (align[n] ? ` style="text-align:${align[n]}"` : "");
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        body.push(cells(lines[i]));
        i++;
      }
      const thead = head.map((c, n) => `<th${styleOf(n)}>${inline(c)}</th>`).join("");
      const tbody = body
        .map((r) => `<tr>${head.map((_c, n) => `<td${styleOf(n)}>${inline(r[n] || "")}</td>`).join("")}</tr>`)
        .join("");
      // Wrapped so a wide table scrolls on its own instead of stretching the card.
      out.push(
        `<div class="md-table-wrap"><table class="md-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`
      );
      continue;
    }

    if (bullet(line)) {
      const [html, next] = parseList(i, bullet(line).indent);
      out.push(html);
      i = next;
      continue;
    }

    // Paragraph: run on until a blank line or the start of another block.
    const buf = [];
    while (i < lines.length && lines[i].trim() && !startsBlock(i)) {
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${inline(buf.join("\n")).replace(/\n/g, "<br>")}</p>`);
  }

  // Defense in depth: the renderer above escapes its input and whitelists URL
  // schemes, so this pass should never find anything — but descriptions are
  // user-submitted and end up in innerHTML, so a second, independent sanitiser
  // (vendor/purify.min.js) guards against any future renderer regression.
  // ADD_ATTR keeps the two non-default attributes the renderer emits.
  const html = out.join("\n");
  return typeof DOMPurify !== "undefined"
    ? DOMPurify.sanitize(html, { ADD_ATTR: ["target", "loading"] })
    : html;
}

// Offline cache — the service worker bypasses cross-origin (Firebase) requests,
// so the live DB never lands in the HTTP cache. We persist the last successful
// raw payload in localStorage and replay it when the network is unavailable, so
// the yearbook/projects still render fully offline.
// v2: payloads are normalised to the `tracks` spelling only — discard v1
// caches that may still carry the retired `track` field.
const OFFLINE_CACHE_KEY = "eece-db-cache-v2";

function saveOfflineCache(payload) {
  try {
    localStorage.setItem(
      OFFLINE_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), ...payload })
    );
  } catch (_) {
    // Quota / private-mode failures are non-fatal — we just skip the cache.
  }
}

function readOfflineCache() {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

// Hydrate the in-memory STUDENTS / GRADUATION_PROJECTS from a raw payload
// (either fresh from the network or replayed from the offline cache) and run
// every dependent re-render. Returns true when usable data was applied.
function applyDbPayload({ studentsData, projectsData, profilesData, departmentsData }) {
  if (studentsData == null && projectsData == null) return false;

  // Real data is here: the grids may show their empty states from now on.
  _dataSettled = true;

  // New data invalidates every rendered grid: bump the version so history
  // replays know a stamped grid is stale and re-render it (see switchMode).
  _dbVersion++;

  if (departmentsData) DEPARTMENTS_MAP = departmentsData;
  // Exposed so portal.js's submission form can build a department picker
  // from the real ids (manifest.departments) instead of a hardcoded list of
  // generic display names that don't match what the backend buckets by.
  window.DEPARTMENTS_MAP = DEPARTMENTS_MAP;

  STUDENTS = mergeStudentSources(studentsData, profilesData);
  // Expose for the profile portal module (ES modules can't see top-level lets).
  window.STUDENTS = STUDENTS;

  if (projectsData) {
    // Keep the Firebase key on each project (as _key) so the project editor can
    // write back to the exact record.
    GRADUATION_PROJECTS = Array.isArray(projectsData)
      ? projectsData.map((p, i) => (p ? { ...p, _key: p._key || String(i) } : null)).filter(Boolean)
      : Object.entries(projectsData).map(([k, p]) => ({ ...p, _key: k }));

    GRADUATION_PROJECTS.forEach((project) => {
      if (project.team && !Array.isArray(project.team)) {
        project.team = Object.values(project.team);
      }
      applyHierarchyDefaults(project);
      applyProjectDefaults(project);
    });
    _projectsLoaded = true;
  }
  // Expose for the portal module (ES module can't see top-level lets).
  window.GRADUATION_PROJECTS = GRADUATION_PROJECTS;

  // Patch photo URLs with the Cloudflare base URL now that we have data.
  if (typeof loadDrivePhotos === "function") loadDrivePhotos();

  // Campus tab counts come from the data, so they refresh with it.
  if (typeof renderCampusTabs === "function") renderCampusTabs();
  // Rebuild cascading filters (fresh data may add new departments/years…).
  if (typeof buildYearbookFilters === "function") buildYearbookFilters();
  if (typeof buildProjectFilterPanel === "function") buildProjectFilterPanel();
  if (currentMode === "home" && typeof renderHomeStats === "function") renderHomeStats();

  // Re-render whichever view is currently active so it reflects the new data.
  // Never animated: a payload landing in the background is not something the
  // user did, and restaging the grid under them reads as the page reloading.
  // (The projects branch used to default to `true` and animate, which the
  // yearbook branch beside it has never done.)
  if (typeof currentMode !== "undefined") {
    if (currentMode === "projects" && typeof renderProjects === "function") {
      renderProjects(false);
    } else if (currentMode === "yearbook" && typeof applyFilters === "function") {
      applyFilters(false);
    }
  }
  if (typeof renderStats === "function") renderStats();

  // Data changed — this may be the moment the screen is allowed to go from
  // skeletons to content. A no-op once that has already happened.
  maybeRevealGrids();

  // A refresh / deep link landed on /profile/<id> before the data was ready —
  // reopen it now. Prefer the URL id (canonical), fall back to the saved key.
  if ((_pendingProfileId || _pendingProfileKey) && typeof openFullProfile === "function") {
    const s = (_pendingProfileId && findStudentById(_pendingProfileId)) ||
              (_pendingProfileKey && (STUDENTS || []).find((st) => studentKey(st) === _pendingProfileKey)) || null;
    if (s) {
      // Deep link to /profile/<id>/edit → open the INLINE editor (only if the
      // viewer owns the profile; openFullProfile enforces that and falls back to
      // read-only otherwise).
      _fpEditing = !!(_pendingEditAfterOpen && viewerOwnsStudent(s));
      _pendingEditAfterOpen = false;
      openFullProfile(s);
      _pendingProfileKey = null;
      _pendingProfileId = null;
    } else if (_pendingProfileId && !_payloadIsPartial) {
      // Data is now loaded but the id still doesn't resolve → the profile really
      // doesn't exist. Usually a handle whose owner has since renamed off it:
      // the name was released and nobody has taken it, so it names no one.
      //
      // Unless this payload is missing shards (_payloadIncomplete), in which
      // case the honest answer is that we couldn't finish loading — and while a
      // retry is still coming (_payloadIsPartial) the right answer is to say
      // nothing at all and leave the skeleton up.
      showProfileNotFound(_pendingProfileId, { unreachable: _payloadIncomplete });
      _pendingProfileId = null;
      _pendingProfileKey = null;
    }
  } else if (_openProfileStudent && currentMode === "profile" && typeof openFullProfile === "function") {
    // A profile is already open (e.g. refresh landed on /profile/<id> and we
    // opened it from cache). Fresh data just arrived, so re-open it with the
    // up-to-date record from STUDENTS — otherwise a newly-set cover/photo that
    // wasn't in the cached object never appears until you leave and come back.
    const fresh = findStudentById(profileId(_openProfileStudent)) ||
                  (STUDENTS || []).find((st) => studentKey(st) === studentKey(_openProfileStudent));
    if (fresh && fresh !== _openProfileStudent && !_fpEditing) {
      openFullProfile(fresh, { fromHistory: true });
    }
  }

  // A refresh / deep link landed on /project/<id> before the data was ready.
  if (_pendingProjectId && typeof openProjectFromId === "function") {
    // Highlight the card in the grid AND open it: /project/<id> is the URL the
    // detail card itself puts in the address bar, so a shared link or a refresh
    // has to land on the card, not just scroll to it in the grid.
    if (openProjectDeepLink(_pendingProjectId)) {
      _pendingProjectId = null;
    } else if ((GRADUATION_PROJECTS || []).length && !findProjectById(_pendingProjectId)) {
      // Projects are loaded but this id matches none of them → stale link.
      if (typeof showToast === "function") showToast("That project couldn't be found.");
      _pendingProjectId = null;
    }
  } else if (_openProjectDetail && typeof refreshOpenProjectDetail === "function") {
    // A project card is already open — rebuild it with the fresh record (e.g.
    // right after a save from its own Edit button refetched the data).
    refreshOpenProjectDetail();
  }

  return true;
}

// Students and projects — populated by fetchFirebaseData()
let STUDENTS = [];
let GRADUATION_PROJECTS = [];

// True once a payload carrying projects has been applied (network or offline
// cache). Until then an empty GRADUATION_PROJECTS means "still loading", not
// "this student has no project" — the profile GP tab shows a loading state
// instead of the misleading empty state while the first fetch (which retries
// with backoff for several seconds on a bad connection) is still running.
let _projectsLoaded = false;

// Has the first payload SETTLED — landed, or definitively failed? Until it has,
// there is nothing to say about an empty grid, and saying it anyway is what a
// broken site looks like: on a cold load the yearbook painted its 11 markup
// skeletons, wiped them for "Couldn't load the yearbook just now", sat blank for
// ~1.5s and only then filled with cards (measured). The grids keep their loading
// state while this is false; the real empty state waits its turn.
let _dataSettled = false;

// ── ONE reveal, not three ───────────────────────────────────────────────────
// A reload used to paint the grid from the offline cache, then repaint it when
// the live payload landed, and each card then swapped its coloured initials for
// a photo as that photo arrived — content appearing, changing and changing
// again, which is what the site read as "flickering" on every refresh.
//
// Nothing is painted now until the data is FINAL and the first screen of photos
// is decoded. The markup skeletons hold the screen for that whole window, and
// the grid appears once, complete. The cache still populates the model
// immediately (deep links, search and the profile page all need it) — it just
// isn't allowed to paint a version of the page the network is about to change.
// ── Is this payload the whole faculty? ──────────────────────────────────────
// A shard that fails to load yields [] and then looks exactly like a cohort
// with nobody in it, so by the time a payload is applied the difference is
// gone. It matters in one place: a deep-linked /profile/<id> waiting for its
// record. "That id isn't in the data" means the profile doesn't exist ONLY if
// the data is complete — otherwise it means we haven't finished loading, and
// answering "nobody goes by that name" is a confident lie about a student who
// is right there. Measured by stalling the shard responses: the yearbook came
// up with 4 of 31 students and a real profile rendered its 404.
let _payloadIsPartial = false;    // shards missing AND another attempt is coming
let _payloadIncomplete = false;   // shards missing, full stop (also: offline)
let _liveDataLanded = false;   // the network answered; nothing better is coming
let _gridsRevealed = false;    // the one-time switch from skeletons to content
let _gridsRevealing = false;   // the photo warm-up is in flight — hold everything
let _revealDeadlineHit = false;
// How long the cached payload may be held back waiting for the network before
// we show it anyway. Long enough for a normal round trip, short enough that a
// dead connection doesn't leave someone staring at skeletons.
const REVEAL_DEADLINE_MS = 2500;
// And how long the first screen's photos may take before we reveal regardless.
const PHOTO_WARM_BUDGET_MS = 1500;

// Monotonic data version. Bumped whenever fresh Firebase data lands; the grids
// stamp it when they render (dataset.dbv). A Back/Forward replay whose grid
// still carries the current stamp is up to date and is NOT re-rendered — this
// is what keeps closing a card / leaving a profile from looking like a reload.
let _dbVersion = 0;

// Defaults for any legacy record that predates the institution/class-year
// system. Everyone already on the site belongs to this exact group.
// The university and the faculty are site-wide constants (they are the same for
// everyone here), which is exactly why neither is a field or a filter any more
// — Faculty-scope-spec.md §1. There is deliberately NO default department or
// class year: defaulting them printed "Electronics and Communication
// Engineering, 2026" on records that simply hadn't said, which is the
// one-cohort framing content-plan.md §2.1 bans outright.
const SITE_UNIVERSITY = "Al-Azhar University";
const SITE_FACULTY = "Faculty of Engineering";

// id → /departments record (Faculty-scope-spec.md §3). Student/project records
// now store a department id ("ece") rather than a display string, so anywhere
// that string used to be shown directly needs to resolve it through here first.
let DEPARTMENTS_MAP = {};

// Resolve a department id to its display name. A pre-migration record that
// still carries the old full string (rather than an id) just isn't a key in
// DEPARTMENTS_MAP, so it's returned as-is — display keeps working either way.
function deptDisplayName(id) {
  if (!id) return "";
  const d = DEPARTMENTS_MAP[id];
  return d ? (d.nameEn || id) : id;
}
window.deptDisplayName = deptDisplayName;

// The department's official abbreviation ("ECE"). Every meta line on the site
// is a one-liner — name · department · class year — and the full department
// name is up to 41 characters, which is longer than everything else on the row
// put together: it wrapped the profile subtitle, the quick card and the About
// grid's Department tile onto three lines each. Those lines use the short form
// instead. Falls back to the full name (then the raw id) so a department seeded
// without a `short`, or a pre-migration record carrying the old full string,
// still renders something.
function deptShortName(id) {
  if (!id) return "";
  const d = DEPARTMENTS_MAP[id];
  return d ? (d.short || d.nameEn || id) : id;
}
window.deptShortName = deptShortName;

// The abbreviation with the full name on hover / for screen readers, so
// shortening a meta line never actually costs the visitor the information.
// Returns HTML — callers must NOT re-escape it.
function deptAbbrHtml(id) {
  const short = deptShortName(id);
  if (!short) return "";
  const full = deptDisplayName(id);
  const title = full && full !== short ? ` title="${escHtml(full)}"` : "";
  return `<abbr class="dept-abbr"${title}>${escHtml(short)}</abbr>`;
}
window.deptAbbrHtml = deptAbbrHtml;

// Legacy projects only carried a short `category` key (Digital/Embedded/Network).
// A graduation project's TRACK set is a project-level attribute (what the project
// is about), independent of which tracks its members happen to belong to. Each
// project has ONE primary track plus optional sub-tracks. For older records that
// predate the explicit `track` field, seed the track set from the category. The
// FIRST entry is always the primary track.
const CAT_TO_TRACKS = {
  Digital: ["Digital IC Design", "ASIC Verification"],
  Embedded: ["Embedded Systems", "Embedded Linux", "IoT", "AI"],
  Network: ["Network"],
};

/**
 * The graduation project's own track set as an array (primary first). Reads the
 * canonical project.tracks field (scripts/migrate-tracks-and-keys.js retired the
 * legacy `track` spelling); falls back to the category mapping. NEVER derived
 * from members. Returns [] when nothing is known.
 */
function projectTracks(p) {
  if (!p) return [];
  let t = p.tracks;
  if (typeof t === "string") t = t.trim() ? [t.trim()] : [];
  else if (Array.isArray(t)) t = t.map((x) => String(x || "").trim()).filter(Boolean);
  else t = [];
  if (t.length) {
    // De-dup, preserve order (primary stays first).
    const seen = new Set();
    return t.filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
  }
  if (p.category && CAT_TO_TRACKS[p.category]) return [...CAT_TO_TRACKS[p.category]];
  if (p.category) return [p.category];
  return [];
}

/** The project's single primary track (first of the set), or "". */
function projectPrimaryTrack(p) {
  const t = projectTracks(p);
  return t.length ? t[0] : "";
}

/**
 * Coerce a student/profile's tracks field into a clean de-duped array. `tracks`
 * is the only spelling left — the DB was normalised once (every /students,
 * /profiles and /projects record) and OFFLINE_CACHE_KEY was bumped so stale
 * cached payloads with the old `track` field are simply discarded.
 */
function studentTracks(rec) {
  let raw = rec && rec.tracks;
  if (typeof raw === "string") raw = raw.trim() ? [raw.trim()] : [];
  else if (Array.isArray(raw)) raw = raw.map((x) => String(x || "").trim()).filter(Boolean);
  else raw = [];
  const seen = new Set();
  return raw.filter((x) => (seen.has(x.toLowerCase()) ? false : (seen.add(x.toLowerCase()), true)));
}

/** Fill any missing hierarchy fields on a student/profile record in place. */
function applyHierarchyDefaults(rec) {
  if (!rec.university) rec.university = SITE_UNIVERSITY;
  if (!rec.faculty) rec.faculty = SITE_FACULTY;
  // Canonicalise tracks in place — one field, one clean array.
  rec.tracks = studentTracks(rec);
  return rec;
}

/**
 * Project-specific defaults. Stamps a `tracks` array derived from the category
 * when the record has none, so every project filters correctly by track.
 * Call AFTER applyHierarchyDefaults for projects.
 */
function applyProjectDefaults(proj) {
  // Normalise tracks to an array (primary first); seed from category if absent.
  const t = projectTracks(proj);
  if (t.length) proj.tracks = t;
  return proj;
}

/**
 * Merge legacy /students records with live /profiles records.
 * A profile (status === "live") is the source of truth and overrides any
 * /students record that shares the same key/owner. Returns a plain array.
 */
function mergeStudentSources(studentsData, profilesData) {
  const byKey = new Map();
  const nrm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

  // Keep the Firebase key on each legacy record (as _key) so we can target the
  // exact /students/<key> node later (e.g. to stamp ownerUid). Object.values
  // would otherwise lose the key.
  let legacy = [];
  if (Array.isArray(studentsData)) {
    legacy = studentsData.map((s, i) => (s ? { ...s, _key: String(i) } : null)).filter(Boolean);
  } else if (studentsData) {
    legacy = Object.entries(studentsData).map(([k, s]) => ({ ...s, _key: k }));
  }
  // Key legacy cards by their own Firebase key — NEVER by name. Names aren't
  // unique (two classmates can share one), so a name key would both collapse
  // same-named cards into one and let a same-named profile swallow a different
  // student's card.
  legacy.forEach((s) => {
    if (!s || !s.name) return;
    applyHierarchyDefaults(s);
    byKey.set(`legacy:${s._key}`, s);
  });

  // Overlay live profiles. A profile is the source of truth, so it must REPLACE
  // the legacy /students card of the SAME ACCOUNT — matched only by an explicit
  // link: the profile's claimKey (the exact card key, stamped at claim time),
  // the card's ownerUid, or the card's admin-assigned email. A profile with no
  // linked card is a new person and simply gets its own entry.
  if (profilesData) {
    Object.entries(profilesData).forEach(([uid, p]) => {
      if (!p || p.status !== "live" || !p.name) return;
      // Find the legacy record this profile supersedes so we can drop the
      // duplicate and carry its real Firebase key forward (needed for admin
      // delete to remove BOTH the profile and the legacy mirror).
      let legacyKey = null;
      for (const [k, v] of byKey) {
        if (!k.startsWith("legacy:")) continue;
        const linked =
          (p.claimKey && v._key === p.claimKey) ||
          (v.ownerUid && v.ownerUid === uid) ||
          (!v.ownerUid && p.email && v.email && nrm(v.email) === nrm(p.email));
        if (linked) {
          legacyKey = legacyKey || v._key || null;
          byKey.delete(k);
        }
      }
      byKey.set(uid, applyHierarchyDefaults({
        name: p.name,
        gender: p.gender || "",
        photo: p.photo || "",
        tracks: p.tracks || [],
        skills: p.skills || [],
        color: p.color || "",
        social: p.social || {},
        university: p.university,
        faculty: p.faculty,
        department: p.department,
        classYear: p.classYear,
        email: p.email || "",
        ownerUid: uid,
        // Carry the legacy mirror's key so a delete can remove it too.
        _key: legacyKey || undefined,
      }));
    });
  }

  return Array.from(byKey.values());
}

// Reads the manifest + every non-empty (gender/classYear/department) shard
// from R2 (Rewrite-architecture-plan.md §5) instead of downloading the whole
// /students and /projects RTDB nodes in one shot. These are static files on
// R2 (free egress, not a Firestore read), so loading every shard up front —
// same "everything's in memory, filter client-side" shape the rest of this
// file already assumes — costs nothing per §1.2, unlike doing the equivalent
// with a Firestore collection read. Card shapes are lean (see lib/manifest.ts);
// the fields a specific profile/project view needs beyond that are topped up
// on demand when opened (openFullProfile / openProjectDetailModal), which is
// the only place this app ever reads Firestore directly.
// `fresh: true` — the caller just changed the data and published it, so the
// manifest must come from R2, not from the 60s browser cache its Cache-Control
// asks for (lib/publish/r2-json.ts). Without the buster an admin who added a
// student saw the yearbook unchanged and assumed the save was lost. The shards
// need no buster: their URL carries the rev the manifest just bumped.
async function fetchFirebaseData({ attempt = 1, maxAttempts = 4, baseDelay = 2000, fresh = false } = {}) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const manifestUrl = `${CLOUDFLARE_BASE_URL}/manifest.json${fresh ? `?t=${Date.now()}` : ""}`;
    const manifestRes = await fetch(manifestUrl, { signal: controller.signal });
    if (!manifestRes.ok) throw new Error(`manifest HTTP error! status: ${manifestRes.status}`);
    const manifest = await manifestRes.json();

    const departmentsData = {};
    (manifest.departments || []).forEach((d) => { departmentsData[d.id] = d; });

    const shardScopes = [];
    Object.keys(manifest.cohorts || {}).forEach((gender) => {
      const years = manifest.cohorts[gender] || {};
      Object.keys(years).forEach((classYear) => {
        Object.keys(years[classYear] || {}).forEach((deptId) => {
          shardScopes.push({ gender, classYear, deptId, rev: years[classYear][deptId].rev });
        });
      });
    });

    // How many shards this attempt failed to get. A shard that fails yields []
    // and is indistinguishable from an empty cohort downstream, so the count is
    // the only place the difference survives — and the difference decides
    // whether "this id isn't in the payload" means "this person doesn't exist"
    // or "we didn't finish loading". See _payloadIsPartial below.
    let shardFailures = 0;
    const shards = await Promise.all(
      shardScopes.map(async ({ gender, classYear, deptId, rev }) => {
        const fetchShard = (kind) =>
          fetch(`${CLOUDFLARE_BASE_URL}/${kind}/${gender}/${classYear}/${deptId}.json?v=${rev}`, {
            signal: controller.signal,
          })
            .then((r) => {
              if (!r.ok) throw new Error(`shard HTTP ${r.status}`);
              return r.json();
            })
            .catch(() => { shardFailures++; return []; });
        const [students, projects] = await Promise.all([fetchShard("index"), fetchShard("projects")]);
        return { gender, classYear, students, projects };
      })
    );

    clearTimeout(timeoutId);

    const studentsData = {};
    const projectsData = {};
    shards.forEach(({ gender, classYear, students, projects }) => {
      students.forEach((card) => {
        studentsData[card.id] = { ...card, gender, classYear, _key: card.id };
      });
      projects.forEach((card) => {
        // The shard nests the published documents under `docs` (lib/manifest.ts)
        // to keep the public projection separate from the Firestore document
        // shape. Everything downstream — thesis-upload.js's docOf(), the card's
        // detail rows — reads project.thesis / .proposal / .presentation, so
        // flatten once here rather than teaching every reader both shapes.
        const { docs, ...rest } = card;
        projectsData[card.id] = { ...rest, ...(docs || {}), gender, classYear, _key: card.id };
      });
    });

    // The manifest loaded but not one shard did. fetchShard swallows its own
    // errors and yields [], so this arrives looking like a legitimate "the
    // faculty is empty" payload — and applying it EMPTIES a yearbook that is on
    // screen and working, which on a flaky connection is the site visibly
    // breaking in front of the reader. It is a failed attempt, not an answer:
    // throw, and let the retry/backoff (and ultimately the offline cache) deal
    // with it. A genuinely empty manifest lists no scopes and never gets here.
    if (shardScopes.length && !Object.keys(studentsData).length && !Object.keys(projectsData).length) {
      throw new Error(`manifest listed ${shardScopes.length} shard(s) but none of them loaded`);
    }

    // No more /profiles overlay: the new schema writes ownerUid/claimed
    // straight onto the student doc, so a published student record is
    // already the single source of truth (see lib/schema.ts's Student doc).
    // The network has spoken: this payload is the final word for this load, so
    // the grids may reveal themselves against it (applyDbPayload calls
    // maybeRevealGrids on the way out).
    _liveDataLanded = true;
    // Some shards answered and some didn't: what we have is worth showing (it
    // beats an empty page) but it is not the whole faculty, so nothing may
    // conclude "this student doesn't exist" from it — see applyDbPayload's
    // pending-profile branch. Cleared again below when a later attempt is
    // complete, which is why it is assigned rather than only ever set.
    const partial = shardFailures > 0 && attempt < maxAttempts;
    _payloadIsPartial = partial;
    _payloadIncomplete = shardFailures > 0;
    applyDbPayload({ studentsData, projectsData, profilesData: null, departmentsData });

    // Only a COMPLETE payload is worth keeping for the next visit — caching a
    // half-loaded faculty would hand the next offline load a yearbook that is
    // quietly missing people, with nothing to say it is.
    if (!shardFailures) {
      saveOfflineCache({ studentsData, projectsData, profilesData: null, departmentsData });
    }

    if (shardFailures) {
      console.warn(`Manifest loaded, ${shardFailures} shard(s) did not (attempt ${attempt}/${maxAttempts}).`);
      // Try again for the rest. The partial payload is already on screen, so
      // this is a top-up rather than a load: no skeletons come back, and if it
      // succeeds the profile waiting on a missing id resolves normally.
      if (partial) {
        const delay = baseDelay * Math.pow(2, attempt - 1);
        setTimeout(() => fetchFirebaseData({ attempt: attempt + 1, maxAttempts, baseDelay, fresh }), delay);
      }
    } else {
      console.log(`Manifest + shards loaded successfully! (attempt ${attempt})`);
    }

    // Now that data + critical re-renders are done, start caching yearbook
    // photos in the background. The prefetch function already uses
    // requestIdleCallback + batching so it won't block the main thread.
    prefetchStudentPhotos();

  } catch (error) {
    if (attempt < maxAttempts) {
      // Exponential backoff: 2s → 4s → 8s
      const delay = baseDelay * Math.pow(2, attempt - 1);
      console.warn(`R2 fetch failed (attempt ${attempt}/${maxAttempts}), retrying in ${delay / 1000}s…`, error.message);
      setTimeout(() => fetchFirebaseData({ attempt: attempt + 1, maxAttempts, baseDelay, fresh }), delay);
    } else {
      // All network attempts failed (likely offline). Replay the last good
      // payload from localStorage so the yearbook/projects still render.
      const cached = readOfflineCache();
      // Offline: the cache IS the final word — nothing better is coming, so it
      // may paint (the bootstrap's earlier replay deliberately did not).
      _liveDataLanded = true;
      // …but it is a snapshot of an earlier visit, not the site. A deep link to
      // someone who joined since would find nothing in it, and "nobody goes by
      // that name" is the wrong thing to tell a reader whose connection is the
      // actual problem.
      _payloadIsPartial = false;
      _payloadIncomplete = true;
      if (cached && applyDbPayload(cached)) {
        console.info("Offline — rendered yearbook/projects from the local cache.");
        maybeRevealGrids();
        prefetchStudentPhotos();
      } else {
        console.warn(`R2 fetch failed after ${maxAttempts} attempts and no offline cache was available:`, error.message);
        // Every attempt is spent and there is no cache to fall back on. NOW the
        // grids may drop their loading state and say so — until this point an
        // empty grid only meant "still arriving" (see _dataSettled).
        _dataSettled = true;
        _gridsRevealed = true;
        if (typeof applyFilters === "function") applyFilters(false);
        if (typeof renderProjects === "function") renderProjects(false);
        // And a deep link waiting on a record that is never coming has to be
        // told so. Its skeleton is the one loading state nothing else can end:
        // the grids answer to _dataSettled, but the profile is waiting for one
        // specific id that no payload will ever carry now.
        if (_pendingProfileId) {
          const _id = _pendingProfileId;
          _pendingProfileId = null;
          _pendingProfileKey = null;
          if (typeof showProfileNotFound === "function") showProfileNotFound(_id, { unreachable: true });
        } else if (_fpLoadingId) {
          clearProfileLoading();
        }
      }
    }
  }
}


// ===== Cloudflare Photos Backend =====
// Replace this with your Cloudflare R2 bucket public URL
// ── Local-development override ───────────────────────────────────────────────
// Lets the site be driven against the Firebase emulator + a locally generated
// shard directory instead of the production bucket (Rewrite-architecture-plan.md
// §7: local work must never need production credentials). Guarded on the
// HOSTNAME, so a deployed origin cannot be pointed anywhere else, and carried in
// sessionStorage because this SPA rewrites its own URL constantly.
//   http://localhost:3010/?r2base=http://127.0.0.1:8099&emu=127.0.0.1:8385,127.0.0.1:9399
function devOverride(key) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return "";
  try {
    const q = new URLSearchParams(location.search).get(key);
    if (q) sessionStorage.setItem("dev:" + key, q);
    return sessionStorage.getItem("dev:" + key) || "";
  } catch (_) {
    return "";
  }
}
window.devOverride = devOverride;

const CLOUDFLARE_BASE_URL = (devOverride("r2base") || "https://pub-ce440e8089f54fd1b94098e019b0b3dd.r2.dev").replace(/\/+$/, "");
const CLOUDFLARE_IMAGE_EXT = ".jpg"; // e.g. .jpg, .png, .webp

// Photo/cover values arrive as bucket-relative R2 keys ("salah.webp") — from the
// shard cards, from the on-demand Firestore top-up, and from a fresh upload —
// but every renderer here drops them straight into an <img src> or a CSS
// url(). Resolving in ONE place is what keeps a relative key from reaching the
// DOM: a record is shared by reference, so when openFullProfile's enrichment
// re-assigned the raw Firestore `photo` over the already-absolute one, that
// student's photo vanished from the grid and their quick card until reload.
function r2PhotoUrl(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  if (/^(?:https?:)?\/\//i.test(s) || s.startsWith("data:") || s.startsWith("blob:")) return s;
  // A key with no extension is a legacy record from the Drive-import era; the
  // renderers' .jpg→.jpeg→.webp retry chain takes it from here.
  const key = s.replace(/^\/+/, "");
  return `${CLOUDFLARE_BASE_URL}/${key.includes(".") ? key : key + CLOUDFLARE_IMAGE_EXT}`;
}

/* ── The same photo, at the size it is actually shown ──────────────────────
 *
 * Every photo in the bucket is the cropper's output: a square original of
 * 640-1600px, which is what the full-screen photo modal and the profile header
 * need. The GRIDS need nothing like it. A yearbook card shows that file at 70
 * CSS px on a phone and 120 on a laptop; a team pill shows it at 24.
 *
 * The cost of the difference is not the bytes, it is the DECODE. A decoded
 * frame is width x height x 4 bytes no matter how small the box it lands in,
 * so an 800x800 card photo is 2.5 MB of bitmap for a 70px circle, and the one
 * 1600x1600 record left over from the Drive import is 10 MB. Twenty-nine of
 * those going past under a finger is what the yearbook felt like on a phone:
 * ImageDecodeTask was the largest main-thread item in the trace of a scroll.
 *
 * `next/image`'s optimizer is already part of this app and reachable (proxy.ts
 * deliberately exempts `/_next/image` from the SPA rewrite), so the small
 * renders ask it for a derivative and the large ones keep the original. Widths
 * must come from `images.imageSizes` in next.config.ts or the optimizer answers
 * 400 — hence PHOTO_WIDTHS, which is that list.
 *
 * Anything that is not a bucket URL is returned untouched: a data:/blob: URL
 * from a photo the user just picked, and — importantly — a `?r2base=` dev
 * override, so the local test rigs still serve their own shards and photos.
 */
// Both lists are the ones declared in next.config.ts. The optimizer answers a
// width or a quality outside them with 400 — a broken photo, not a rounded
// request — so they have to be kept in step with that file.
const PHOTO_WIDTHS = [96, 160, 256, 384];
const PHOTO_QUALITY = 70;

// The renders, each named after the box it fills, measured at DPR 3 (the phone)
// and DPR 2 (the laptop) — whichever needs more pixels picks the width.
const PHOTO_W_PILL = 96;    // 24px home-page project face  -> 72 device px
// PHOTO_W_MEMBER (160) is retired: it was the ONE surface still asking for a
// width of its own, and it was the one the owner watched load a face the
// yearbook had already fetched. The project card's team avatars use
// PHOTO_W_FACE now. Don't reintroduce a per-box width here — see the note at
// the .pd-member-av markup.
//
// The projects GRID's 24px team pill followed it on 2026-08-12. A pill only
// needs 96px, so this looks like a waste — it isn't, because
// prefetchStudentPhotos() runs after every data load whatever section you are
// on, and it pulls the whole cohort at PHOTO_W_FACE. So the 96px pill render
// was never a saving: it was a SECOND file for a face the page was already
// fetching at 384. Asking for the same url costs no bytes at all, and the pill
// paints from cache the moment its card scrolls in.

// ── ONE render for a student's own face ────────────────────────────────────
// The yearbook card (70px on a phone, 120 on a laptop), the quick card's 250px
// portrait and the profile header's 140px avatar are the SAME PERSON'S PHOTO,
// so they are one url. Giving each the width its own box wanted — 256, 640,
// 384 — was tried on 2026-08-12 and is exactly wrong: three urls is three
// downloads, so a face you had already watched load in the grid loaded AGAIN
// when you opened the card, and a THIRD time on the profile behind it. Cheaper
// per request, worse at the only moment anyone notices.
//
// 384 is the one width, chosen as the largest box's real need on the laptop and
// a deliberate 2x under it on a DPR-3 phone's modal — a portrait a shade soft
// for the second it is open beats a portrait that isn't there yet. Everything
// downstream follows for free: warmFirstScreenPhotos and prefetchStudentPhotos
// fill the same cache entry the card, the modal and the profile all read, so
// after the yearbook has painted, opening either costs no request at all.
const PHOTO_W_FACE = 384;

function sizedPhotoUrl(v, w) {
  const url = r2PhotoUrl(v);
  if (!url || !/^https:\/\/[^/]+\.r2\.dev\//i.test(url)) return url;
  const width = PHOTO_WIDTHS.includes(w) ? w : 256;
  return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=${PHOTO_QUALITY}`;
}
window.sizedPhotoUrl = sizedPhotoUrl;

// Normalise a record's image fields in place. Idempotent, so it can run on
// every payload, after every enrichment, and after a photo edit.
function patchRecordPhotos(rec) {
  if (!rec) return rec;
  if (rec.photo) rec.photo = r2PhotoUrl(rec.photo);
  if (rec.cover) rec.cover = r2PhotoUrl(rec.cover);
  const team = Array.isArray(rec.team) ? rec.team : rec.team ? Object.values(rec.team) : null;
  if (team) team.forEach((m) => { if (m && m.photo) m.photo = r2PhotoUrl(m.photo); });
  return rec;
}
window.patchRecordPhotos = patchRecordPhotos;
window.r2PhotoUrl = r2PhotoUrl;

// The students/{id} a project team entry points at. Firestore + the R2 shard
// cards call it `studentId` (lib/schema.ts ProjectTeamMember); RTDB-era records
// called it `key`. Read both, everywhere — a team entry that resolves to nobody
// silently drops the project off that person's profile and unlinks them from
// their own team.
function memberStudentId(m) {
  return (m && (m.studentId || m.key)) || "";
}
window.memberStudentId = memberStudentId;

// A project team entry -> the yearbook record it belongs to. Stable
// identifiers only — studentId, then uid. No name fallback: this faculty has
// three Abdallahs, and a name match would silently resolve to whichever one
// STUDENTS happens to list first. A team entry with neither (corrupt/legacy
// data) resolves to null and the tile renders with initials only, which is
// the correct degraded state — showing the wrong person's card is worse than
// showing no card.
function resolveTeamMemberRecord(m) {
  if (!m) return null;
  const students = STUDENTS || [];
  const sid = memberStudentId(m);
  return (sid && students.find((s) => s._key === sid)) ||
    (m.uid && students.find((s) => s.ownerUid === m.uid)) || null;
}
window.resolveTeamMemberRecord = resolveTeamMemberRecord;

async function loadDrivePhotos() {
  // Patch every student's + project team member's image fields with the R2 base
  // URL, so the renderers never have to know which form they were handed.
  STUDENTS.forEach(patchRecordPhotos);
  (GRADUATION_PROJECTS || []).forEach(patchRecordPhotos);
}

/**
 * Pre-loads student photos in small batches during idle time while the user
 * is browsing other pages, so images are already cached when they open the Yearbook.
 *
 * Batching (10 images per idle slot) prevents the ~3 GB RAM spike caused by
 * decoding all images simultaneously. The IntersectionObserver in renderYearbook()
 * acts as a safety net for any cards that become visible before their batch runs.
 */
// ── The first screen's photos, decoded before anything is shown ─────────────
// Held by strong reference so the decoded bitmaps survive until the cards that
// need them exist; the card builder reads this map and, for a photo already in
// it, paints the <img> straight away instead of showing coloured initials and
// swapping a frame later. That swap was the last visible flicker: the
// IntersectionObserver can only fire AFTER the grid has painted once, so even a
// fully cached photo cost one frame of initials on every single load.
const _warmPhotos = new Map(); // absolute url -> HTMLImageElement (decoded)

function warmedPhoto(url) {
  const img = _warmPhotos.get(url);
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

// Hand the DECODED element itself to the card, and restock the map behind it.
//
// A fresh <img> pointed at the same URL is `complete === false` for one more
// frame even when the bytes are already cached, so the card would paint an
// empty photo box and fill it a frame later — the very flicker being removed.
// Only an element that has already loaded paints on the frame it is inserted.
// The replacement put back in the map loads from the browser cache, so a later
// re-render (a filter change, a campus switch) has one ready to adopt too.
function adoptWarmedPhoto(url) {
  const img = warmedPhoto(url);
  if (!img) return null;
  const spare = new Image();
  spare.decoding = "async";
  spare.src = url;
  _warmPhotos.set(url, spare);
  return img;
}

// How many cards can plausibly be on screen at once. Read off the grid's real
// column count, so a phone waits for a phone's worth of images and not a
// desktop's — the whole point is that the wait is short.
function firstScreenCardCount() {
  const grid = document.getElementById("studentsGrid");
  let cols = 4;
  if (grid) {
    const tpl = getComputedStyle(grid).gridTemplateColumns;
    // "none" while the section is still hidden — fall back to the desktop count.
    if (tpl && tpl !== "none") cols = tpl.split(" ").filter(Boolean).length;
  }
  const rows = Math.ceil(window.innerHeight / 340) + 1;
  return Math.max(4, Math.min(cols * rows, 24));
}

// Decode (not merely fetch) the photos the first paint will need. decode()
// resolves only when the image can be painted without blocking — the guarantee
// a plain `new Image().src = …` does not give.
function warmFirstScreenPhotos() {
  const urls = [];
  // Warm the EXACT url the card builder will ask for, thumbnail width and all —
  // `adoptWarmedPhoto` looks the map up by url, so warming the full-size
  // original would decode a second copy of every face and still hand the card
  // nothing to adopt.
  const push = (v, w) => {
    const url = sizedPhotoUrl(v, w);
    if (url && !urls.includes(url) && !_warmPhotos.has(url)) urls.push(url);
  };
  if (currentMode === "projects") {
    // The projects grid paints team pills, not student cards — warm those.
    // Fewer than the yearbook warms: a pill is a 30px circle, so the cost of
    // getting one a moment late is far smaller than the cost of the wait.
    // PHOTO_W_FACE, because that is the url the pill now asks for — warming a
    // width nothing renders is how this function fetched every face twice.
    campusProjects().slice(0, 3).forEach((p) => {
      const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
      team.forEach((m) => {
        const rec = (STUDENTS || []).find((s) =>
          (m.uid && s.ownerUid === m.uid) ||
          (memberStudentId(m) && s._key === memberStudentId(m)));
        if (rec && rec.photo) push(rec.photo, PHOTO_W_FACE);
      });
    });
  } else {
    campusStudents().slice(0, firstScreenCardCount()).forEach((s) => {
      if (s.photo) push(s.photo, PHOTO_W_FACE);
    });
  }
  if (!urls.length) return Promise.resolve();

  const jobs = urls.slice(0, 24).map((url) => {
    const img = new Image();
    img.decoding = "async";
    _warmPhotos.set(url, img);
    img.src = url;
    // A photo that 404s here is not an error: the card's own .jpg→.jpeg→.webp
    // retry chain takes over, exactly as before. We just don't wait for it.
    return (img.decode ? img.decode() : Promise.resolve()).catch(() => {});
  });
  // Never hold the page hostage to one slow image.
  return Promise.race([
    Promise.all(jobs),
    new Promise((res) => setTimeout(res, PHOTO_WARM_BUDGET_MS)),
  ]);
}

/**
 * Flip the site from its loading skeletons to real content — once, when there
 * is nothing left that would change what the user is looking at.
 *
 * Gated on three things: the data has settled, it is the data the NETWORK
 * returned (a cached payload can still be superseded, and repainting over it is
 * the reload flicker), and the first screen of photos has decoded. The deadline
 * exists so a dead connection still gets the cached yearbook.
 */
function maybeRevealGrids() {
  if (_gridsRevealed || _gridsRevealing) return;
  if (!_dataSettled) return;
  if (!_liveDataLanded && !_revealDeadlineHit) return;
  _gridsRevealing = true;
  warmFirstScreenPhotos().then(() => {
    _gridsRevealing = false;
    _gridsRevealed = true;
    // Lift the skeletons out of both grids BEFORE the render wipes them, and
    // put them back as an overlay after, so the loading state dissolves over
    // the cards instead of being cut away a frame ahead of them.
    const veils = [liftSkeletons("studentsGrid"), liftSkeletons("projectsGrid")];
    // Re-derived from the CURRENT model rather than replayed from whatever list
    // was in flight when the gate closed, so the one paint is the latest truth.
    if (typeof applyFilters === "function") applyFilters(true);
    if (typeof renderProjects === "function") renderProjects(true);
    if (typeof renderCampusTabs === "function") renderCampusTabs();
    // Home is on the same gate: its stat tiles hold a placeholder until here,
    // and this is the moment they have a real number to count up to.
    if (currentMode === "home" && typeof renderHomeStats === "function") renderHomeStats();
    veils.forEach(dissolveVeil);
  });
}

// ── The handoff from skeletons to cards ─────────────────────────────────────
// Detach the loading placeholders (so the render that follows can wipe the grid
// freely) and hand back an overlay holding them, laid out on a copy of the
// grid's own tracks so every placeholder stays exactly where it was.
// Both halves carry `:scope >` — a bare ".project-skeleton" after the comma
// would be a descendant match, not a child one.
const SKELETON_SEL = ":scope > .skeleton-card, :scope > .project-skeleton";
// A grid holds its cards and, for the quarter-second the loading state takes to
// dissolve, the overlay too. Every "is this grid already the right one?" guard
// counts cards, so it has to count past the overlay — otherwise a payload
// landing inside that window sees a length mismatch and rebuilds a grid that
// was already correct, which is the rebuild flicker the guards exist to stop.
const gridCardCount = (grid) =>
  grid.children.length - (grid.querySelector(":scope > .skeleton-veil") ? 1 : 0);
function liftSkeletons(gridId) {
  const grid = document.getElementById(gridId);
  if (!grid) return null;
  const skels = Array.from(grid.querySelectorAll(SKELETON_SEL));
  if (!skels.length) return null;
  // Nothing to dissolve over if the grid isn't the section on screen — the
  // hidden one just drops its skeletons and renders.
  const cs = getComputedStyle(grid);
  if (cs.display === "none" || !grid.offsetParent) {
    skels.forEach((n) => n.remove());
    return null;
  }
  const veil = document.createElement("div");
  veil.className = "skeleton-veil";
  veil.setAttribute("aria-hidden", "true");
  veil.style.gridTemplateColumns = cs.gridTemplateColumns;
  veil.style.gap = cs.gap;
  skels.forEach((n) => veil.appendChild(n));
  return { grid, veil };
}

function dissolveVeil(entry) {
  if (!entry) return;
  const { grid, veil } = entry;
  grid.appendChild(veil);
  // The veil carries its own `animation: veilOut … both`, so it starts opaque
  // and ends invisible on its own; all that's left is to take it out of the DOM
  // — on the animation's own event, with a timer as the backstop for the tab
  // being hidden (a background tab never fires animationend).
  const drop = () => veil.remove();
  veil.addEventListener("animationend", drop, { once: true });
  setTimeout(drop, 600);
}

function prefetchStudentPhotos() {
  const BATCH_SIZE = 10;
  // THE url for a face (PHOTO_W_FACE) — the one the card, the quick card and
  // the profile header all read. That is what makes this function worth having:
  // once the yearbook has settled, every face on the site is already here, and
  // opening anything costs no request.
  //
  // It predates sizedPhotoUrl() and kept asking for the full-size file long
  // after every grid had moved to thumbnails — so a yearbook visit quietly
  // pulled 2.4 MB of 800x800 originals that nothing on the page ever displayed,
  // on top of the ~250 KB of thumbnails it did. On a phone those two were the
  // same pipe: the faces you were waiting for queued behind 40 files you would
  // never see. Measured on the live site at Fast 4G: 2460 KB of raw originals,
  // against 249 KB of the sized renders the cards actually paint.
  const seen = new Set();
  const photos = [];
  STUDENTS.forEach((s) => {
    if (!s.photo) return;
    const url = sizedPhotoUrl(s.photo, PHOTO_W_FACE);
    // Already decoded by warmFirstScreenPhotos, or already queued here.
    if (!url || seen.has(url) || _warmPhotos.has(url)) return;
    seen.add(url);
    photos.push(url);
  });
  if (!photos.length) return;
  let batchIndex = 0;

  function loadBatch() {
    if (batchIndex >= photos.length) return; // all done
    const batch = photos.slice(batchIndex, batchIndex + BATCH_SIZE);
    batchIndex += BATCH_SIZE;
    batch.forEach((src) => {
      const img = new Image();
      img.decoding = "async";
      // Kept in _warmPhotos, not dropped on the floor. An <img> that goes out
      // of scope leaves its BYTES in the http cache but not its bitmap, and a
      // fresh element pointed at cached bytes is still `complete === false` for
      // one frame — which is one frame of coloured initials every time a card
      // or a quick card is opened. Held here, the card adopts the decoded
      // element (adoptWarmedPhoto) and the quick card paints on the frame it
      // opens. At 384px that is ~0.6 MB of bitmap per face, so a 37-student
      // cohort is ~20 MB — the reason this width is not larger.
      _warmPhotos.set(src, img);
      img.src = src;
    });
    // Schedule next batch during next idle window (generous timeout so it
    // never competes with user interactions)
    if (batchIndex < photos.length) {
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(loadBatch, { timeout: 8000 });
      } else {
        setTimeout(loadBatch, 2000);
      }
    }
  }

  // Start first batch after a short delay so the initial page render finishes first
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(loadBatch, { timeout: 5000 });
  } else {
    setTimeout(loadBatch, 3000);
  }
}

// ===== Yearbook =====
// First letter of the first two words — "Tasneem Muhammad" → "TM". Arabic
// names go through the same path (the script has no case, so toUpperCase is a
// no-op on them), and a one-word name yields a single letter rather than a
// stray undefined. Empty input has no initial to show; callers fall back to
// the person icon rather than printing a placeholder character.
function getInitials(name) {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/* ── Avatar colours ──────────────────────────────────────────────────────
 * Most accounts never set `color` — it is written by the profile editor and
 * nothing fills it in at signup — so every photo-less card fell back to an
 * empty background and drew as a bare ring with initials floating in it. All
 * of them looked identical, which is the opposite of what an avatar is for.
 *
 * So: derive one deterministically from the record's own id. Same person,
 * same colour, on every device and every visit — no storage, no migration,
 * and an account that later sets a real `color` still wins. Hashing the id
 * (not the name) keeps two people called Ahmed apart.
 *
 * The palette is picked to sit on the site's near-black panels: mid-weight,
 * saturated, all carrying white initials at AA contrast. No greys — a grey
 * avatar reads as "disabled".
 */
const AVATAR_GRADIENTS = [
  "linear-gradient(135deg,#0ea5e9,#2563eb)", // sky → blue
  "linear-gradient(135deg,#06b6d4,#0d9488)", // cyan → teal
  "linear-gradient(135deg,#8b5cf6,#6366f1)", // violet → indigo
  "linear-gradient(135deg,#ec4899,#a855f7)", // pink → purple
  "linear-gradient(135deg,#f97316,#e11d48)", // orange → rose
  "linear-gradient(135deg,#10b981,#059669)", // emerald
  "linear-gradient(135deg,#f59e0b,#d97706)", // amber
  "linear-gradient(135deg,#3b82f6,#1e40af)", // blue → deep blue
  "linear-gradient(135deg,#14b8a6,#0891b2)", // teal → cyan
  "linear-gradient(135deg,#a855f7,#7c3aed)", // purple
  "linear-gradient(135deg,#ef4444,#b91c1c)", // red
  "linear-gradient(135deg,#22c55e,#15803d)", // green
];

// FNV-1a — small, stable, and (unlike a sum of char codes) it doesn't hand
// anagrams or near-identical ids the same bucket.
function avatarHash(seed) {
  let h = 0x811c9dc5;
  const s = String(seed || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The background for a record's initials avatar: whatever the account chose,
 * otherwise its own stable colour. Accepts a student/member/project record or
 * a bare id string. */
function avatarColor(record) {
  if (record && typeof record === "object") {
    const chosen = String(record.color || "").trim();
    if (chosen) return chosen;
    return AVATAR_GRADIENTS[avatarHash(record._key || record.id || record.studentId || record.name) % AVATAR_GRADIENTS.length];
  }
  return AVATAR_GRADIENTS[avatarHash(record) % AVATAR_GRADIENTS.length];
}
window.avatarColor = avatarColor;

// Social values are author input stored in the DB and rendered into hrefs for
// every visitor, so they must come out as real http(s) URLs or not at all —
// a stored `javascript:` (or a quote that breaks out of the attribute) must
// never survive to the DOM. Returns "" for anything that isn't http(s).
function safeExternalUrl(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch (_) {
    return "";
  }
}

// DECLARATION ORDER IS DISPLAY ORDER — socialEntriesFor() sorts by it, so this
// list is the one place the contact row's order is decided. It has to be
// decided somewhere: the row used to inherit whatever key order the payload
// happened to have, and a student's card, their quick card and their profile
// are painted from two DIFFERENT payloads (the R2 shard first, the Firestore
// doc on the profile top-up). Same person, three orders, and the profile's row
// visibly re-shuffled a beat after it painted.
const SOCIAL_CONFIG = {
  facebook: {
    icon: "icons/facebook.svg",
    title: "Facebook",
    buildUrl: safeExternalUrl,
  },
  whatsapp: {
    // The svg, like every other mark here. This was the one PNG in the set: a
    // 512 x 512 RGBA file, 28 KB and a megabyte of decoded bitmap, drawn into a
    // 14px circle on a phone card — the largest single icon the yearbook loaded,
    // for the smallest thing on it.
    icon: "icons/whatsapp.svg",
    title: "WhatsApp",
    buildUrl: (v) => `https://wa.me/${String(v).replace(/\D/g, "")}`,
  },
  linkedin: {
    icon: "icons/linkedin.svg",
    title: "LinkedIn",
    buildUrl: safeExternalUrl,
  },
  github: { icon: "icons/github.svg", title: "GitHub", buildUrl: safeExternalUrl },
  instagram: {
    icon: "icons/instagram.svg",
    title: "Instagram",
    buildUrl: safeExternalUrl,
  },
  email: {
    icon: "icons/email.svg",
    title: "Email",
    // mailto's scheme is fixed here; esc() at the emit site handles quoting.
    buildUrl: (v) => `mailto:${v}`,
  },
  // Neither of these is a profile field — see PERSONAL_LINKS below. Nothing a
  // student types can produce these buttons; they only ever come from that
  // table. Last on purpose: they're the odd ones out, so they sit after the
  // contact methods everyone has.
  youtube: { icon: "icons/youtube.svg", title: "YouTube", buildUrl: safeExternalUrl },
  blog: { icon: "icons/blog.svg", title: "Blog", buildUrl: safeExternalUrl },
};

// Platform keys in display order — see SOCIAL_CONFIG above.
const SOCIAL_ORDER = Object.keys(SOCIAL_CONFIG);

// The site's deliberate person-specific exceptions: a link one particular
// person publishes and nobody else here does — the maintainer's blog, Mahmoud
// Karem's teaching channel. Keeping them here rather than in the `social`
// schema is the whole point: neither `blog` nor `youtube` is a profile field,
// so each stays a hand-written entry for one person instead of an input
// everyone has to be offered and told to leave blank.
//
// Keyed by lowercased full name, the same identity the yearbook's PINNED sort
// already matches on (renderYearbook's sort) — the card shard carries no
// account uid, and a handle can be renamed.
const PERSONAL_LINKS = {
  "abdallah shehawey": { blog: "https://shehaweyblog.vercel.app/" },
  // Query string dropped: `?si=` is YouTube's share-attribution token, which
  // would follow every visitor from every card.
  "mahmoud karem": { youtube: "https://www.youtube.com/@learnplusplus-mahmoudkarem" },
};

// Every contact button a card should paint, ALWAYS in SOCIAL_ORDER: the
// student's own `social` links plus anything PERSONAL_LINKS adds for that
// person. Used by all three places that render the row (grid card, quick card,
// full profile), so one person's buttons sit in the same order everywhere and
// stay put when the profile's Firestore top-up lands on top of the shard.
// Unknown keys (a platform added to the data before this file learns about it)
// sort to the end rather than to index -1, i.e. in front of everything.
function socialEntriesFor(student) {
  const extra = PERSONAL_LINKS[String((student && student.name) || "").trim().toLowerCase()];
  const rank = (k) => {
    const i = SOCIAL_ORDER.indexOf(k);
    return i === -1 ? SOCIAL_ORDER.length : i;
  };
  return Object.entries(Object.assign({}, (student && student.social) || {}, extra || {}))
    .sort((a, b) => rank(a[0]) - rank(b[0]));
}

// True when the current URL path matches a transient overlay route. These
// aren't real sections; they sit on top of one and are driven by their
// open/close funcs:
//   "student"      → /student            (quick card)
//   "profile"      → /profile/<id>       (full profile)
//   "profile-edit" → /profile/<id>/edit  (edit page)
//   "project"      → /project/<key>      (project detail card)
function _isOverlayPath(name) {
  const seg = location.pathname.replace(/^\/+|\/+$/g, "");
  if (name === "student") return seg === "student";
  if (name === "profile") return /^profile\/[^/]+$/.test(seg);
  if (name === "profile-edit") return /^profile\/[^/]+\/edit$/.test(seg);
  if (name === "project") return /^project\/[^/]+$/.test(seg);
  return seg === name;
}

// Pull the <id> out of /profile/<id> or /profile/<id>/edit.
function profileIdFromPath(pathname = location.pathname) {
  const m = pathname.replace(/^\/+|\/+$/g, "").match(/^profile\/([^/]+)(?:\/edit)?$/);
  return m ? decodeURIComponent(m[1]) : null;
}

// Scroll position of the underlying section, saved when an overlay (quick card
// / full profile) opens so we can land back on the SAME card after closing,
// instead of being thrown to the top of the grid.
let _overlayReturnScroll = null;

// Re-apply a saved scroll position across several frames. A freshly re-rendered
// grid grows as its lazy images decode, so a single scrollTo lands short. We
// re-assert the target until the page is tall enough for it (or we give up after
// ~700ms), which keeps "Back from a profile" on the exact same card. Cancels on
// any user scroll/touch so we never fight the user.
function _restoreScrollRobust(target) {
  if (target == null) return;
  let cancelled = false;
  const stop = () => { cancelled = true; cleanup(); };
  const cleanup = () => {
    window.removeEventListener("wheel", stop, { passive: true });
    window.removeEventListener("touchmove", stop, { passive: true });
    window.removeEventListener("keydown", stop);
  };
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("touchmove", stop, { passive: true });
  window.addEventListener("keydown", stop);

  const start = performance.now();
  const tick = () => {
    if (cancelled) return;
    // Instant for the same reason as switchMode's: re-asserting a target every
    // frame against an animated scroll never lands.
    window.scrollTo({ top: target, left: 0, behavior: "instant" });
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const reached = Math.abs(window.scrollY - target) <= 2 || target > maxScroll + 2;
    if (reached || performance.now() - start > 700) { cleanup(); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Every full-screen card on this site is frosted glass, and a backdrop-filter is
// only cheap while its backdrop holds still: the moment anything behind it moves,
// the browser re-blurs the whole viewport again. The background orbs drift on an
// infinite animation, so a card sitting on top of them was paying for a
// full-viewport re-blur on every frame it stayed open — measurably ~30fps on a
// phone, for as long as the card was up.
//
// Marking the body while a card is open lets CSS park the orbs (body.overlay-open
// .orb) so the backdrop becomes static and the blur is rasterized once. The
// reader flag additionally drops the project overlay's own blur while the
// description reader covers it — two stacked full-screen blurs, one of which
// nobody can see.
//
// Read from the DOM rather than counted, so a card that leaves by any of its
// several exits (×, backdrop, Escape, Back, teardown-on-navigation) can never
// strand the page in the frozen state.
function syncOverlayBackdrop() {
  const pm = document.getElementById("photoModal");
  const cardOpen =
    !!document.querySelector(".proj-detail-overlay, .pd-reader-overlay") ||
    !!(pm && pm.style.display === "flex");
  document.body.classList.toggle("overlay-open", cardOpen);
  document.body.classList.toggle("reader-open", !!document.querySelector(".pd-reader-overlay"));
}
window.syncOverlayBackdrop = syncOverlayBackdrop;

// Marks the student card as "done animating in" (.is-settled), which is when its
// inner frosted layer goes on. A backdrop-filter is cheap at rest and ruinous in
// motion — Chromium re-blurs everything behind it on every frame it moves — and
// .photo-modal-content scales from 0.9 as it opens. So it animates in bare and
// puts the glass on afterwards. `ms` tracks the card's own transition duration.
//
// Only the student card needs this. The project card and the description reader
// solve the same problem by not moving at all on a phone (mobile_perf.css) and
// by carrying no panel-level blur of their own (style.css).
//
// Returns a canceller, because the card can leave before it ever settles — and
// it must be cancelled on the way out, since the exit animation moves the panel
// again and the element is reused for the next card.
function settleGlass(el, ms) {
  const t = setTimeout(() => {
    if (el.isConnected) el.classList.add("is-settled");
  }, ms);
  return () => { clearTimeout(t); el.classList.remove("is-settled"); };
}

function openPhotoModal(student) {
  let modal = document.getElementById("photoModal");

  if (!modal) {
    modal = document.createElement("div");
    modal.id = "photoModal";
    modal.className = "photo-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Student details");

    modal.closeModal = (fromPopState = false) => {
      // Take the glass off first: the card scales back down on the way out, and
      // this element is reused for the NEXT card, which must start plain again.
      if (modal._unsettle) { modal._unsettle(); modal._unsettle = null; }
      modal.classList.remove("active");
      setTimeout(() => {
        modal.style.display = "none";
        // Only now is the card really gone — let the background move again.
        syncOverlayBackdrop();
      }, 300);
      if (!fromPopState && _isOverlayPath("student")) {
        history.back();
      }
    };

    modal.addEventListener("click", (e) => {
      // classList, not className ===: the exact-string test broke the moment
      // the × carried a second class, and it is now nested inside the card
      // rather than being a direct child of this overlay.
      if (e.target === modal || e.target.classList.contains("photo-modal-close")) {
        modal.closeModal();
      }
    });

    // Keyboard activation of the close button (Enter / Space)
    modal.addEventListener("keydown", (e) => {
      if (
        (e.key === "Enter" || e.key === " ") &&
        e.target.classList.contains("photo-modal-close")
      ) {
        e.preventDefault();
        modal.closeModal();
      }
    });

    // Close on Escape key
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.style.display === "flex") {
        modal.closeModal();
      }
    });

    // Handle hardware back button
    window.addEventListener("popstate", (e) => {
      if (modal.style.display === "flex" && !_isOverlayPath("student")) {
        modal.closeModal(true);
      }
    });

    document.body.appendChild(modal);
  }

  const isAvatar = !student.photo;

  // Escape every user-authored field before it lands in innerHTML below. Names,
  // tracks, departments etc. are entered by students, so they could contain
  // "<", ">" or quotes — without this they'd be a stored-XSS vector.
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // CSS colours are validated separately: only allow a safe subset (hex,
  // rgb/rgba, hsl, named colours, gradients) so style="" can't be broken out of.
  const safeColor = (c) => (/^[#a-z0-9 ,.()%-]*$/i.test(String(c || "")) ? String(c || "") : "");

  // ── Generate Tracks HTML ──
  let tracksHtml = "";
  const tracks = student.tracks || [];
  if (tracks.length) {
    const badges = tracks
      .map((t) => `<span class="student-track">${esc(t)}</span>`)
      .join("");
    tracksHtml = `<div class="student-track-container">${badges}</div>`;
  }

  // ── Institution meta (university · department · class year) ──
  // Bits are individually escaped because the department is an <abbr>.
  let metaHtml = "";
  const metaBits = [
    esc(student.university || "Al-Azhar University"),
    deptAbbrHtml(student.department),
    student.classYear ? esc(`Class of ${student.classYear}`) : "",
  ].filter(Boolean);
  if (metaBits.length) metaHtml = `<p class="modal-meta">${metaBits.join(" · ")}</p>`;

  // Skills are NOT shown in the quick card modal — they live on the full profile.
  const skillsHtml = "";

  // ── Team Leader Badge HTML ──
  const leaderBadgeHtml = student.teamLeader
    ? `<div class="modal-leader-badge">
               <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
               Team Leader
           </div>`
    : "";

  // ── Generate Social Buttons HTML ──
  let socialHtml = "";
  {
    const btns = socialEntriesFor(student)
      .map(([platform, value]) => {
        if (!value) return "";
        const cfg = SOCIAL_CONFIG[platform];
        if (!cfg) return "";
        const href = cfg.buildUrl(value);
        if (!href) return ""; // value didn't normalise to a real URL — drop the button
        return `
                <a class="social-btn social-${esc(platform)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(cfg.title)}">
                    <img src="${esc(cfg.icon)}" alt="${esc(cfg.title)}" class="social-icon" />
                </a>
            `;
      })
      .join("");
    if (btns) {
      socialHtml = `<div class="social-links">${btns}</div>`;
    }
  }

  // Build the photo element with retry logic if needed
  let photoHtml;
  const initialsEsc = esc(getInitials(student.name));
  const colorEsc = safeColor(avatarColor(student));
  if (isAvatar) {
    photoHtml = `<div class="photo-modal-avatar" style="background: ${colorEsc}">${initialsEsc}</div>`;
  } else {
    photoHtml = `<div class="photo-modal-avatar" style="background: ${colorEsc}" id="_modalAvatarFallback">${initialsEsc}</div>
      <img id="_modalPhotoImg" alt="${esc(student.name)}" style="display:none" />`;
  }

  modal.setAttribute("aria-label", `${student.name} — details`);
  // The × lives INSIDE the card, in its corner — the same place the project
  // detail card puts it (.pd-close). It used to be a child of the full-screen
  // overlay, so it sat in the corner of the VIEWPORT: on a laptop that is a
  // long way from the card it closes, and on a phone it reads as belonging to
  // the page behind rather than to the card on top.
  modal.innerHTML = `
        <div class="photo-modal-content">
            <span class="photo-modal-close" role="button" tabindex="0" aria-label="Close">&times;</span>
            ${photoHtml}
            <h3>${esc(student.name)}</h3>
            ${leaderBadgeHtml}
            ${metaHtml}
            ${tracksHtml}
            ${skillsHtml}
            ${socialHtml}
            <button type="button" class="modal-view-profile" id="_modalViewProfile">View full profile →</button>
        </div>
    `;
  // "View full profile" → close this quick modal, open the full profile page.
  const vpBtn = modal.querySelector("#_modalViewProfile");
  if (vpBtn) vpBtn.addEventListener("click", () => {
    // Close the quick modal WITHOUT triggering its own history.back() — we
    // replace the lingering #student entry with #profile inside openFullProfile.
    modal.closeModal(true);
    if (typeof openFullProfile === "function") openFullProfile(student);
  });

  // Retry logic for modal image
  if (!isAvatar) {
    const modalImg = modal.querySelector("#_modalPhotoImg");
    const modalAv = modal.querySelector("#_modalAvatarFallback");
    let modalRetry = 0;
    const MAX_MODAL_RETRIES = 3;
    const MODAL_DELAYS = [2000, 4000, 8000];

    function tryModalLoad() {
      // Munge the extension FIRST and size afterwards — the same order the
      // yearbook card's retry chain uses, and for the same reason: the chain
      // exists for legacy keys whose real extension isn't the one on record,
      // and the optimizer has to be pointed at whichever one turns out to exist.
      let url = r2PhotoUrl(student.photo);
      if (modalRetry === 1) {
        url = url.replace(/\.jpg$/i, '.jpeg'); // Try .jpeg on first retry
      } else if (modalRetry === 2) {
        url = url.replace(/\.jpg$/i, '.webp'); // Try .webp on second retry
      } else if (modalRetry > 2) {
        const sep = url.includes("?") ? "&" : "?";
        url = url.replace(/\.jpg$/i, '.webp') + sep + "_r=" + modalRetry;
      }
      // Attach handlers BEFORE setting src — prevents race with cached images firing onload immediately
      modalImg.onload = () => {
        modalImg.style.display = "";
        if (modalAv) modalAv.style.display = "none";
      };
      modalImg.onerror = () => {
        // Last resort before giving up on a face: the bucket original,
        // unoptimized — the same escape hatch the card keeps.
        if (modalRetry >= MAX_MODAL_RETRIES && !modalImg._triedRaw) {
          modalImg._triedRaw = true;
          modalImg.src = r2PhotoUrl(student.photo);
          return;
        }
        if (modalRetry < MAX_MODAL_RETRIES && modal.style.display === "flex") {
          setTimeout(() => {
            modalRetry++;
            tryModalLoad();
          }, MODAL_DELAYS[modalRetry] || 8000);
        }
      };
      // The SAME url the card behind this modal is already showing (see
      // PHOTO_W_FACE) — so on a face the yearbook has painted, this is a cache
      // hit and the portrait is simply there. It used to fetch the ORIGINAL,
      // 150-200 KB and an 800x800 bitmap to decode, which is what made tapping
      // a face feel like the card stuck before it opened.
      const sized = sizedPhotoUrl(url, PHOTO_W_FACE);
      modalImg.src = sized; // set src last — handlers already in place
      // Already decoded (the grid warmed it): show it on THIS frame instead of
      // waiting for onload. A fresh <img> is `complete === false` for one more
      // frame even when the bytes are in memory, and that frame is a full-size
      // ring of coloured initials flashing before the face — the same reason
      // adoptWarmedPhoto() exists for the cards.
      if (modalImg.complete && modalImg.naturalWidth > 0) modalImg.onload();
    }
    tryModalLoad();
  }

  modal.style.display = "flex";
  // Freeze the background BEFORE the fade-in starts, so the very first frame of
  // the animation already has a static backdrop to blur.
  syncOverlayBackdrop();
  // Trigger reflow for animation
  void modal.offsetWidth;
  modal.classList.add("active");
  // .photo-modal-content's transform transition is 0.3s.
  if (modal._unsettle) modal._unsettle();
  modal._unsettle = settleGlass(modal, 340);

  // Add state to browser history for mobile back button. The entry records
  // everything needed to REBUILD this exact spot when Back/Forward lands ON it
  // (e.g. Back from the full profile the card led to):
  //   mode        → the base SECTION under the card. pathToMode can't know it
  //                 (/student is ambiguous), and it's never "profile" — a base
  //                 must be a real section Back can land on.
  //   student     → this card's student, so the card itself re-opens.
  //   baseProfile → the full profile the card was opened from, if any.
  //   baseProject → the project detail card underneath, if any.
  if (!_isOverlayPath("student")) {
    const onProfile = _isOverlayPath("profile") || _isOverlayPath("profile-edit");
    const base = onProfile ? _fpReturnMode : currentMode;
    const entry = { overlay: "student", mode: base, student: studentKey(student) };
    if (onProfile && _openProfileStudent) entry.baseProfile = profileId(_openProfileStudent);
    const projSeg = location.pathname.replace(/^\/+|\/+$/g, "").match(/^project\/([^/]+)$/);
    if (projSeg) entry.baseProject = decodeURIComponent(projSeg[1]);
    // Remember where the user was in the grid so closing returns to the same
    // card rather than scrolling back to the very first one.
    if (!onProfile) _overlayReturnScroll = window.scrollY;
    history.pushState(entry, "", "/student");
  }
}

// ===== Contact / complaint modal =====
function openContactModal() {
  const modal = document.getElementById("contactModal");
  if (!modal) return;
  modal.style.display = "flex";
  const status = document.getElementById("cfStatus");
  if (status) { status.style.display = "none"; status.textContent = ""; }
  // Focus the FIRST field, not the message box. Landing the caret in the
  // textarea skipped the two fields above it — people typed the message, sent
  // it, and we got a complaint with nobody to answer. Focus follows the reading
  // order: name → email → message.
  const first = document.getElementById("cfName");
  if (first) setTimeout(() => first.focus(), 50);
}
function closeContactModal() {
  const modal = document.getElementById("contactModal");
  if (modal) modal.style.display = "none";
}
function initContactForm() {
  const modal = document.getElementById("contactModal");
  const form = document.getElementById("contactForm");
  const closeBtn = document.getElementById("contactClose");
  if (!modal || !form) return;
  closeBtn?.addEventListener("click", closeContactModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeContactModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal.style.display === "flex") closeContactModal();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const status = document.getElementById("cfStatus");
    const btn = document.getElementById("cfSubmit");
    const message = document.getElementById("cfMessage").value.trim();
    if (!message) {
      if (status) { status.style.display = "block"; status.className = "contact-status err"; status.textContent = "Please write a message first."; }
      return;
    }
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      const res = await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "contact",
          name: document.getElementById("cfName").value.trim(),
          email: document.getElementById("cfEmail").value.trim(),
          message,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
      if (status) { status.style.display = "block"; status.className = "contact-status ok"; status.textContent = "Sent! We'll get back to you soon."; }
      form.reset();
      setTimeout(closeContactModal, 1600);
    } catch (err) {
      if (status) { status.style.display = "block"; status.className = "contact-status err"; status.textContent = "Couldn't send: " + err.message; }
    } finally {
      btn.disabled = false; btn.textContent = "Send message";
    }
  });
}

// ===== Full profile page (Facebook-style, About / Graduation Project tabs) =====
let _fpReturnMode = "yearbook";
// Set when a refresh landed on /profile but the student data isn't loaded yet;
// the next applyDbPayload() reopens that profile once the data arrives.
let _pendingProfileKey = null;
// The URL profile id awaiting data (deep link / refresh on /profile/<id>).
let _pendingProfileId = null;
// True when the deep link was /profile/<id>/edit — open the editor after the
// profile opens (owner only).
let _pendingEditAfterOpen = false;
// The URL project id awaiting data (deep link / refresh on /project/<id>).
let _pendingProjectId = null;
// The project whose detail card is currently on screen (null when none) — lets
// auth resolution and fresh data rebuild the open card in place.
let _openProjectDetail = null;

// The identity written into history/session entries so Back and a reload can
// put the same person's card back. Stable identifiers only — the Firestore
// doc id, then the owning uid. The old `name:<name>` fallback meant two
// unclaimed students sharing a name produced the SAME history key, so
// replaying one entry could restore the other person's card.
function studentKey(student) {
  if (!student) return "";
  if (student._key || student.id) return `id:${student._key || student.id}`;
  if (student.ownerUid) return `uid:${student.ownerUid}`;
  return "";
}
function findStudentByKey(key) {
  if (!key) return null;
  return (STUDENTS || []).find((s) => studentKey(s) && studentKey(s) === key) || null;
}

// ── URL-addressable profiles ──
// The profile is identified directly in the URL (/profile/<id>) so a refresh or
// a shared/deep link reconstructs it from the URL + Firebase — never from
// transient sessionStorage. The id is a human-readable name slug
// (e.g. "abdallah-shehawey"). When two people share a name we disambiguate by
// appending the short uid, but the bare slug still resolves to the first match.
function slugify(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[؀-ۿ]/g, "") // drop Arabic chars so the slug stays URL-clean
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// The id we put in the URL for a student.
//
// The handle comes FIRST because it is the one identifier the student chose,
// and a handle you cannot see in your own address bar is decoration: the whole
// point of "@ahmed-taha" is that the profile lives at /profile/ahmed-taha.
// It is safe to key a URL on because lib/students/username.server.ts reserves
// it transactionally (the handle IS a document id in `usernames`), so it
// addresses exactly one person — the same property `slug` has and a slugified
// name does not.
//
// `slug` stays as the fallback and, for anyone who has never renamed
// themselves, is identical to the handle anyway (scripts/backfill-usernames.ts
// seeded every handle FROM the slug). It is never rewritten when a handle
// changes, so links minted before the rename keep resolving — findStudentById
// still answers on it.
function profileId(student) {
  if (!student) return "";
  return student.username || student.slug || student._key || student.id || "";
}

// Resolve a URL id back to a student record — by stable identifier only.
//
// The stored `slug` is now guaranteed unique at write time (server-side, in
// lib/students/identity.server.ts computeUniqueSlug), so it is a safe lookup
// key. What is NOT safe, and is deliberately gone from here, is matching a
// slugified NAME: two students sharing a name produce the same slugified
// name, so those branches silently resolved a shared link to whichever of
// them STUDENTS happened to list first — and the other one's profile URL was
// unreachable. An id that matches nothing now returns null (the caller falls
// back to the yearbook), which is correct: showing the wrong student's
// profile is worse than showing none.
function findStudentById(id) {
  if (!id) return null;
  const students = STUDENTS || [];
  // 1) The opaque Firestore doc id — /profile/<docId> is the canonical form
  // the rewrite plan (§4.2) hands out.
  const byDocId = students.find((s) => s._key === id || s.id === id);
  if (byDocId) return byDocId;
  // 2) The student's chosen handle — the canonical id, so it is checked
  // BEFORE the slug. Whoever currently holds a handle owns that URL: a handle
  // is released the moment its owner renames off it
  // (lib/students/username.server.ts), so the next person to claim it must win
  // the address outright, not lose it to the previous owner's stale slug.
  const lower = String(id).toLowerCase();
  const byUsername = students.find((s) => s.username && s.username === lower);
  if (byUsername) return byUsername;
  // 3) The stored `slug`. It is written as a MIRROR of the handle now
  // (lib/students/identity.server.ts explains why the separately-derived one
  // was retired), so this normally answers exactly as branch 2 did — it is
  // here for a record saved before handles existed, which has a slug and no
  // username. It must never outlive a rename: that is what made a released
  // handle keep opening its old owner.
  const bySlug = students.find((s) => s.slug && s.slug === id);
  if (bySlug) return bySlug;
  // 4) "<slug>-<uidPrefix>" — legacy links that carry the uid tail.
  const m = id.match(/-([a-z0-9]{6})$/i);
  if (m) {
    const byUid = students.find((s) => s.ownerUid && s.ownerUid.slice(0, 6) === m[1]);
    if (byUid) return byUid;
  }
  return null;
}

// Build the canonical path for a student's profile / edit page.
function profilePath(student) { return `/profile/${profileId(student)}`; }
function profileEditPath(student) { return `/profile/${profileId(student)}/edit`; }

// Put the CANONICAL id in the address bar for the profile that's open.
//
// Every older identifier still resolves (doc id, the slug, a handle since
// renamed), which is what keeps shared links alive — but landing on one of
// them must not LEAVE it on screen, or someone who just renamed themselves
// still sees the old name in the URL and reasonably concludes the handle did
// nothing. replaceState, never push: this corrects the entry the user is
// standing on rather than adding one for Back to walk through.
function syncProfileUrlToCanonical() {
  if (currentMode !== "profile" || !_openProfileStudent) return;
  // Only ever rewrite a /profile/<id> path. A quick card opened ON TOP of a
  // profile parks the URL at /student, and that entry belongs to the card.
  const urlId = profileIdFromPath();
  if (!urlId) return;
  const want = profileId(_openProfileStudent);
  if (!want || urlId === want) return;
  // The id in the URL has to be another name for THIS person. If it resolves
  // to somebody else (or to nobody), rewriting it would quietly relabel the
  // page instead of correcting it.
  const named = findStudentById(urlId);
  if (!named || studentKey(named) !== studentKey(_openProfileStudent)) return;
  try {
    history.replaceState(
      Object.assign({}, history.state || {}, { mode: "profile" }),
      "",
      modeToPath("profile"),
    );
  } catch (_) {}
}

// Set while the profile page is showing "not found" for the id in the URL.
// Distinct from "no profile open" because the two want opposite URLs: a dead
// address stays on screen, an absent one falls back to the yearbook.
let _fpNotFoundId = null;

// Set while the profile page is standing on /profile/<id> with no record to
// draw yet — see showProfileLoading.
let _fpLoadingId = null;

/**
 * Put /profile/<id> back in the address bar and stand on it.
 *
 * Initial routing seeds the BASE section's path (/yearbook) before any data is
 * in, so by the time a profile can be shown the bar has already been rewritten.
 * Push in that case, so Back still has the section underneath to return to;
 * replace when we are already standing on the entry (a Back that landed here),
 * so no duplicate is added. Shared by the loading state and the 404 — both are
 * the profile page showing something other than a person, at that person's URL.
 */
function _standOnProfileUrl(id) {
  const want = `/profile/${id}`;
  try {
    let here = location.pathname;
    try { here = decodeURIComponent(here); } catch (_) {}
    if (here.replace(/\/+$/, "") === want) {
      history.replaceState({ mode: "profile" }, "", want);
    } else {
      history.pushState({ mode: "profile" }, "", want);
    }
  } catch (_) {}
}

/**
 * Show the profile page as a SKELETON for `id`, while the record is fetched.
 *
 * A deep link, a shared link or a refresh on /profile/<id> arrives before any
 * data does, and the page used to answer it by showing the YEARBOOK: initial
 * routing seeds the base section, paints its loading skeletons, reveals a full
 * grid of 31 cards a second later, and only then — when the payload finally
 * resolves the id — jumps to the profile. Asking for one person and being shown
 * everybody, briefly, is the flicker; it is also just the wrong answer to the
 * URL. The profile is what was asked for, so the profile is what holds the
 * screen, in the same loading language the grids use, until its record lands.
 *
 * Returns false when there is no profile markup to fill (a cached index.html
 * from before this existed), so the caller can leave the old behaviour alone.
 */
function showProfileLoading(id, opts = {}) {
  const page = document.getElementById("fullProfile");
  if (!page || !id) return false;
  if (_fpNotFoundId) clearProfileNotFound();
  _fpLoadingId = String(id);
  _openProfileStudent = null;
  page.classList.add("is-loading");
  page.style.display = "";
  document.body.classList.add("fp-open");
  if (typeof switchMode === "function") switchMode("profile", true);
  // A history replay is already standing on the right entry — correcting the
  // URL there would push a duplicate (and /profile/<id>/edit doesn't even match
  // the canonical path, so it would push every time).
  if (!opts.fromHistory) _standOnProfileUrl(_fpLoadingId);
  return true;
}

// Undo it. Called by whatever resolves the wait — a record to draw, a 404, or
// the visitor navigating away before either arrived.
function clearProfileLoading() {
  _fpLoadingId = null;
  const page = document.getElementById("fullProfile");
  if (page) page.classList.remove("is-loading");
}

// The parts of the profile page that describe a person. Hidden as a group when
// the address names nobody, so the 404 is the only thing on screen.
const _FP_PERSON_PARTS = ["fpCover", "fpTabs", "fpAbout", "fpProject"];

/**
 * Render the profile page as a 404 for `id`.
 *
 * The URL is deliberately left where it is. A dead profile link is a real
 * address that names nobody, and rewriting it to /yearbook — which is what
 * this used to do, with a toast — made it look like the link had worked and
 * simply landed somewhere else. It also destroyed the evidence: the person
 * who sent you the link could no longer be shown what you actually opened.
 */
function showProfileNotFound(id, opts = {}) {
  const page = document.getElementById("fullProfile");
  const missing = document.getElementById("fpMissing");
  if (page) clearProfileLoading();
  if (!page || !missing) {
    // Markup from an older cached index.html — say something rather than
    // leave a blank screen.
    if (typeof showToast === "function") showToast("That profile couldn't be found.");
    try { history.replaceState({ mode: "yearbook" }, "", "/yearbook"); } catch (_) {}
    return;
  }
  _openProfileStudent = null;
  _fpEditing = false;
  _fpNotFoundId = String(id || "");
  _FP_PERSON_PARTS.forEach((el) => { const n = document.getElementById(el); if (n) n.style.display = "none"; });
  const head = page.querySelector(".fp-header");
  if (head) head.style.display = "none";
  const body = document.getElementById("fpMissingBody");
  const title = page.querySelector(".fp-missing-title");
  if (body) {
    // Name the handle they tried. "@x isn't here" is checkable; "not found" on
    // its own leaves them wondering whether the site is broken.
    //
    // …unless we never got to look: `unreachable` means every fetch failed, and
    // telling someone their friend's profile doesn't exist when the truth is
    // that the network is down is a lie the page has no business telling. The
    // two cases look identical from here — an id that didn't resolve — and only
    // the caller knows which one it is.
    if (opts.unreachable) {
      body.textContent = "We couldn't reach the yearbook data, so this profile can't be loaded right now. Check your connection and refresh.";
    } else {
      body.textContent = _fpNotFoundId
        ? `Nobody on this site goes by @${_fpNotFoundId}. Handles are released when a student changes theirs, so a link shared under an old one stops working.`
        : "That link doesn't point to a profile on this site.";
    }
  }
  if (title) title.textContent = opts.unreachable ? "Couldn't load this profile" : "Profile not found";
  missing.style.display = "";
  page.style.display = "";
  document.body.classList.add("fp-open");
  if (typeof switchMode === "function") switchMode("profile", true);
  // The dead address stays on screen — see the doc comment.
  _standOnProfileUrl(_fpNotFoundId);
}

// Undo showProfileNotFound so the page can render a real person again.
function clearProfileNotFound() {
  _fpNotFoundId = null;
  const missing = document.getElementById("fpMissing");
  if (missing) missing.style.display = "none";
  _FP_PERSON_PARTS.forEach((el) => { const n = document.getElementById(el); if (n) n.style.display = ""; });
  const head = document.querySelector("#fullProfile .fp-header");
  if (head) head.style.display = "";
}

// The student record currently rendered in the full-profile page. Kept so we
// can re-render it in place when auth resolves (owner's Edit button) without
// touching the history stack.
let _openProfileStudent = null;
// Whether the open profile is in inline-edit mode (drives /profile/<id>/edit).
let _fpEditing = false;

/**
 * Does the signed-in account own this profile?
 *
 * `ownerUid` is the authoritative answer — but it is NOT on the record this
 * page first paints. The R2 shard publishes no uids at all, so ownerUid only
 * arrives with the Firestore enrichment in openFullProfile, which cannot run
 * until Firebase's bundles have loaded and the session has resolved. Reloading
 * your own profile therefore rendered it as a visitor's copy for as long as
 * that took, and then grew an Edit button under you.
 *
 * So a second identity is accepted: the card id and @handle of the profile this
 * account owns, restored synchronously from the session snapshot (auth-boot.js)
 * and kept current by portal.js. Those answer on the very first frame. A stale
 * snapshot can only paint an Edit button the server then refuses — every write
 * is still checked by the Firestore rules and the API routes.
 */
function viewerOwnsStudent(student) {
  const uid = window.__myUid;
  if (!student || !uid) return false;
  // Enriched record: uid vs uid, and a mismatch is a real "not yours".
  if (student.ownerUid) return student.ownerUid === uid;
  const myKey = window.__myStudentKey || "";
  const key = student._key || student.id || student.claimKey || "";
  if (myKey && key && myKey === key) return true;
  const myHandle = String(window.__myHandle || "").toLowerCase();
  const handle = String(student.username || student.slug || "").toLowerCase();
  return !!(myHandle && handle && myHandle === handle);
}
window.viewerOwnsStudent = viewerOwnsStudent;

/**
 * Open a profile by its @handle, from the data this page already has.
 *
 * portal.js uses it for "My profile" pressed before Firebase has answered: the
 * yearbook shard is already in memory, and the owner's own controls come from
 * the session snapshot (viewerOwnsStudent), so there is nothing left to wait
 * for. Returns false if the handle isn't in the loaded set, and the caller
 * falls back to queueing the action.
 */
window.openProfileByHandle = function (handle, opts = {}) {
  if (!handle || typeof findStudentById !== "function") return false;
  const s = findStudentById(String(handle));
  if (!s) return false;
  openFullProfile(s, opts);
  return true;
};

// Re-render the open profile after the auth state changes (called by portal.js
// from onAuthStateChanged). Re-running openFullProfile with fromHistory keeps
// the URL/history untouched but recomputes owner-only controls.
window.refreshOpenProfileAuth = function () {
  if (_openProfileStudent && currentMode === "profile") {
    openFullProfile(_openProfileStudent, { fromHistory: true });
  }
};

/**
 * portal.js calls this once /api/settings answers. The project tab's empty
 * state branches on auto-approve, and that answer arrives after first paint —
 * a deep link to /profile/<id> renders the fail-closed version first and would
 * otherwise keep showing "ask the admin" on a site where the student can add
 * the project themselves.
 *
 * Only redraws on the way TO true (false is what was already drawn), and never
 * over an open editor: _fpEditing means there is typing on that panel, and a
 * re-render would take it away.
 */
window.onSiteSettingsResolved = function (autoApprove) {
  if (!autoApprove || _fpEditing) return;
  if (_openProfileStudent && currentMode === "profile") {
    openFullProfile(_openProfileStudent, { fromHistory: true });
  }
};

// Pristine markup of the read-only About panel, captured once. The inline editor
// overwrites #fpAbout's innerHTML, so we restore this template before every
// read-only render — otherwise the static fields (fpUniversity, fpTracks, …)
// would stay destroyed and setEl() would silently no-op.
let _fpAboutTemplate = null;

// The initials inside #fpAvatar, written WITHOUT touching the circle's element
// children. Those children are not decoration: the inline editor injects the
// camera button and its file input into the avatar itself, and a plain
// `textContent = initials` deletes them both. That is what removed the photo
// picker from every create/add flow — a brand-new profile has no photo, so the
// header repaint takes the initials branch on each keystroke, and the button
// disappeared on the first letter typed. Replace only the text.
function setAvatarInitials(el, text) {
  if (!el) return;
  let node = null;
  Array.from(el.childNodes).forEach((n) => {
    if (n.nodeType !== 3) return;          // element children stay put
    if (node) el.removeChild(n); else node = n;
  });
  if (!text) { if (node) el.removeChild(node); return; }
  if (node) { if (node.nodeValue !== text) node.nodeValue = text; return; }
  // Before the button/input so the letters keep their place in the flex box;
  // both of those are display:none / absolutely positioned anyway.
  el.insertBefore(document.createTextNode(text), el.firstChild);
}

// The undo of the editor's addPicker(). #fpAvatar belongs to the read-only page
// and outlives the editor panel, so the camera button and its file input stayed
// on the circle after a save or a cancel: the read-only profile offered a photo
// change that no Edit profile step had asked for — and one that led nowhere,
// since only the editor's Save uploads the picked file. Called from the
// read-only avatar render, which every exit from the editor passes through.
function stripAvatarPicker(el) {
  if (!el) return;
  const chrome = el.querySelectorAll(".fp-cam, .fp-cam-input");
  if (!chrome.length && !el.classList.contains("has-img")) return;
  chrome.forEach((n) => n.remove());
  el.classList.remove("fp-editable-img", "has-img");
  // A picked-but-unsaved photo lives in inline background properties the
  // preview wrote straight onto the element, and `_appliedAv` still names the
  // background of the record — so without this the render below would see its
  // own value already applied and leave the abandoned preview on screen.
  el.style.backgroundImage = "";
  el.style.backgroundSize = "";
  el.style.backgroundPosition = "";
  el.style.backgroundRepeat = "";
  el._appliedAv = null;
}

// The public grid/search shards from R2 carry what the CARD and the About tab
// render — {id,name,slug,username,photo,department,tracks,skills,color,social}
// — lean on purpose (see Rewrite-architecture-plan.md §5.1). Opening a specific
// profile is the one place allowed to spend a Firestore read (firestore.rules
// allow public read on `students`), so this wrapper renders instantly from
// whatever's already in memory, then tops the record up with the rest of the
// document (email/cover/ownerUid/claimed) exactly once and re-renders in place.
//
// Anything the About tab draws belongs on the shard, not in that top-up: what
// arrives late doesn't render late, it renders TWICE, and the second pass drops
// a whole block into a page the reader had already finished reading. Skills
// were the last one doing that.
function openFullProfile(student, opts = {}) {
  _renderFullProfileSync(student, opts);
  // "__new__" is the placeholder key of a profile that doesn't exist yet (the
  // create-editor seed) — asking Firestore for it is a guaranteed error and a
  // wasted read.
  if (!student._enriched && !student._isNewProfile && student._key && student._key !== "__new__" &&
      typeof window.fetchStudentDoc === "function") {
    window.fetchStudentDoc(student._key).then((full) => {
      if (!full) return;
      Object.assign(student, full, { _key: student._key, _enriched: true });
      // The Firestore doc carries bucket-relative keys; re-resolve them or this
      // shared record's photo breaks everywhere else it is rendered.
      patchRecordPhotos(student);
      if (_openProfileStudent === student) {
        _renderFullProfileSync(student, { ...opts, fromHistory: true });
      }
    }).catch(() => {});
  }
}

function _renderFullProfileSync(student, opts = {}) {
  const page = document.getElementById("fullProfile");
  if (!page || !student) return;
  // A real person is about to be rendered into the same page a 404 — or a
  // skeleton waiting for exactly this record — may be occupying. Put the
  // person-shaped parts back before touching them.
  if (_fpNotFoundId) clearProfileNotFound();
  if (_fpLoadingId) clearProfileLoading();
  // Re-rendering the profile that's ALREADY on screen (auth resolved, fresh
  // Firebase data, history replay) must keep the tab the user is on — only a
  // genuinely different profile starts back at About.
  const _sameReopen = !!(_openProfileStudent && currentMode === "profile" &&
    profileId(_openProfileStudent) === profileId(student));
  _openProfileStudent = student;
  // The owner's "My profile" is hosted on the submit page (which is otherwise
  // blank behind the overlay) — return them to home on Back/close instead of a
  // dead-end submit page. Everyone else returns to the section they came from.
  // When navigating profile→profile (currentMode is already "profile"), keep the
  // EXISTING return section rather than recording "profile" — otherwise the
  // remembered base becomes the profile itself and Back/refresh has nothing to
  // land on underneath, dropping the user out of the site.
  _fpReturnMode = opts.returnMode || (currentMode && currentMode !== "profile" ? currentMode : _fpReturnMode) || "yearbook";

  const aboutEl = document.getElementById("fpAbout");
  if (aboutEl) {
    // Capture the pristine read-only template once, then restore it before
    // rendering — but ONLY when the panel is actually dirty, i.e. the inline
    // editor has built its form on top of it. Read-only rendering writes into
    // the template's own ids (setEl/setHtml/fpBlock), so re-rendering the same
    // profile over an already-clean panel changes nothing but costs a full
    // teardown: opening one profile runs this three times (the cached payload
    // reopens it, auth resolves, then the live payload lands) and the About
    // rows blinked out and back on each pass. Restoring only a dirty panel
    // keeps the guarantee — exactly one editor, no orphaned nodes — without
    // the flicker.
    if (_fpAboutTemplate == null) _fpAboutTemplate = aboutEl.innerHTML;
    else if (aboutEl.dataset.editor === "1") {
      aboutEl.innerHTML = _fpAboutTemplate;
      delete aboutEl.dataset.editor;
    }
  }

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const initials = (student.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  // The cover banner. Generated from this record every time (default-cover.js)
  // — covers are not uploadable, so there is no image to preload, no decode to
  // wait on and no failure to fall back from. The whole retry/shimmer lifecycle
  // this used to carry went with the upload.
  const cover = document.getElementById("fpCover");
  if (cover && typeof window.renderDefaultCover === "function") {
    // Called on every render rather than behind a "did it change" guard: a warm
    // open applies three payloads and the earlier ones can carry a stale name
    // (or none, on a profile being created). The generator compares its own
    // inputs and no-ops when nothing moved.
    window.renderDefaultCover(cover, window.defaultCoverData(student));
  } else if (cover) {
    // default-cover.js didn't load — an offline shell cached before it existed,
    // say. The banner is the ONLY thing that ends the skeleton (see .fp-cover's
    // shimmer rule), so without this the header shimmers for as long as the
    // profile is open, advertising a wait that will never end. Settle for the
    // banner's own ground colour instead.
    cover.classList.add("has-default-cover");
  }

  // Avatar
  const av = document.getElementById("fpAvatar");
  if (av) {
    // Any photo picker left over from an editor session goes first: this render
    // is the read-only page, and when the editor is about to be re-opened it
    // re-injects its own picker further down (_renderProfileEditInline).
    stripAvatarPicker(av);
    // Assigned only when it actually changes — same reasoning as the cover: on
    // the three renders one profile open costs, re-setting an identical
    // background makes Chrome re-resolve the image and the face can blink.
    // The photo rides ON their own colour rather than replacing it. As a lone
    // layer the shorthand also resets background-color, so until the picture
    // decoded the circle was a transparent hole in the header that the face
    // then popped into — the colour underneath turns that into a placeholder
    // the photo simply covers.
    // Again the one face url (PHOTO_W_FACE), so arriving here from a card — or
    // from the yearbook at all — costs no request. The original went here until
    // 2026-08-12, which meant opening a profile downloaded a 200 KB, 800x800
    // photo to paint a 140px disc.
    const wantAv = student.photo
      ? `center/cover no-repeat url("${sizedPhotoUrl(student.photo, PHOTO_W_FACE)}"), ${avatarColor(student)}`
      : avatarColor(student);
    if (av._appliedAv !== wantAv) {
      av._appliedAv = wantAv;
      av.style.background = wantAv;
      // A CSS background has no onerror, so the optimizer failing here would
      // leave the circle as a flat colour with no way back — the one thing the
      // card's <img> retry chain protects against and this could not. Probe the
      // derivative and fall back to the bucket original if it never arrives.
      if (student.photo) {
        const probe = new Image();
        probe.onerror = () => {
          const raw = `center/cover no-repeat url("${r2PhotoUrl(student.photo)}"), ${avatarColor(student)}`;
          if (av._appliedAv !== wantAv) return;   // a newer profile replaced it
          av._appliedAv = raw;
          av.style.background = raw;
        };
        probe.src = sizedPhotoUrl(student.photo, PHOTO_W_FACE);
      }
    }
    setAvatarInitials(av, student.photo ? "" : initials);
  }
  setEl("fpName", student.name || "");
  // The handle, when there is one. Rendered for everybody — the owner and any
  // visitor — because it is how you refer to this person, which is not
  // owner-only information. Hidden rather than blank when a record predates
  // handles: an empty "@" reads as data that failed to load.
  const handleEl = document.getElementById("fpHandle");
  const handleTextEl = document.getElementById("fpHandleText");
  if (handleEl && handleTextEl) {
    const handle = String(student.username || "").trim();
    handleTextEl.textContent = handle ? `@${handle}` : "";
    handleEl.style.display = handle ? "" : "none";
    const btn = document.getElementById("fpHandleBtn");
    if (btn) btn.classList.remove("is-copied");   // never inherit the last profile's flash
  }
  // The subtitle sits directly under the name, so it carries the abbreviation
  // (the full name is spelled out in the About grid a few rows below).
  setHtml("fpSub", [deptAbbrHtml(student.department), student.classYear ? esc(`Class of ${student.classYear}`) : ""].filter(Boolean).join(" · "));
  setEl("fpUniversity", SITE_UNIVERSITY);
  setEl("fpFaculty", SITE_FACULTY);
  // The About grid is the one place on the site that still writes the
  // department out in full — it is the spec sheet, and a visitor from outside
  // the faculty should be able to read what "ECE" stands for somewhere. It
  // goes UNDER the abbreviation as the quiet line, and the tooltip carries it
  // too (the quiet line is dropped on phones, where it cost three wrapped
  // lines — see .fp-info-sub in style.css).
  const deptShort = deptShortName(student.department);
  const deptFull = deptDisplayName(student.department);
  setEl("fpDepartment", deptShort || "—");
  const deptEl = document.getElementById("fpDepartment");
  if (deptEl) deptEl.title = deptFull && deptFull !== deptShort ? deptFull : "";
  const deptFullEl = document.getElementById("fpDepartmentFull");
  if (deptFullEl) {
    const showFull = deptFull && deptFull !== deptShort;
    deptFullEl.textContent = showFull ? deptFull : "";
    deptFullEl.style.display = showFull ? "" : "none";
  }
  setEl("fpClassYear", student.classYear || "—");

  const chips = (arr, cls) => {
    let a = arr; if (!Array.isArray(a)) a = a ? [a] : [];
    return a.map((x) => `<span class="${cls}">${esc(x)}</span>`).join("");
  };
  fpBlock("fpTracksWrap", "fpTracks", chips(student.tracks, "chip"));
  fpBlock("fpSkillsWrap", "fpSkills", chips(student.skills, "chip chip-skill"));

  // Social
  const socialHtml = socialEntriesFor(student).map(([platform, value]) => {
    if (!value) return "";
    const cfg = SOCIAL_CONFIG[platform];
    if (!cfg) return "";
    const href = cfg.buildUrl(value);
    if (!href) return ""; // value didn't normalise to a real URL — drop the button
    return `<a class="social-btn social-${esc(platform)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(cfg.title)}"><img src="${esc(cfg.icon)}" alt="${esc(cfg.title)}" class="social-icon" /></a>`;
  }).join("");
  fpBlock("fpSocialWrap", "fpSocial", socialHtml);

  // Graduation project tab (only if this person is on a team)
  const projTabBtn = document.getElementById("fpProjectTabBtn");
  const projPanel = document.getElementById("fpProject");
  // Is the signed-in user viewing their OWN profile? (controls project-edit access)
  const isOwnerViewing = viewerOwnsStudent(student);
  // Membership is decided ONLY by explicit ids — the viewer's account uid in
  // memberUids, or a team entry that carries this student's account uid /
  // card key (stamped when the admin picks them in the project editor).
  // Names are never a membership signal: they aren't unique, and matching on
  // one would show another team's project on the wrong person's profile.
  const viewerUid = student.ownerUid || "";
  // The student-card id, whatever shape the record arrived in: `_key`/`id` on a
  // shard card or an enriched record, `claimKey` on the signed-in user's own
  // /profiles-derived copy (portal.js profileToStudent). Reading only `_key`
  // meant the owner's own "My profile" view had no id to match on, so their
  // project was invisible to them alone.
  const viewerKey = student._key || student.id || student.claimKey || "";
  const projects = (GRADUATION_PROJECTS || []).filter((p) => {
    // Truthy, not === true: a self-stamped membership briefly holds the team
    // entry key (portal.js ensureProjectMembership) before becoming true.
    if (viewerUid && p.memberUids && p.memberUids[viewerUid]) return true;
    // memberStudentIds is the Firestore-side denormalization of team[].studentId
    // (lib/schema.ts) — present on an enriched project, absent on a shard card.
    if (viewerKey && Array.isArray(p.memberStudentIds) && p.memberStudentIds.includes(viewerKey)) return true;
    const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
    return team.some((m) =>
      (m.uid && viewerUid && m.uid === viewerUid) ||
      // `studentId` is the current shape (R2 shard cards + Firestore docs);
      // `key` is the RTDB-era field that predates the rewrite. Matching only
      // `key` is why every profile said "No Graduation Project Yet".
      (memberStudentId(m) && viewerKey && memberStudentId(m) === viewerKey));
  });
  if (projects.length && projTabBtn && projPanel) {
    projTabBtn.style.display = "";
    // The handlers below are wired ONCE per markup change and then close over
    // nothing but the panel: `_projects` is re-pointed at the live records on
    // every render, so a kept panel never edits a project object from a
    // superseded payload. (Same rule as the yearbook cards' `_student`.)
    projPanel._projects = projects;
    // Look up each member's full yearbook record so we can show their photo and
    // open their card on click — by stable identifier only (stored uid, then
    // card id). No name fallback: names are not unique here, and resolving a
    // tile to the wrong person's card is worse than rendering initials.
    const resolveMember = (m) =>
      (m.uid && (STUDENTS || []).find((s) => s.ownerUid === m.uid)) ||
      (memberStudentId(m) && (STUDENTS || []).find((s) => s._key === memberStudentId(m))) ||
      null;
    const memberTile = (m) => {
      const rec = resolveMember(m);
      const ini = (m.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
      let avatar;
      if (rec && rec.photo) {
        const url = sizedPhotoUrl(rec.photo, PHOTO_W_PILL);
        avatar = `<span class="fp-member-av" style='background:center/cover no-repeat url("${url}")'></span>`;
      } else {
        avatar = `<span class="fp-member-av" style="background:${(rec && rec.color) || "var(--gradient-2)"}">${ini}</span>`;
      }
      // data-uid/key/name let the click handler find the student record to open.
      return `<button type="button" class="fp-member${m.leader ? " is-leader" : ""}" data-name="${esc(m.name)}" data-uid="${esc(m.uid || "")}" data-key="${esc(memberStudentId(m))}">
        ${avatar}<span class="fp-member-name">${m.leader ? "★ " : ""}${esc(m.name)}</span>
      </button>`;
    };
    const projHtml = projects.map((p) => {
      const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
      const members = team.map(memberTile).join("");
      const desc = p.description
        ? `<div class="fp-proj-desc md-rendered">${renderMarkdown(p.description)}</div>`
        : `<div class="desc-empty desc-empty-panel">${emptyDescriptionInner()}</div>`;
      // Use the SAME family-based category icon as the Projects tab so the
      // profile's Graduation Project card matches the grid card exactly.
      const catKey = categoryFamily(p.category);
      const icon = `<span class="fp-proj-icon cat-${catKey}">${categoryIcon(p.category).html}</span>`;
      const catLabel = catDisplayLabel(p.category) || "Project";
      // Any team member (or admin) may edit the project — shared ownership.
      // viewerCanEditProject mirrors the write rules (uid in memberUids); a
      // name is never enough, since display names are self-chosen and a name
      // match would offer an Edit button whose save the rules then reject.
      // The admin sees Edit on EVERY project, from any profile — members only
      // on their own profile's copy.
      const canEdit = window.__isAdmin || (isOwnerViewing && viewerCanEditProject(p));
      const editBtn = canEdit
        // The label is a span so the phone can drop it: below 600px this is a
        // bare pencil at the end of the card's head row, the same way the detail
        // overlay's three actions are bare icons beside the project's name.
        ? `<button type="button" class="fp-proj-edit" data-proj-key="${esc(p._key || "")}" aria-label="Edit project" title="Edit project">${uiIcon("pencil")}<span class="fp-proj-edit-label">Edit project</span></button>`
        : "";
      // Project's own tracks (primary first) — project metadata, not member tracks.
      const tracks = projectTracks(p);
      const tracksHtml = tracks.length
        ? `<div class="project-tracks">${tracks
            .map((t, i) => `<span class="project-track-chip${i === 0 ? " is-primary" : ""}">${esc(t)}</span>`)
            .join("")}</div>`
        : "";
      // Hierarchy line from the project's own metadata (with safe fallbacks).
      const metaBits = [
        esc(SITE_UNIVERSITY),
        deptAbbrHtml(p.department),
        esc(p.classYear || ""),
      ].filter(Boolean);
      const metaHtml = `<p class="fp-proj-meta">${metaBits.join(" · ")}</p>`;
      // Project name (if set)
      const nameHtml = p.name ? `<h3 class="fp-proj-name">${esc(p.name)}</h3>` : "";
      // Supervisor + repo + documents — same block the project detail modal uses.
      const detailsHtml = projectDetailsHtml(p, { canEdit });
      return `<div class="fp-proj-card" data-proj-key="${esc(p._key || "")}">
        <div class="fp-proj-head">${icon} <strong>${esc(catLabel)}</strong> <span class="fp-proj-year">${esc(p.classYear || "")}</span>${editBtn}</div>
        ${tracksHtml}${metaHtml}
        ${nameHtml}
        ${desc}
        ${detailsHtml}
        <h4 class="fp-proj-team-title">Team</h4>
        <div class="fp-member-grid">${members}</div>
      </div>`;
    }).join("");
    // Identical markup → keep the panel and skip the wiring. Rebuilding it
    // re-decoded every team member's avatar, and since one profile open renders
    // three times the team strip flashed its way in. The kept panel's listeners
    // are still attached and read the refreshed `_projects` above, so they act
    // on live records rather than on a superseded payload's copies.
    if (setHtmlIfChanged(projPanel, projHtml)) {
      const liveProject = (key) => (projPanel._projects || []).find((p) => (p._key || "") === key) || null;
      // Wire "Edit project" buttons (shared ownership: any listed member / admin).
      projPanel.querySelectorAll(".fp-proj-edit").forEach((btn) => {
        btn.addEventListener("click", () => {
          const proj = liveProject(btn.dataset.projKey) || (projPanel._projects || [])[0];
          if (typeof window.openProjectEditor === "function") window.openProjectEditor(proj);
        });
      });
      // Same shortcut as the detail card: the empty Book / Proposal row opens the
      // editor on that document. The key rides on the card because the button
      // itself only knows which document it is, not which project.
      projPanel.querySelectorAll("[data-add-doc]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const card = btn.closest(".fp-proj-card");
          const proj = liveProject(card ? card.dataset.projKey : "");
          if (proj && typeof window.openProjectEditor === "function") {
            window.openProjectEditor(proj, { focusDoc: btn.dataset.addDoc });
          }
        });
      });
      // Clicking a registered member opens THEIR quick card (the photo modal) on
      // top of this profile — from there the visitor can choose to open the full
      // profile if they want. Non-registered names aren't clickable.
      projPanel.querySelectorAll(".fp-member").forEach((btn) => {
        // Resolved on click, not now: STUDENTS is rebuilt by every payload, so a
        // record captured here would be a detached copy on a kept panel.
        const ids = { uid: btn.dataset.uid, studentId: btn.dataset.key, name: btn.dataset.name };
        if (!resolveMember(ids)) { btn.classList.add("fp-member-static"); btn.disabled = true; return; }
        btn.addEventListener("click", () => {
          const rec = resolveMember(ids);
          if (rec) openPhotoModal(rec);
        });
      });
    }
  } else if (projTabBtn && projPanel) {
    // Same rule as the populated panel: every branch below writes through
    // setHtmlIfChanged and wires its button only when the markup actually
    // changed, so re-rendering the same profile leaves the panel alone. The
    // buttons read `_projects`/`_student` off the panel rather than closing
    // over this render's copies, which a kept panel would freeze in place.
    projPanel._projects = null;
    projPanel._student = student;
    // No project on this person yet. Projects are created by the ADMIN only
    // (who also picks the team); members then edit them — so the create CTA
    // is admin-only, seeded with the viewed student as the leader.
    if (!_projectsLoaded) {
      // Projects haven't arrived yet — saying "no project" now would be a lie
      // that lasts as long as the first fetch keeps retrying. Show a neutral
      // loading state; applyDbPayload reopens this profile when data lands,
      // and this same render then picks the real branch.
      projTabBtn.style.display = "";
      setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("clock", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">Loading Projects…</h4>
          <p class="fp-proj-empty-sub">Checking whether ${esc(student.name || "this student")} has a graduation project.</p>
        </div>`);
    } else if (student._isNewProfile) {
      // The card does not exist yet — this is the registration form, reached
      // through /profile/__new__/edit. Nothing downstream can attach a project
      // to a student who has no id, so neither CTA below is honest here. Say
      // what actually happens next, and which of the two it will be depends on
      // the same flag the real branches read.
      projTabBtn.style.display = "";
      setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("cap", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">Save Your Profile First</h4>
          <p class="fp-proj-empty-sub">${window.__autoApprove
            ? "Fill in the About tab and hit Save — you'll be asked for your graduation project straight after, and you can join your team's or create it."
            : "Fill in the About tab and hit Save. Graduation projects are added by the admin; once yours is added you'll be able to edit it from here."}</p>
        </div>`);
    } else if (window.__isAdmin) {
      projTabBtn.style.display = "";
      const changed = setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("cap", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">No Graduation Project Added Yet</h4>
          <p class="fp-proj-empty-sub">Create this student's graduation project and add their team.</p>
          <button type="button" class="btn-primary fp-add-proj">${uiIcon("plus")} Add Graduation Project</button>
        </div>`);
      const addBtn = changed ? projPanel.querySelector(".fp-add-proj") : null;
      if (addBtn) addBtn.addEventListener("click", () => {
        if (typeof window.openProjectEditor === "function") {
          window.openProjectEditor({ team: [{ name: (projPanel._student || {}).name, leader: true }] }, { isNew: true });
        }
      });
    } else if (isOwnerViewing && window.__autoApprove) {
      // Auto-approve is on, so the owner adds it themselves — join the project
      // a teammate already created, or create it. Both routes are behind
      // window.openGpChooser (portal.js), which re-checks the flag, and the
      // two API routes behind that check it again server-side.
      projTabBtn.style.display = "";
      const changed = setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("cap", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">No Graduation Project Yet</h4>
          <p class="fp-proj-empty-sub">Add yours now — join the one a teammate already added, or create it if you're first.</p>
          <button type="button" class="btn-primary fp-add-own-proj">${uiIcon("plus")} Add my graduation project</button>
        </div>`);
      const ownBtn = changed ? projPanel.querySelector(".fp-add-own-proj") : null;
      if (ownBtn) ownBtn.addEventListener("click", () => {
        if (typeof window.openGpChooser === "function") window.openGpChooser({ student: projPanel._student });
      });
    } else if (isOwnerViewing) {
      // The owner gets an actionable nudge: message the developer with the
      // project's name/track + their own name, so the admin can add it. Once
      // added, this account's uid lands in memberUids and Edit unlocks here
      // automatically — no separate "request access" step needed.
      projTabBtn.style.display = "";
      const changed = setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("cap", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">No Graduation Project Yet</h4>
          <p class="fp-proj-empty-sub">Graduation projects are added by the admin. Want yours added? Send the project's name, track, and your name (as shown here) via Contact Developer — once it's added, you'll be able to edit it yourself.</p>
          <button type="button" class="btn-primary fp-request-proj">${uiIcon("mail")} Contact Developer</button>
        </div>`);
      const reqBtn = changed ? projPanel.querySelector(".fp-request-proj") : null;
      if (reqBtn) reqBtn.addEventListener("click", () => {
        if (typeof openContactModal === "function") openContactModal();
        const who = projPanel._student || {};
        const nameInput = document.getElementById("cfName");
        if (nameInput && !nameInput.value) nameInput.value = who.name || "";
        const emailInput = document.getElementById("cfEmail");
        if (emailInput && !emailInput.value) emailInput.value = who.email || "";
        const msg = document.getElementById("cfMessage");
        if (msg && !msg.value) {
          msg.value = `Hi! I'd like to add my graduation project.\n\nProject name: \nTrack: \nMy name (as shown on the site): ${who.name || ""}`;
        }
      });
    } else {
      // A visitor just learns there's nothing here yet — no CTA, since only the
      // admin (or the owner, via Contact Developer above) can act on it.
      projTabBtn.style.display = "";
      setHtmlIfChanged(projPanel, `
        <div class="fp-proj-empty">
          <div class="fp-proj-empty-icon">${uiIcon("cap", { size: 34 })}</div>
          <h4 class="fp-proj-empty-title">No Graduation Project Yet</h4>
          <p class="fp-proj-empty-sub">${esc(student.name || "This student")} hasn't added a graduation project yet.</p>
        </div>`);
    }
  }

  // Edit button only for the profile owner (portal exposes the current uid).
  const editBtn = document.getElementById("fpEditBtn");
  if (editBtn) {
    const isOwner = viewerOwnsStudent(student);
    editBtn.style.display = (isOwner && !_fpEditing) ? "" : "none";
    // Enter INLINE edit on this same page (no jump to a separate form). Pushes a
    // /profile/<id>/edit history entry so Back cancels the edit cleanly.
    editBtn.onclick = () => {
      _fpEditing = true;
      openFullProfile(student); // re-renders in edit mode + pushes /edit entry
    };
  }

  // Keep the active tab on a same-profile re-render; fall back to About when
  // the kept tab no longer exists (project tab hidden) or the editor is opening
  // (it renders inside the About panel).
  let _startTab = "about";
  if (_sameReopen && !_fpEditing) {
    const act = document.querySelector(".fp-tab.active");
    if (act && act.dataset.fptab) _startTab = act.dataset.fptab;
    const ptb = document.getElementById("fpProjectTabBtn");
    if (_startTab === "project" && ptb && ptb.style.display === "none") _startTab = "about";
  }
  fpShowTab(_startTab);
  // Remember the grid scroll position before the profile takes over the screen,
  // so closing the profile lands back on the same card. (When we arrived via the
  // quick card, openPhotoModal already captured it — don't clobber that.)
  if (currentMode !== "profile" && !_isOverlayPath("student") && !_isOverlayPath("profile")) {
    _overlayReturnScroll = window.scrollY;
  }
  // Remember the section underneath so popstate/back can return there. The
  // profile is addressed directly in the URL (/profile/<id>); on refresh or a
  // shared link we reconstruct it from that id + Firebase.
  const id = profileId(student);
  try {
    sessionStorage.setItem("eece-open-profile",
      JSON.stringify({ from: _fpReturnMode, student: studentKey(student), id }));
  } catch (_) {}
  // Render the inline editor only if we're in edit mode AND the viewer owns this
  // profile — or the ADMIN is managing someone else's record (add/edit flows
  // route through here with _adminManaged set). A deep-linked /edit by anyone
  // else silently falls back to the read-only view.
  const _isOwner = viewerOwnsStudent(student);
  const _adminManaged = !!(window.__isAdmin && student._adminManaged);
  if (_fpEditing && (_isOwner || _adminManaged)) { _renderProfileEditInline(student); }
  else if (_fpEditing && !_isOwner && !_adminManaged && window.__myUid) { _fpEditing = false; }
  // The profile is now a real SPA view: let switchMode show the section and own
  // the single history entry. A history replay (Back/Forward) passes fromHistory
  // so switchMode won't push again. A profile→profile change (different member)
  // pushes a fresh /profile/<id> entry.
  if (opts.fromHistory) {
    if (typeof switchMode === "function") switchMode("profile", true);
  } else {
    if (typeof switchMode === "function") switchMode("profile");
  }
  // Whichever of the two ran, the address bar now has to name this person the
  // canonical way. switchMode's push already does for a fresh open; this is
  // what corrects the other arrivals — a deep link on an old slug, a history
  // replay, and the re-render fired when fresh data (or a just-saved handle)
  // replaces the record we opened from cache.
  syncProfileUrlToCanonical();
}
function closeFullProfile() {
  const page = document.getElementById("fullProfile");
  if (page) page.style.display = "none";
  document.body.classList.remove("fp-open");
  _openProfileStudent = null;
  _fpEditing = false;
  if (_fpNotFoundId) clearProfileNotFound();
  // Leaving while the record was still on its way cancels the wait outright.
  // Without this the payload lands a second later and openFullProfile drags
  // the visitor back onto a profile they had already navigated away from.
  if (_fpLoadingId) clearProfileLoading();
  _pendingProfileId = null;
  _pendingProfileKey = null;
  _pendingEditAfterOpen = false;
  if (typeof window._exitAdminProfileEdit === "function") window._exitAdminProfileEdit();
  try { sessionStorage.removeItem("eece-open-profile"); } catch (_) {}
}

// Create a profile using the SAME inline editor as "edit" (unified design),
// instead of the old form. Seeds an empty student owned by the current user,
// pre-filled with their Google name/photo, and opens straight into edit mode.
function openCreateProfileInline() {
  if (!window.__myUid) {  // not signed in yet — let portal handle the sign-in CTA
    if (typeof window.requireSignInForProfile === "function") window.requireSignInForProfile();
    return;
  }
  const g = (typeof window.__googleProfile === "function") ? window.__googleProfile() : {};
  const seed = {
    name: g.name || "",
    photo: "", cover: "",
    gender: "",
    department: "",
    classYear: "",
    track: [], tracks: [],
    skills: [],
    social: { linkedin: "", github: "", whatsapp: "", facebook: "" },
    ownerUid: window.__myUid,
    _isNewProfile: true,
    _key: "__new__",
  };
  _fpEditing = true;
  const m = document.body.dataset.mode;
  // After save/cancel of a brand-new profile, the yearbook is the most useful
  // landing spot (home/submit/admin aren't where they'll want to be).
  _fpReturnMode = (m && m !== "submit" && m !== "admin" && m !== "home") ? m : "yearbook";
  openFullProfile(seed);
}
window.openCreateProfileInline = openCreateProfileInline;

// Admin: add a NEW student with the same inline editor (unified design — no
// more separate form page). The portal sets adminAddMode BEFORE calling this,
// so the save writes a live /students card instead of the admin's own profile.
function openAdminCreateProfileInline() {
  if (!window.__isAdmin) return;
  const seed = {
    name: "",
    email: "",
    photo: "", cover: "",
    gender: "",
    department: "",
    classYear: "",
    track: [], tracks: [],
    skills: [],
    social: { linkedin: "", github: "", whatsapp: "", facebook: "" },
    ownerUid: "",
    _isNewProfile: true,
    _adminManaged: true,
    _key: "__new__",
  };
  _fpEditing = true;
  const m = document.body.dataset.mode;
  _fpReturnMode = (m && m !== "submit" && m !== "admin" && m !== "home") ? m : "yearbook";
  openFullProfile(seed);
}
window.openAdminCreateProfileInline = openAdminCreateProfileInline;

// Admin: edit ANY student's record with the inline editor. The portal sets
// adminEditTarget first so the save updates their live card in place.
function openAdminEditProfileInline(student) {
  if (!window.__isAdmin || !student) return;
  _fpEditing = true;
  const m = document.body.dataset.mode;
  _fpReturnMode = (m && m !== "submit" && m !== "admin" && m !== "home") ? m : "yearbook";
  openFullProfile({ ...student, _adminManaged: true });
}
window.openAdminEditProfileInline = openAdminEditProfileInline;

// Distinct values used by approved students for a hierarchy field, plus a small
// curated seed, de-duplicated case/space-insensitively. Powers the inline-edit
// dropdowns the same way the form does — dynamic, no hardcoded master list.
// Full pick-lists so a student can choose their own university/faculty/department
// from a complete menu (not just whatever already exists in the data). Kept in
// sync with the UNIVERSITIES / FACULTIES / DEPARTMENTS constants in portal.js.
function _knownTrackPoolJS() {
  const byKey = new Map();
  const add = (v) => { const c = String(v || "").replace(/\s+/g, " ").trim(); if (c && !byKey.has(c.toLowerCase())) byKey.set(c.toLowerCase(), c); };
  // The curated faculty-wide catalogue portal.js publishes, same as the Skills
  // picker below draws on window.SKILL_POOL. Without it this editor could only
  // ever offer tracks other people had already used — so the first Civil or
  // Architecture graduate to edit their profile had nothing to pick.
  (window.TRACK_POOL || []).forEach(add);
  (STUDENTS || []).forEach((s) => (s.tracks || []).forEach(add));
  (GRADUATION_PROJECTS || []).forEach((p) => (projectTracks(p) || []).forEach(add));
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
}

/** Suggestions for the Skills picker: the curated engineering list portal.js
 * publishes as window.SKILL_POOL, plus any custom skill already in use on the
 * site. Skills now ride on the published shard alongside tracks, so STUDENTS
 * contributes every custom skill on the site rather than only the records this
 * session happened to open. */
function _knownSkillPoolJS() {
  const byKey = new Map();
  const add = (v) => { const c = String(v || "").replace(/\s+/g, " ").trim(); if (c && !byKey.has(c.toLowerCase())) byKey.set(c.toLowerCase(), c); };
  (window.SKILL_POOL || []).forEach(add);
  (STUDENTS || []).forEach((s) => (s.skills || []).forEach(add));
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
}

// Render the profile's About panel as an INLINE editor (same page, same layout,
// fields editable in place). Reuses window.saveProfileInline (portal.js) so all
// canonicalisation / validation / security live in one place.
function _renderProfileEditInline(student) {
  const about = document.getElementById("fpAbout");
  if (!about) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Working copy of the editable fields.
  const tracks0 = Array.isArray(student.tracks) ? [...student.tracks] : [];
  const skills0 = Array.isArray(student.skills) ? [...student.skills] : [];
  // Skills ride on the published shard now, so a student who HAS any arrives
  // with them and the picker is populated on first paint. The guard stays for
  // the one case the shard can't answer: a student with no skills has the key
  // omitted, which is indistinguishable from "not read yet". Opening the editor
  // there before the Firestore top-up lands would show an empty picker, and
  // saving it would overwrite whatever is really stored — so until we have
  // actually read the record, the save omits the field and portal.js keeps it.
  const skillsKnown = Array.isArray(student.skills) || !!student._enriched || !!student._isNewProfile;
  // Only an admin may change a record's SCOPE (campus / department / class
  // year): firestore.rules restrict an owner's own update to
  // ['name','photo','cover','color','skills','social','tracks','updatedAt'],
  // because those three fields decide which R2 shard the record lives in.
  // Rendering them as editable to an owner was a lie — the save reported
  // success and the value never moved.
  const canEditScope = !!(student._adminManaged || student._isNewProfile);
  const st = {
    name: student.name || "",
    username: student.username || "",
    gender: student.gender || "",
    department: student.department || "",
    classYear: student.classYear || "",
    tracks: tracks0,
    skills: skills0,
    social: Object.assign({ linkedin: "", github: "", whatsapp: "", facebook: "" }, student.social || {}),
  };

  const yearOpts = (val) => {
    const years = ["2030", "2029", "2028", "2027", "2026", "2025", "2024", "2023", "2022", "2021", "2020"];
    const has = years.includes(String(val));
    return [
      `<option value="" ${val ? "" : "selected"} disabled>Select…</option>`,
      ...years.map((y) => `<option value="${y}" ${String(val) === y ? "selected" : ""}>${y}</option>`),
      `<option value="__other" ${val && !has ? "selected" : ""}>Other…</option>`,
    ].join("");
  };

  // Department is a fixed backend id now (DEPARTMENTS_MAP, from
  // manifest.departments), not free text — see fillDepartmentSelect in
  // portal.js for why. No "Other…": departments are an admin-managed closed
  // set. A legacy/unrecognized value (an old free-text department) is still
  // offered as its own option so the field doesn't silently blank out.
  const deptSelOpts = (val, gender = "") => {
    const depts = Object.values(DEPARTMENTS_MAP || {})
      .filter((d) => d && d.active !== false)
      // Faculty-scope-spec.md §3.3: a campus only offers the departments it has.
      .filter((d) => !gender || !Array.isArray(d.genders) || d.genders.includes(gender))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const has = depts.some((d) => d.id === val);
    return [
      `<option value="" ${val ? "" : "selected"} disabled>Select…</option>`,
      ...depts.map((d) => `<option value="${esc(d.id)}" ${d.id === val ? "selected" : ""}>${esc(d.nameEn)}</option>`),
      ...(val && !has ? [`<option value="${esc(val)}" selected>${esc(val)}</option>`] : []),
    ].join("");
  };

  // Flag the panel as dirty: it no longer holds the read-only template, so the
  // next openFullProfile has to restore it (see the restore guard there).
  about.dataset.editor = "1";
  about.innerHTML = `
    <div class="fp-edit">
      <div class="fp-edit-field fp-edit-name">
        <label>Full name</label>
        <input type="text" class="field-input" id="fpeName" value="${esc(st.name)}" />
      </div>
      <div class="fp-edit-field">
        <label for="fpeUsername">Username <span class="fp-muted">— your handle and profile link</span></label>
        <div class="fp-handle-input">
          <span class="fp-handle-at" aria-hidden="true">@</span>
          <input type="text" class="field-input" id="fpeUsername" value="${esc(st.username)}"
            placeholder="${esc(st.username || "your-name")}" autocapitalize="off" autocorrect="off"
            spellcheck="false" maxlength="32" aria-describedby="fpeUsernameHint" />
        </div>
        <p class="fp-handle-hint" id="fpeUsernameHint">Letters, numbers, and . _ - — 3 to 32 characters.</p>
      </div>
      ${student._adminManaged ? `
      <div class="fp-edit-field">
        <label>Student Gmail <span class="fp-muted">— when they sign in with it, this profile becomes theirs</span></label>
        <input type="email" class="field-input" id="fpeEmail" value="${esc(student.email || "")}" placeholder="student@gmail.com" />
      </div>` : ""}
      <div class="fp-grid">
        <div class="fp-info-card">
          <span class="fp-info-label">Campus</span>
          ${canEditScope ? `<select class="field-input" id="fpeGender">
            <option value="" ${st.gender ? "" : "selected"} disabled>Select…</option>
            <option value="male" ${st.gender === "male" ? "selected" : ""}>Boys</option>
            <option value="female" ${st.gender === "female" ? "selected" : ""}>Girls</option>
          </select>` : `<span class="fp-info-value">${esc(st.gender === "female" ? "Girls" : st.gender === "male" ? "Boys" : "—")}</span>`}
        </div>
        <div class="fp-info-card">
          <span class="fp-info-label">Department</span>
          ${canEditScope
            ? `<select class="field-input" id="fpeDepartment">${deptSelOpts(st.department, st.gender)}</select>`
            : `<span class="fp-info-value">${esc(deptDisplayName(st.department) || st.department || "—")}</span>`}
        </div>
        <div class="fp-info-card">
          <span class="fp-info-label">Class Year</span>
          ${canEditScope
            ? `<select class="field-input" id="fpeClassYear">${yearOpts(st.classYear)}</select>
               <input type="text" class="field-input ${(st.classYear && !["2030","2029","2028","2027","2026","2025","2024","2023","2022","2021","2020"].includes(String(st.classYear)))?"":"hidden"}" id="fpeClassYearOther" inputmode="numeric" maxlength="4" placeholder="4-digit year" value="${esc((st.classYear && !["2030","2029","2028","2027","2026","2025","2024","2023","2022","2021","2020"].includes(String(st.classYear)))?st.classYear:"")}" />`
            : `<span class="fp-info-value">${esc(st.classYear || "—")}</span>`}
        </div>
      </div>
      ${canEditScope ? "" : `<p class="fp-edit-note">Campus, department and class year are set by an admin — message them via Contact Developer if one of them is wrong.</p>`}
      <div class="fp-section">
        <h3 class="fp-section-title">Tracks</h3>
        <!-- Same dropdown multi-select as Create Profile: a button opens a menu of
             checkable tracks (existing ones pre-checked), chosen tracks show as
             removable chips, and a free-text row adds custom tracks. -->
        <div class="track-select" id="fpeTrackSelect">
          <button type="button" class="track-select-btn" id="fpeTrackBtn" aria-haspopup="true" aria-expanded="false">
            <span class="track-select-placeholder">Select your track(s)…</span>
            <svg class="track-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="track-menu" id="fpeTrackMenu" role="listbox" aria-multiselectable="true">
            <div class="track-menu-search">
              <input type="text" id="fpeTrackSearch" class="track-other-input" placeholder="Search tracks…" />
            </div>
            <div class="track-menu-other">
              <input type="text" id="fpeTrackOther" class="track-other-input" placeholder="Add another track…" />
              <button type="button" class="track-other-add" id="fpeTrackOtherAdd">Add</button>
            </div>
          </div>
        </div>
        <div class="chip-container" id="fpeTracks" aria-label="Selected tracks"></div>
      </div>
      <div class="fp-section">
        <h3 class="fp-section-title">Skills</h3>
        <!-- Same picker as Tracks. This section was missing entirely: the
             read-only profile rendered a Skills block (fpSkillsWrap) and the
             Create Profile form collected skills, but once a profile existed
             there was no way to change them again — the only editor that could
             reach a live record didn't show the field. -->
        <div class="track-select" id="fpeSkillSelect">
          <button type="button" class="track-select-btn" id="fpeSkillBtn" aria-haspopup="true" aria-expanded="false">
            <span class="track-select-placeholder">Add your skills…</span>
            <svg class="track-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="track-menu" id="fpeSkillMenu" role="listbox" aria-multiselectable="true">
            <div class="track-menu-search">
              <input type="text" id="fpeSkillSearch" class="track-other-input" placeholder="Search skills…" />
            </div>
            <div class="track-menu-other">
              <input type="text" id="fpeSkillOther" class="track-other-input" placeholder="Add a custom skill…" />
              <button type="button" class="track-other-add" id="fpeSkillOtherAdd">Add</button>
            </div>
          </div>
        </div>
        <div class="chip-container" id="fpeSkills" aria-label="Selected skills"></div>
      </div>
      <div class="fp-section">
        <h3 class="fp-section-title">Connect</h3>
        <div class="fp-edit-socials">
          <input type="url" class="field-input" id="fpeLinkedin" placeholder="LinkedIn URL" value="${esc(st.social.linkedin || "")}" />
          <input type="url" class="field-input" id="fpeGithub" placeholder="GitHub URL" value="${esc(st.social.github || "")}" />
          <input type="tel" class="field-input" id="fpeWhatsapp" placeholder="WhatsApp (+20…)" value="${esc(st.social.whatsapp || "")}" />
          <input type="url" class="field-input" id="fpeFacebook" placeholder="Facebook URL" value="${esc(st.social.facebook || "")}" />
        </div>
      </div>
      <div class="fp-edit-actions">
        <button type="button" class="btn-secondary" id="fpeCancel">Cancel</button>
        <button type="button" class="btn-primary" id="fpeSave">${uiIcon("save")} Save profile</button>
      </div>
      <p class="fp-edit-status" id="fpeStatus" style="display:none;"></p>
    </div>`;

  // Wire the "Other…" reveal for the class-year select (the only field that still
  // has a free-text fallback — departments are a closed, admin-managed set).
  [["fpeClassYear", "fpeClassYearOther"]].forEach(([selId, otherId]) => {
    const sel = document.getElementById(selId), oth = document.getElementById(otherId);
    if (sel && oth) sel.addEventListener("change", () => { oth.classList.toggle("hidden", sel.value !== "__other"); if (sel.value === "__other") oth.focus(); });
  });
  // ── Username: tell them it's taken while they type, not after they save ──
  //
  // Purely advisory. The save still has to be allowed to refuse — the answer
  // this renders was true when the request returned and the handle can be
  // claimed a second later, so /api/students/self-submit stays the authority
  // (lib/students/username.server.ts). What this buys is that the common case
  // — a name somebody else already has — is discovered while the field is
  // still under the cursor.
  //
  // Typed straight into the field rather than only normalised on save: a person
  // who types "Ahmed Ali" should watch it become "ahmed-ali" and know that is
  // the handle they are getting, not find out afterwards.
  // The trailing-separator trim is not cosmetic: "Ahmed Taha!!" collapses to
  // "ahmed-taha-", which validateUsername rejects ("start and end with a letter
  // or a number"). Without it the field showed a handle, called it available,
  // and then the save refused the very value it had offered.
  //
  // Editor scope rather than inside the block below, because the banner
  // preview seeds itself from the same handle and the two must agree on what
  // "the handle they are typing" is.
  const canonHandle = (raw) =>
    String(raw || "").trim().replace(/^@+/, "").toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/[._-]{2,}/g, "-")
      .slice(0, 32)
      .replace(/^[._-]+|[._-]+$/g, "");

  const _uInput = document.getElementById("fpeUsername");
  const _uHint = document.getElementById("fpeUsernameHint");
  if (_uInput && _uHint) {
    const DEFAULT_HINT = "Letters, numbers, and . _ - — 3 to 32 characters.";
    const original = String(st.username || "").toLowerCase();
    let seq = 0; // only the newest reply may paint — replies can land out of order
    let timer = null;

    const setHint = (text, state) => {
      _uHint.textContent = text;
      _uHint.className = `fp-handle-hint${state ? ` is-${state}` : ""}`;
    };

    const check = async () => {
      const value = canonHandle(_uInput.value);
      if (!value) return setHint(DEFAULT_HINT, "");
      if (value === original) return setHint("This is your current username.", "ok");
      if (value.length < 3) return setHint("A bit longer — at least 3 characters.", "error");

      const mine = ++seq;
      setHint("Checking…", "");
      try {
        const headers = typeof window.apiAuthHeaders === "function" ? await window.apiAuthHeaders() : null;
        if (!headers) return setHint(DEFAULT_HINT, "");
        // An admin editing someone else's card has to be told about THAT
        // record's handle, not their own — the route only honours this for a
        // verified admin, so passing it is safe from any caller.
        const target = student._adminManaged && student._key && student._key !== "__new__"
          ? `&studentId=${encodeURIComponent(student._key)}` : "";
        const res = await fetch(`/api/students/username-check?u=${encodeURIComponent(value)}${target}`, { headers });
        const json = await res.json().catch(() => null);
        if (mine !== seq) return; // superseded by a later keystroke
        if (!json) return setHint(DEFAULT_HINT, "");
        // One question, one answer: can they have this name or not. The
        // consequences of a rename (the old handle goes back in the pool) are
        // real but they are not what someone mid-keystroke is asking, and a
        // paragraph under the field reads as a warning about a mistake.
        if (json.available) return setHint(`@${json.handle} is available.`, "ok");
        setHint(json.suggestion ? `@${json.handle} is taken — try @${json.suggestion}.` : (json.error || "Try another one."), "error");
      } catch (_) {
        // Offline or a blip — say nothing rather than accuse them of a
        // collision the server never reported.
        if (mine === seq) setHint(DEFAULT_HINT, "");
      }
    };

    _uInput.addEventListener("input", () => {
      clearTimeout(timer);
      setHint(DEFAULT_HINT, "");
      timer = setTimeout(check, 400);
    });
    _uInput.addEventListener("blur", () => {
      // Normalise what they see to what will actually be stored.
      const canon = canonHandle(_uInput.value);
      if (canon !== _uInput.value) _uInput.value = canon;
      clearTimeout(timer);
      check();
    });
  }

  // Changing the campus re-scopes the department list (and drops a department the
  // new campus doesn't offer, which is the prompt to pick a real one).
  const _genderSel = document.getElementById("fpeGender");
  const _deptSel = document.getElementById("fpeDepartment");
  if (_genderSel && _deptSel) {
    _genderSel.addEventListener("change", () => {
      _deptSel.innerHTML = deptSelOpts(_deptSel.value, _genderSel.value);
    });
  }

  // ── Tracks & Skills: dropdown multi-select (mirrors the Create Profile
  // pickers). The user's existing values come in pre-selected; the menu lists
  // every known value with the chosen ones checked, plus a row to add a custom
  // one. Selections render as removable chips beneath the button.
  //
  // One implementation drives both. Skills used to have no editor at all, and
  // hand-rolling a second copy of this is how the two would drift.
  function wireMultiPicker(cfg) {
    const wrap = document.getElementById(cfg.chipsId);
    const btn = document.getElementById(cfg.btnId);
    const menu = document.getElementById(cfg.menuId);
    const otherInput = document.getElementById(cfg.otherId);
    const otherAdd = document.getElementById(cfg.otherAddId);
    if (!wrap || !btn || !menu || !otherInput || !otherAdd) return;

    const get = () => st[cfg.key];
    const has = (v) => get().some((x) => x.toLowerCase() === v.toLowerCase());

    // Known pool = every value already on the site + whatever this user has.
    const pool = () => {
      const byKey = new Map();
      const add = (v) => { const c = String(v || "").replace(/\s+/g, " ").trim(); if (c && !byKey.has(c.toLowerCase())) byKey.set(c.toLowerCase(), c); };
      cfg.pool().forEach(add);
      get().forEach(add);
      return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
    };

    const updateLabel = () => {
      const ph = btn.querySelector(".track-select-placeholder");
      if (!ph) return;
      const n = get().length;
      ph.textContent = n === 0 ? cfg.emptyLabel : `${n} ${cfg.noun}${n > 1 ? "s" : ""} selected`;
      ph.classList.toggle("has-value", n > 0);
    };

    const renderChips = () => {
      wrap.innerHTML = get().length
        ? get().map((t, i) => `<span class="chip is-editable">${esc(t)}<button type="button" class="chip-x" data-i="${i}" aria-label="Remove">${uiIcon("x", { size: 13 })}</button></span>`).join("")
        : `<span class="fp-muted">${esc(cfg.emptyChips)}</span>`;
      wrap.querySelectorAll(".chip-x").forEach((b) => b.addEventListener("click", () => {
        // Keep the typed query — removing a chip shouldn't reset the list.
        get().splice(+b.dataset.i, 1); renderChips();
        renderMenu(searchInput ? searchInput.value : ""); updateLabel();
      }));
    };

    // Both pools this picker serves run to well over a hundred entries (the
    // faculty track catalogue, the curated skills list), so the menu carries a
    // search box and `filter` is what's typed into it.
    const searchInput = menu.querySelector(".track-menu-search input");

    const renderMenu = (filter = "") => {
      const searchRow = menu.querySelector(".track-menu-search");
      const otherRow = menu.querySelector(".track-menu-other");
      menu.querySelectorAll(".track-option").forEach((el) => el.remove());
      menu.querySelectorAll(".track-empty").forEach((el) => el.remove());
      const q = String(filter).trim().toLowerCase();
      const frag = document.createDocumentFragment();
      // cfg.groupOf lets the Tracks picker also match a department name, so
      // "civil" finds the Civil tracks (portal.js publishes window.trackGroupOf).
      const groupOf = cfg.groupOf || (() => "");
      const matches = pool().filter((t) => !q
        || t.toLowerCase().includes(q)
        || groupOf(t).toLowerCase().includes(q));
      matches.forEach((t) => {
        const row = document.createElement("label");
        row.className = "track-option";
        row.innerHTML = `<input type="checkbox" value="${esc(t)}" ${has(t) ? "checked" : ""}> <span>${esc(t)}</span>`;
        row.querySelector("input").addEventListener("change", (e) => {
          if (e.target.checked) { if (!has(t)) get().push(t); }
          else st[cfg.key] = get().filter((x) => x.toLowerCase() !== t.toLowerCase());
          renderChips(); updateLabel();
        });
        frag.appendChild(row);
      });
      if (!matches.length) {
        const empty = document.createElement("p");
        empty.className = "track-empty";
        empty.textContent = q ? `No ${cfg.noun} matches “${String(filter).trim()}”. Add it below.` : `No ${cfg.noun}s yet.`;
        frag.appendChild(empty);
      }
      menu.insertBefore(frag, otherRow);
      if (searchRow && !menu.contains(searchRow)) menu.insertBefore(searchRow, menu.firstChild);
    };
    if (searchInput) searchInput.addEventListener("input", () => renderMenu(searchInput.value));

    const addCustom = () => {
      String(otherInput.value || "")
        .split(",").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)
        .forEach((t) => { if (!has(t)) get().push(t); });
      otherInput.value = "";
      renderMenu(); renderChips(); updateLabel();
    };
    otherAdd.addEventListener("click", addCustom);
    otherInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } });

    // Open/close the dropdown (click outside closes).
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { renderMenu(); if (searchInput) { searchInput.value = ""; searchInput.focus(); } }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#" + cfg.selectId)) { menu.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); }
    });

    renderChips();
    updateLabel();
  }

  wireMultiPicker({
    key: "tracks", noun: "track",
    emptyLabel: "Select your track(s)…", emptyChips: "No tracks yet.",
    selectId: "fpeTrackSelect", btnId: "fpeTrackBtn", menuId: "fpeTrackMenu",
    otherId: "fpeTrackOther", otherAddId: "fpeTrackOtherAdd", chipsId: "fpeTracks",
    pool: _knownTrackPoolJS,
    groupOf: (t) => (typeof window.trackGroupOf === "function" ? window.trackGroupOf(t) : ""),
  });
  wireMultiPicker({
    key: "skills", noun: "skill",
    emptyLabel: "Add your skills…", emptyChips: "No skills yet.",
    selectId: "fpeSkillSelect", btnId: "fpeSkillBtn", menuId: "fpeSkillMenu",
    otherId: "fpeSkillOther", otherAddId: "fpeSkillOtherAdd", chipsId: "fpeSkills",
    pool: _knownSkillPoolJS,
  });

  // Campus / department / class year here are plain <select>s and were the only
  // controls on this panel still opening as a bare system menu. portal.js owns
  // the themed dropdown; it's a module, so it hands it over on window.
  if (typeof window.enhanceSelectsIn === "function") {
    window.enhanceSelectsIn(document.getElementById("fpAbout"));
  }

  const readSel = (selId, otherId) => {
    const sel = document.getElementById(selId);
    if (sel && sel.value === "__other") { const o = document.getElementById(otherId); return o ? o.value.trim() : ""; }
    return sel ? sel.value : "";
  };

  // ── The banner is a preview, not a fixture ──────────────────────────────
  // default-cover.js draws the header out of the record itself — the name, the
  // department chip, the class year, a monogram, and a colour family seeded
  // from the handle — and on THIS page every one of those is a field under the
  // cursor. Painted once when the editor opened, the header sat there showing
  // the empty seed for as long as the form was being filled in, and only became
  // the person's own banner after a save; the create form's header was blank
  // beside a form full of their details. Repainting as they type makes it what
  // it looks like: a picture of the profile they are about to save.
  //
  // TWO SPEEDS, on purpose. The text (name, chip, year, monogram) follows every
  // keystroke — that is the thing being typed, and anything slower reads as lag.
  // The SEED does not: the handle decides the colour family and the circuit, so
  // following it per keystroke would re-roll the whole artwork eight times while
  // someone types "shehawey". It settles on a pause instead, which is also when
  // the handle is a whole word rather than a prefix of one.
  const _coverEl = document.getElementById("fpCover");
  // What the banner is seeded from, at rest. Starts at the value the read-only
  // painter used (defaultCoverData's own fallback chain) so opening the editor
  // doesn't re-roll a banner the person is already looking at.
  const seedNow = () => canonHandle((document.getElementById("fpeUsername") || {}).value)
    || st.username
    || student.slug
    || (student._key && student._key !== "__new__" ? student._key : "")
    || student.id
    || canonHandle((document.getElementById("fpeName") || {}).value);
  let _coverSeed = seedNow();
  let _seedTimer = null;

  const paintHeader = () => {
    // The header outlives this editor — #fpCover, #fpName and #fpAvatar belong
    // to the profile page itself — and a queued settle does not know that Save
    // or Cancel has already put the read-only page back. Repainting then would
    // write a dead form's values, or a blank name, over a live record. The
    // editor's own field is the proof it is still mounted.
    const nameEl = document.getElementById("fpeName");
    if (!nameEl) return;
    const nameV = (nameEl.value || "").trim();
    // The scope fields an owner may not change aren't on the form for them —
    // read those off the record so their header keeps its chip and its year.
    const deptV = canEditScope ? readSel("fpeDepartment", "fpeDepartmentOther") : (student.department || "");
    const yearV = canEditScope ? readSel("fpeClassYear", "fpeClassYearOther") : (student.classYear || "");

    if (_coverEl && typeof window.defaultCoverData === "function"
      && typeof window.renderDefaultCover === "function") {
      const data = window.defaultCoverData({ name: nameV, department: deptV, classYear: yearV });
      if (data) {
        // Set after the fact rather than passed in: defaultCoverData falls back
        // to the NAME for a profile with no handle yet, and that is the
        // per-keystroke re-roll this exists to avoid.
        data.key = _coverSeed;
        window.renderDefaultCover(_coverEl, data);
      }
    }

    // The rest of the header, for the same reason: the name and the department
    // line sit directly beneath the banner, so a banner that updated on its own
    // just moved the contradiction down two rows — the block read "Mohamed
    // Adel" across the top and the old name under the avatar.
    setEl("fpName", nameV);
    setHtml("fpSub", [deptAbbrHtml(deptV), yearV ? esc(`Class of ${yearV}`) : ""].filter(Boolean).join(" · "));
    // Initials only while the circle IS the placeholder: a photo — stored, or
    // one just picked in this session (the picker below stamps `has-img`) — is
    // painted as a background and must not have letters written back over it.
    // Written through setAvatarInitials because the camera button lives in this
    // very element and a textContent write would take it out with the letters.
    const avEl = document.getElementById("fpAvatar");
    if (avEl && !student.photo && !avEl.classList.contains("has-img")) {
      setAvatarInitials(avEl, (nameV || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase());
    }
    // NOT the @handle row: it is a copy-link button and the address it copies is
    // the one that resolves today, not the one being typed. What the typed
    // handle will become is answered under the field itself, by the availability
    // hint.
  };

  const settleSeed = () => {
    const next = seedNow();
    if (next === _coverSeed) return;
    _coverSeed = next;
    paintHeader();
  };

  if (_coverEl) {
    ["fpeName", "fpeUsername"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => {
        paintHeader();
        clearTimeout(_seedTimer);
        _seedTimer = setTimeout(settleSeed, 400);
      });
      // Leaving the field is a pause by any measure — and the username input
      // normalises itself on blur, so this repaints from the settled value.
      el.addEventListener("blur", () => { clearTimeout(_seedTimer); settleSeed(); });
    });
    // The themed dropdowns dispatch a bubbling `change` on the real <select>
    // (enhanceSelect in portal.js), so these fire for the styled menu too.
    ["fpeDepartment", "fpeClassYear", "fpeGender"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", paintHeader);
    });
    const _yearOther = document.getElementById("fpeClassYearOther");
    if (_yearOther) _yearOther.addEventListener("input", paintHeader);
    // The editor's own first paint: openFullProfile drew the banner from the
    // record, which for a brand-new profile is the empty seed.
    paintHeader();
  }

  // ── Profile photo editing (camera button over the avatar) ───────────────
  // The picked file is held until Save; the hero shows an instant local preview.
  // Only the avatar: the banner beside it is generated from the record and has
  // no upload of its own (default-cover.js).
  const imgState = { photoFile: null };
  const avatar = document.getElementById("fpAvatar");
  // Inject a camera button + hidden file input onto the avatar once.
  const addPicker = (host) => {
    if (!host || host.querySelector(".fp-cam")) return;
    host.classList.add("fp-editable-img");
    const inp = document.createElement("input");
    // `hidden-file`, not display:none: the camera button opens this input with
    // .click(), and an input that isn't rendered is the case mobile Safari and
    // several Android in-app browsers refuse to open a picker for — the camera
    // would look tappable and do nothing on the phone. See style.css.
    inp.type = "file"; inp.accept = "image/*"; inp.className = "fp-cam-input hidden-file";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "fp-cam"; btn.setAttribute("aria-label", "Change photo");
    btn.innerHTML = uiIcon("camera", { size: 16 });
    btn.addEventListener("click", (e) => { e.stopPropagation(); inp.click(); });
    inp.addEventListener("change", async () => {
      const file = inp.files && inp.files[0];
      if (!file || !file.type.startsWith("image/")) return;
      // The upload pipeline (window.uploadProfileImage) compresses to WebP before
      // sending, so big phone photos are fine — they shrink dramatically. Only
      // reject files so large that decoding them into a canvas could hang/OOM.
      if (file.size > 25 * 1024 * 1024) { alert("Image is too large (over 25 MB). Please pick a smaller one."); inp.value = ""; return; }
      // Let the user choose WHICH part of the photo is kept, at the exact shape
      // the profile renders (a 1:1 circle). The file that comes back IS the
      // crop, so nothing is left for `background-size: cover` to decide.
      // Cancelling returns null — keep whatever image was already there.
      let picked = file;
      if (typeof window.cropImageForUpload === "function") {
        picked = await window.cropImageForUpload(file, "avatar");
      }
      // Always clear the input: without it, re-picking the same file after a
      // cancel fires no `change` event and the picker looks dead.
      inp.value = "";
      if (!picked) return;
      imgState.photoFile = picked;
      const url = URL.createObjectURL(picked);
      // .fp-avatar carries no background-size of its own (the read-only render
      // uses the `background` shorthand), so a bare backgroundImage preview
      // tiled the picture at full size — set the sizing inline for it. Also
      // drop the initials text the photo is replacing — text nodes only, since
      // the camera button and file input are children too.
      host.style.backgroundImage = `url("${url}")`;
      host.style.backgroundSize = "cover";
      host.style.backgroundPosition = "center";
      host.style.backgroundRepeat = "no-repeat";
      Array.from(host.childNodes).forEach((n) => { if (n.nodeType === 3) host.removeChild(n); });
      host.classList.add("has-img");
    });
    host.appendChild(inp); host.appendChild(btn);
  };
  addPicker(avatar);

  // Cancel → for an existing profile, back to its read-only view; for a brand-new
  // profile (nothing to show yet) leave to the yearbook instead. Admin add/edit
  // flows also release the portal's admin flags so the admin's NEXT save (e.g.
  // of their own profile) doesn't land on someone else's record.
  document.getElementById("fpeCancel").addEventListener("click", () => {
    _fpEditing = false;
    if (typeof window._exitAdminProfileEdit === "function") window._exitAdminProfileEdit();
    if (student._isNewProfile) {
      closeFullProfile();
      switchMode(_fpReturnMode || "yearbook");
      return;
    }
    openFullProfile(student, { fromHistory: true });
    try { history.replaceState({ mode: "profile" }, "", modeToPath("profile")); } catch (_) {}
  });

  // Save → persist via portal, then re-render the read-only page in place.
  document.getElementById("fpeSave").addEventListener("click", async () => {
    const statusEl = document.getElementById("fpeStatus");
    const fail = (m) => { statusEl.style.display = ""; statusEl.textContent = m; statusEl.className = "fp-edit-status is-error"; };
    if (typeof window.saveProfileInline !== "function") return fail("Editor unavailable — please reload.");
    const fields = {
      name: document.getElementById("fpeName").value.trim(),
      // Sent as typed — the server normalises and validates it, and is the only
      // thing that may decide a handle is free (username.server.ts). Sending it
      // even when unchanged is harmless: ensureUsername treats "same as current"
      // as a no-op rather than a rename.
      username: (document.getElementById("fpeUsername") || {}).value || "",
      // Scope fields ride along only when this editor is allowed to change them
      // (admin add/edit); for an owner they stay exactly as they are, which is
      // also all firestore.rules would accept.
      gender: canEditScope ? (document.getElementById("fpeGender") || {}).value || "" : (student.gender || ""),
      department: canEditScope ? readSel("fpeDepartment", "fpeDepartmentOther") : (student.department || ""),
      classYear: canEditScope ? readSel("fpeClassYear", "fpeClassYearOther") : (student.classYear || ""),
      tracks: st.tracks,
      ...(skillsKnown ? { skills: st.skills } : {}),
      social: {
        linkedin: document.getElementById("fpeLinkedin").value.trim(),
        github: document.getElementById("fpeGithub").value.trim(),
        whatsapp: document.getElementById("fpeWhatsapp").value.trim(),
        facebook: document.getElementById("fpeFacebook").value.trim(),
      },
    };
    // Admin add/edit carries the assigned Gmail (links the card on sign-in).
    const emailEl = document.getElementById("fpeEmail");
    if (emailEl) fields.email = emailEl.value.trim();
    statusEl.style.display = ""; statusEl.className = "fp-edit-status"; statusEl.textContent = "Saving…";

    // Upload any newly-picked images first, remembering the old keys so we can
    // delete them after the profile save succeeds (so we never orphan the live
    // image if the save fails).
    const oldPhoto = student.photo || "";
    // The cover this record may still carry from before covers were removed.
    // The save writes "" for it server-side, so the object it points at is
    // about to belong to nobody — delete it on the way past.
    const oldCover = student.cover || "";
    try {
      // The R2 key comes back from /api/upload — the client no longer picks it
      // (that let any signed-in account overwrite any object in the bucket).
      if (imgState.photoFile && typeof window.uploadProfileImage === "function") {
        statusEl.textContent = "Uploading photo…";
        fields.photo = await window.uploadProfileImage(imgState.photoFile);
      }
    } catch (e) {
      return fail("Image upload failed: " + (e.message || e));
    }

    statusEl.textContent = "Saving…";
    const res = await window.saveProfileInline(fields);
    if (!res.ok) {
      // A rejected handle belongs under the handle field, where the person can
      // act on it — not only in the status line at the foot of a form they may
      // have scrolled past.
      if (res.field === "username") {
        const uEl = document.getElementById("fpeUsername");
        const uHint = document.getElementById("fpeUsernameHint");
        if (uHint) { uHint.textContent = res.error; uHint.className = "fp-handle-hint is-error"; }
        if (uEl) { uEl.focus(); uEl.select(); }
      }
      return fail(res.error || "Save failed.");
    }
    statusEl.textContent = res.live ? "Saved ✓" : "Submitted for approval ✓";

    // Save succeeded — clean up replaced images from Cloudflare (best-effort).
    if (typeof window.deleteProfileImage === "function") {
      if (fields.photo && oldPhoto && oldPhoto !== fields.photo) window.deleteProfileImage(oldPhoto);
      // Unconditional, unlike the photo: the save cleared the field outright,
      // so there is no "replaced by" to compare against — only a bucket object
      // nothing points at any more. Bucket-relative keys only; a record from
      // the era of absolute URLs isn't ours to delete.
      if (oldCover && !String(oldCover).startsWith("http")) window.deleteProfileImage(oldCover);
    }
    // Re-render the read-only profile with the saved values (no nav jump).
    _fpEditing = false;
    // Admin add/edit: the flags were consumed by the save; land on the yearbook
    // where the refreshed grid shows the added/updated card.
    if (student._adminManaged) {
      setTimeout(() => { closeFullProfile(); switchMode("yearbook"); }, 500);
      return;
    }
    const canonTracks = (res.profile && res.profile.tracks) || fields.tracks;
    const updated = Object.assign({}, student, fields, {
      track: canonTracks, tracks: canonTracks,
      // The server settles the handle (it may normalise what was typed), and
      // the profile URL is built from it — so the re-render below has to use
      // the STORED value, not the requested one, or the address bar is
      // corrected to a handle that was never claimed.
      username: (res.profile && res.profile.username) || fields.username || student.username || "",
      department: (res.profile && res.profile.department) || fields.department,
      photo: fields.photo != null ? fields.photo : student.photo,
      // Mirrors what the server just stored, so the re-render below doesn't
      // hand the record its old cover back.
      cover: "",
      // A brand-new card has just been created server-side; carry its real id
      // and owner back onto the record so the re-render below is a live
      // profile (Edit button, project tab) rather than the "__new__" seed.
      ...(res.studentId ? { _key: res.studentId, id: res.studentId, _isNewProfile: false } : {}),
      ...(window.__myUid ? { ownerUid: student.ownerUid || window.__myUid } : {}),
    });
    setTimeout(() => {
      openFullProfile(updated, { fromHistory: true });
      try { history.replaceState({ mode: "profile" }, "", modeToPath("profile")); } catch (_) {}
      // Registration is finished and the card is live. The one thing still
      // missing is the graduation project, and this is the moment they're
      // already thinking about it — ask here rather than hoping they come
      // back to the tab. portal.js only sets offerProject when auto-approve
      // is on and they have no project yet.
      if (res.offerProject && typeof window.openGpChooser === "function") {
        setTimeout(() => window.openGpChooser({ student: updated }), 450);
      }
    }, 500);
  });

  // Hide the read-only Tracks/Skills/Social sections + the project tab while editing.
  ["fpTracksWrap", "fpSkillsWrap", "fpSocialWrap"].forEach((id) => { const el = document.getElementById(id); if (el) el.style.display = "none"; });
}
function fpShowTab(tab) {
  document.querySelectorAll(".fp-tab").forEach((b) => b.classList.toggle("active", b.dataset.fptab === tab));
  const about = document.getElementById("fpAbout");
  const proj = document.getElementById("fpProject");
  if (about) about.style.display = tab === "about" ? "" : "none";
  if (proj) proj.style.display = tab === "project" ? "" : "none";
}
function initFullProfile() {
  const back = document.getElementById("fpBack");
  // Step ONE entry back through history; popstate replays whatever's underneath
  // (a section, or another profile). Symmetric, like a normal page.
  if (back) back.addEventListener("click", () => {
    if (_fpEditing) {
      // Cancel inline edit → back to the read-only profile (no nav step).
      _fpEditing = false;
      if (typeof window._exitAdminProfileEdit === "function") window._exitAdminProfileEdit();
      if (_openProfileStudent) openFullProfile(_openProfileStudent, { fromHistory: true });
      try { history.replaceState({ mode: "profile" }, "", modeToPath("profile")); } catch (_) {}
      return;
    }
    if (window.history.length > 1) history.back();
    else if (typeof switchMode === "function") switchMode(_fpReturnMode || "yearbook");
  });
  document.querySelectorAll(".fp-tab").forEach((b) => {
    b.addEventListener("click", () => fpShowTab(b.dataset.fptab));
  });
  // The 404's way out. A real navigation, not history.back(): whatever is
  // behind a dead link is not necessarily this site, and "Back" out of a link
  // someone sent you should not leave.
  const missBtn = document.getElementById("fpMissingBtn");
  if (missBtn) missBtn.addEventListener("click", () => {
    closeFullProfile();
    if (typeof switchMode === "function") switchMode("yearbook");
  });
  // Tapping the handle copies the profile's link. Built from profilePath()
  // rather than read off location.href so it is the canonical /profile/<handle>
  // even in the instant before syncProfileUrlToCanonical has corrected an
  // arrival on an older id — a link you hand someone should be the one that
  // survives, not the one you happened to walk in on.
  const handleBtn = document.getElementById("fpHandleBtn");
  if (handleBtn) handleBtn.addEventListener("click", async () => {
    if (!_openProfileStudent) return;
    const url = location.origin + profilePath(_openProfileStudent);
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch (_) {
      // Clipboard API needs a secure context and can be denied outright.
      // The textarea fallback is what keeps the button honest on the browsers
      // (and the http:// previews) where it isn't there.
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:-1000px;opacity:0;";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_e) {}
    }
    if (copied) {
      handleBtn.classList.add("is-copied");
      clearTimeout(handleBtn._copyTimer);
      handleBtn._copyTimer = setTimeout(() => handleBtn.classList.remove("is-copied"), 1600);
      if (typeof showToast === "function") showToast("Profile link copied");
    } else if (typeof showToast === "function") {
      // Never fail silently — the URL is right there to copy by hand.
      showToast(url);
    }
  });
}
// Write `html` into `el` only when it differs from what this helper last wrote.
//
// Assigning innerHTML always destroys every node under the element and builds
// new ones — restarting CSS animations, dropping focus and any open native
// popup, and re-fetching every <img>. A warm load applies THREE payloads in the
// first second (bundled fallback → offline cache → live Firebase), and the
// second and third almost always produce byte-identical markup, so the filter
// panels and chip rows were being torn down and rebuilt twice for nothing. That
// is what made the class-year chips and the project counts flicker on reload.
//
// The comparison is against what we last WROTE, not against `el.innerHTML`:
// reading innerHTML back gives the browser's re-serialisation of the DOM, whose
// attribute quoting and entity escaping don't match the template string, so the
// guard would never hit.
function setHtmlIfChanged(el, html) {
  if (!el || el.__lastHtml === html) return false;
  el.__lastHtml = html;
  el.innerHTML = html;
  return true;
}

// ── A CARD's entrance plays once, not on every visit to the tab ─────────────
// switchMode() shows one section with display:block and hides the rest with
// display:none, and per the CSS Animations spec a display change RESTARTS every
// animation on the element and its descendants. So every single visit to the
// yearbook replayed the entrance on all 29 student cards, and every visit to
// Projects on all 9 project cards (both measured in Chrome): the whole grid
// dropped back to opacity 0 and staggered itself in again although not one node
// had changed and every photo was already decoded. That is the flicker — the
// DOM was innocent, the animation wasn't.
//
// Once a card's entrance has finished — or was cut short by leaving the tab,
// which fires animationcancel — it is pinned with `animation: none`, so coming
// back paints the cards exactly where they were. Genuinely new cards (a filter
// or search change rebuilds the grid) are new elements with no pin, so they
// still animate in.
//
// The SECTION is the opposite case and is deliberately not pinned: its entrance
// is playSectionTransition(), applied per navigation rather than per display
// flip, so it is meant to play every single time. See below.
const ENTRANCE_ANIMATIONS = new Set(["fadeInUp", "fadeInDown", "cardIn"]);
// Only the cards. The SECTIONS used to be here too, back when their entrance
// was a CSS rule that the display flip restarted; their entrance is now
// playSectionTransition() below, which is driven by the navigation itself and
// is supposed to play every time. Modals, menus and the filter sheet rebuild or
// re-flag their DOM on every open, so their own entrances are left alone.
const ENTRANCE_ONE_SHOT_SEL = ".student-card, .project-card";
function pinEntranceAnimation(e) {
  const el = e.target;
  if (!(el instanceof Element) || !ENTRANCE_ANIMATIONS.has(e.animationName)) return;
  if (!el.matches(ENTRANCE_ONE_SHOT_SEL)) return;
  el.style.animation = "none";
}
document.addEventListener("animationend", pinEntranceAnimation, true);
document.addEventListener("animationcancel", pinEntranceAnimation, true);

// ── The navigation animation ────────────────────────────────────────────────
// One animation per navigation, on the section that just appeared. Everything
// about the old arrangement was inside-out: the entrance lived in CSS on the
// section, so it fired whenever `display` flipped — which is not the same event
// as "the user navigated". It replayed on every re-show (the flicker), so it
// was pinned one-shot to stop that, and then the site animated on the first
// visit to a tab and never again. Both symptoms, one cause.
//
// Driven from switchMode instead, so it fires on the navigation and only on the
// navigation: swipes, nav clicks, ← →, Back/Forward — every time, forever.
const _reduceMotion = window.matchMedia
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : { matches: false };

// Set by the gesture/key that caused the switch, so the section can enter from
// the side the content came from. Consumed (and cleared) by the next transition
// — a direction only ever describes the navigation that set it.
let _navDirection = null;
let _switchingTimer = 0;
let _firstTransition = true;
const MODE_TRANSITION_MS = 300;

function navDirectionBetween(prevMode, mode) {
  // A cold load has no previous tab to have come from, so it never slides
  // sideways — whatever the URL was. `currentMode` starts at "home", which used
  // to make a reload of /yearbook enter from the right as though the user had
  // just swiped there, while a reload of / (home → home) got no entrance at all.
  // One neutral settle, the same on every route.
  if (_firstTransition) return null;
  if (_navDirection) return _navDirection;
  // Home / Yearbook / Projects sit in a row, so moving between them has a
  // direction. Anything else (a portal page, a profile) is not part of that
  // row and gets the plain vertical entrance.
  const from = MODES.indexOf(prevMode), to = MODES.indexOf(mode);
  if (from < 0 || to < 0 || from === to) return null;
  return to > from ? "next" : "prev";
}

// ── How a grid of NEW cards arrives ─────────────────────────────────────────
// Only the first screen is staggered. Animating a card below the fold is work
// the browser does for something nobody can see, and 29 of those (each one a
// backdrop-filter pane being re-blurred per frame) is what made the yearbook
// feel heavy on the way in. Cards past the cap are simply in place by the time
// they are scrolled to. The delay is capped as well, so the last visible card
// starts within ~0.4s of the first however wide the screen is.
const CARD_STAGGER_STEP = 0.035; // seconds between neighbours
const CARD_STAGGER_MAX = 11;     // …after which they all share the last delay
const CARD_STAGGER_MS = 420;

// How many cards take part. Capped independently of firstScreenCardCount(),
// which is sized for photo warming and reaches 20+ on a wide laptop: past a
// dozen the stagger is no longer a sequence anyone can follow, just more
// elements moving at once. A project card is twice the size of a student card,
// so a screen holds fewer of them — and firstScreenCardCount reads the
// YEARBOOK's columns, which is why that one is a flat number.
const yearbookStaggerLimit = () => Math.min(firstScreenCardCount(), 12);
const PROJECT_STAGGER_LIMIT = 6;

function staggerCardIn(card, i, limit) {
  if (i >= limit) return;
  card.style.animation = `cardIn ${CARD_STAGGER_MS}ms cubic-bezier(0.22, 1, 0.36, 1) both`;
  card.style.animationDelay = `${Math.min(i, CARD_STAGGER_MAX) * CARD_STAGGER_STEP}s`;
}

// The same entrance, on cards that are already there — opening the tab is meant
// to deal the grid out every time, not only the first time (owner's call). The
// DOM is deliberately NOT rebuilt for it: the grid keeps its nodes, its decoded
// photos and its scroll position, and only the animation is replayed. That is
// the whole difference between this and what the entrance used to do, which was
// to throw 29 cards away and build 29 new ones on every visit.
//
// Only ever from a FRESH entry into the tab. A Back/Forward replay (returning
// from a card or a profile) must still land on the grid exactly as it was left —
// re-dealing it there is what made closing a card look like a page reload.
function replayCardStagger(gridId, sel, limit) {
  const grid = document.getElementById(gridId);
  if (!grid || _reduceMotion.matches || !_gridsRevealed) return;
  const cards = Array.from(grid.querySelectorAll(`:scope > ${sel}`)).slice(0, limit);
  if (!cards.length) return;
  // Clear first (each card was pinned with `animation: none` when its last
  // entrance ended), then ONE reflow for the whole grid, then re-arm. Reading
  // layout per card instead would be a forced synchronous layout per card.
  cards.forEach((c) => { c.style.animation = "none"; });
  void grid.offsetWidth;
  cards.forEach((c, i) => staggerCardIn(c, i, limit));
}

const clearModeView = (n) =>
  n.classList.remove("mode-view", "mode-view-next", "mode-view-prev");

function playSectionTransition(el, prevMode, mode) {
  const dir = navDirectionBetween(prevMode, mode);
  const wasBootstrapped =
    _firstTransition && document.documentElement.classList.contains(`route-${mode}`);
  _navDirection = null;
  _firstTransition = false;
  if (!el || _reduceMotion.matches) return;
  // boot.js already had this section on screen before script.js parsed, so the
  // user has been looking at it for the better part of a second. Fading it in
  // from nothing now would be the page re-entering after it had arrived. The
  // entrance it does get is the real one: the skeletons dissolving into cards.
  if (wasBootstrapped) return;

  // Clear the previous transition wherever it landed: a switch that interrupts
  // a switch cancels the cleanup timer below, and a hidden section left holding
  // `will-change` is a compositing layer the GPU keeps for nothing.
  document.querySelectorAll(".mode-view").forEach(clearModeView);
  // Reading layout between the removal and the re-add is what restarts the
  // animation; without it the class list ends the frame unchanged and nothing
  // replays. (Cheap: one style recalc on an element that was just shown.)
  void el.offsetWidth;
  el.classList.add("mode-view");
  if (dir) el.classList.add(dir === "next" ? "mode-view-next" : "mode-view-prev");

  // Take the classes off once it has played: `will-change` on a section that is
  // no longer animating is a compositing layer the GPU holds for nothing. One
  // timer, restarted by a switch that interrupts a switch — and the sweep above
  // catches whatever an interrupted one left behind.
  clearTimeout(_switchingTimer);
  _switchingTimer = setTimeout(() => clearModeView(el), MODE_TRANSITION_MS + 40);
}

function setEl(id, t) { const el = document.getElementById(id); if (el) el.textContent = t; }
// Same, for a line built out of already-escaped pieces (e.g. a department <abbr>).
function setHtml(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }
function fpBlock(wrapId, innerId, html) {
  const wrap = document.getElementById(wrapId), inner = document.getElementById(innerId);
  // Guarded: these blocks (tracks, skills, social) are re-rendered on each of
  // the three passes one profile open costs, and a plain innerHTML assignment
  // re-fetches every social icon each time.
  if (inner) setHtmlIfChanged(inner, html);
  if (wrap) wrap.style.display = html ? "" : "none";
}

// content-plan.md §4.6, same reasoning as the yearbook's.
function projectsEmptyMessage() {
  const campus = campusLabel(currentCampus);
  const other = CAMPUSES.find((c) => c.gender !== currentCampus);
  if (!campusProjects().length) {
    const otherN = other ? campusProjects(other.gender).length : 0;
    return otherN
      ? `No graduation projects from the ${campus} campus yet — there ${otherN === 1 ? "is" : "are"} ${otherN} on the ${other.label} campus.`
      : `No graduation projects from the ${campus} campus yet.`;
  }
  return "No projects match these filters yet.";
}

// content-plan.md §4.5: an empty state has to say what to do next, and it has to
// know WHY it is empty — "no results" reads as a broken site when the real
// answer is "you're on the other campus" or "this cohort hasn't joined yet".
function yearbookEmptyMessage() {
  const campus = campusLabel(currentCampus);
  const other = CAMPUSES.find((c) => c.gender !== currentCampus);
  const inCampus = campusStudents().length;
  const filtersOn = FILTER_DIMENSIONS.some((dim) => yearbookFilter[dim.key].size > 0);
  if (!inCampus) {
    const otherN = other ? campusStudents(other.gender).length : 0;
    if (!STUDENTS || !STUDENTS.length) return "Couldn't load the yearbook just now. Refresh in a moment.";
    return otherN
      ? `No one from the ${campus} campus has joined yet — but there ${otherN === 1 ? "is" : "are"} ${otherN} on the ${other.label} campus.`
      : `No one from the ${campus} campus has joined yet. If that's your campus, you'd be the first.`;
  }
  if (currentSearchQuery) {
    return other
      ? `No one by that name — on the ${campus} campus, at least. Check the ${other.label} tab.`
      : "No one by that name.";
  }
  if (filtersOn) return "No one matches these filters. Try widening the class year or clearing a department.";
  return "No students found.";
}

// What a yearbook card actually PAINTS — the fields below are the only ones that
// can change a rendered card. Serialised in a fixed order (never rely on object
// key order: `social` is rebuilt from a fresh payload each time, which is also
// why socialEntriesFor sorts) so an unchanged grid always produces a
// byte-identical string.
function yearbookRenderSignature(list) {
  const social = (s) => socialEntriesFor(s).map(([k, v]) => `${k}=${v}`).join(",");
  return JSON.stringify([
    // The admin delete button is part of the card, so gaining/losing admin
    // rights has to invalidate the grid.
    !!(window.__isAdmin && typeof window.adminDeleteStudent === "function"),
    list.map((s) => [
      studentKey(s), s.name, s.photo, s.university, (s.tracks || []).join("|"), social(s),
    ]),
  ]);
}

function renderYearbook(list = campusStudents(), animate = true) {
  const grid = document.getElementById("studentsGrid");
  const noResults = document.getElementById("noResults");
  if (!grid) return;

  // Still loading: leave the markup skeletons exactly where they are. Two
  // separate reasons, both meaning "what we'd paint now is not what the user
  // will end up looking at" —
  //   • the screen hasn't been released yet (data not final, or the first
  //     screen of photos still decoding — see maybeRevealGrids), or
  //   • there is nothing to show and no payload has settled, which used to
  //     flash "Couldn't load the yearbook just now" and stand blank for a
  //     second and a half before the cards arrived.
  if (!_gridsRevealed) return;
  if (list.length === 0 && !_dataSettled) return;

  // ── Don't rebuild a grid that would come out identical ──────────────────
  // A warm load renders three times in the first second — the bundled fallback
  // data, then the offline cache, then the live Firebase payload — and each
  // pass used to throw every card away and build a new one. Every photo went
  // back to its coloured initials and faded in again, so the faces visibly
  // blinked two or three times on the way in. (Measured on a 390px viewport:
  // three full rebuilds, loaded images dropping 102 -> 96 at each one.)
  //
  // The later payloads almost always carry the SAME students, so compare what
  // the cards would paint and keep the DOM — and with it the already-decoded
  // <img> elements, the scroll position, and the entrance animation, which
  // used to restart on every pass.
  // The empty grid never takes this path: two different filter states both
  // matching nobody share a signature but not the message under them.
  const sig = yearbookRenderSignature(list);
  if (list.length > 0 && grid.dataset.sig === sig && gridCardCount(grid) === list.length) {
    grid.dataset.dbv = String(_dbVersion);
    // The DOM is right, but these cards close over student objects from the
    // PREVIOUS payload — applyDbPayload rebuilds STUDENTS from scratch, so
    // those are now detached copies. Re-point each card at its live record so
    // opening a card (or deleting one) acts on current data.
    list.forEach((student, i) => {
      const card = grid.children[i];
      if (!card) return;
      card._student = student;
      card._tracks = student.tracks || [];
    });
    return;
  }
  grid.dataset.sig = sig;

  grid.innerHTML = "";
  grid.dataset.dbv = String(_dbVersion); // rendered against the current data

  if (list.length === 0) {
    noResults.style.display = "block";
    noResults.textContent = yearbookEmptyMessage();
    return;
  }
  noResults.style.display = "none";

  // Cards animate in when this render is building them: the first reveal, a
  // filter or search change, a campus switch. Arriving at the tab with the same
  // cards already in place does NOT come through here — the DOM is kept and the
  // entrance is replayed on the existing nodes (replayCardStagger, from
  // switchMode). Skipped entirely on a Back/Forward replay.
  const staggerLimit = animate ? yearbookStaggerLimit() : 0;

  list.forEach((student, i) => {
    const card = document.createElement("div");
    card.className = "student-card";
    staggerCardIn(card, i, staggerLimit);

    const photoWrap = document.createElement("div");
    photoWrap.className = "student-photo-wrap";

    card.style.cursor = "pointer";
    card.title = "Click to view details";
    // Read the record off the card, never from this closure: when a later
    // payload leaves the grid unchanged we keep these nodes and just re-point
    // `_student` at the fresh object (see the signature guard above). A closure
    // would still be holding the record from the payload before it.
    card._student = student;
    card.addEventListener("click", (e) => {
      if (!e.target.closest(".social-btn")) {
        openPhotoModal(card._student);
      }
    });

    // ── Already decoded (warmed before the reveal) → born with its face ──
    // The card is built with the photo in place, no coloured-initials frame at
    // all. This is what the reveal gate buys: the placeholder now shows only
    // for a photo we genuinely don't have yet, instead of on every card on
    // every load while the IntersectionObserver caught up — that observer
    // cannot fire until the grid has painted once, so even a fully cached photo
    // used to cost a frame of initials.
    const warmImg = student.photo ? adoptWarmedPhoto(sizedPhotoUrl(student.photo, PHOTO_W_FACE)) : null;
    if (warmImg) {
      warmImg.className = "student-photo";
      warmImg.alt = student.name;
      photoWrap.appendChild(warmImg);
    } else if (student.photo) {
      // Avatar placeholder shown immediately; real photo loads only when card enters viewport
      const av = document.createElement("div");
      av.className = "student-avatar";
      av.style.background = avatarColor(student);
      av.textContent = getInitials(student.name);
      photoWrap.appendChild(av);

      const img = document.createElement("img");
      img.className = "student-photo";
      img.alt = student.name;
      img.decoding = "async";
      img.style.display = "none"; // hidden until loaded
      photoWrap.appendChild(img);

      let retryCount = 0;
      let cancelled = false;
      const MAX_RETRIES = 3;
      const RETRY_DELAYS = [2000, 4000, 8000];
      const unwatch = _watchCardRemoval(card, "studentsGrid", () => { cancelled = true; });

      function tryLoad() {
        if (cancelled) return;
        // Munge the extension FIRST and size afterwards: the retry chain exists
        // for legacy keys whose real extension isn't the one on record, and the
        // optimizer has to be pointed at whichever one turns out to exist.
        let url = r2PhotoUrl(student.photo);
        if (retryCount === 1) url = url.replace(/\.jpg$/i, '.jpeg');
        else if (retryCount === 2) url = url.replace(/\.jpg$/i, '.webp');
        else if (retryCount > 2) {
          const sep = url.includes("?") ? "&" : "?";
          url = url.replace(/\.jpg$/i, '.webp') + sep + "_r=" + retryCount;
        }
        img.onload = () => {
          if (cancelled) return;
          img.style.display = "";
          if (photoWrap.contains(av)) photoWrap.replaceChild(img, av);
          unwatch();
        };
        img.onerror = () => {
          if (cancelled) return;
          // Last resort before giving up on a face: the bucket original,
          // unoptimized. A thumbnail is a nicety; the optimizer being down (or
          // a source it declines) must never cost the student their photo.
          if (retryCount >= MAX_RETRIES && !img._triedRaw) {
            img._triedRaw = true;
            img.src = r2PhotoUrl(student.photo);
            return;
          }
          if (retryCount < MAX_RETRIES) {
            setTimeout(() => { retryCount++; tryLoad(); }, RETRY_DELAYS[retryCount] || 8000);
          }
        };
        img.src = sizedPhotoUrl(url, PHOTO_W_FACE);
      }

      // ── Lazy load: start fetching only when card enters the viewport ──
      const io = new IntersectionObserver((entries, obs) => {
        if (entries[0].isIntersecting) {
          obs.disconnect();
          tryLoad();
        }
      }, { rootMargin: "200px" }); // start loading 200px before visible
      io.observe(card);

    } else {
      const av = document.createElement("div");
      av.className = "student-avatar";
      av.style.background = avatarColor(student);
      av.textContent = getInitials(student.name);
      photoWrap.appendChild(av);
    }

    const nameEl = document.createElement("p");
    nameEl.className = "student-name";
    nameEl.textContent = student.name;

    // University (small meta line under the name).
    const uniEl = document.createElement("p");
    uniEl.className = "student-uni";
    uniEl.textContent = student.university || "Al-Azhar University";

    // Badges are filled in by packYearbookTracks() after the whole grid is in
    // the DOM — how many fit depends on the card width, which doesn't exist yet.
    const trackContainer = document.createElement("div");
    trackContainer.className = "student-track-container";
    card._tracks = student.tracks || [];

    const socialRow = document.createElement("div");
    socialRow.className = "social-links";

    {
      socialEntriesFor(student).forEach(([platform, value]) => {
        if (!value) return;
        const cfg = SOCIAL_CONFIG[platform];
        if (!cfg) return;

        const href = cfg.buildUrl(value);
        if (!href) return; // value didn't normalise to a real URL — drop the button
        const a = document.createElement("a");
        a.className = `social-btn social-${platform}`;
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = cfg.title;

        const img = document.createElement("img");
        img.src = cfg.icon;
        img.alt = cfg.title;
        img.className = "social-icon";
        a.appendChild(img);

        socialRow.appendChild(a);
      });
    }

    card.appendChild(photoWrap);
    card.appendChild(nameEl);
    card.appendChild(uniEl);
    if (card._tracks.length > 0) card.appendChild(trackContainer);
    if (socialRow.children.length > 0) card.appendChild(socialRow);

    // Admin-only delete button (the portal module exposes window.__isAdmin
    // and window.adminDeleteStudent). Hidden for everyone else.
    if (window.__isAdmin && typeof window.adminDeleteStudent === "function") {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "card-delete-btn";
      del.title = "Delete this student";
      del.setAttribute("aria-label", `Delete ${student.name}`);
      del.innerHTML = uiIcon("trash", { size: 15 });
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        window.adminDeleteStudent(card._student);
      });
      card.appendChild(del);
    }

    grid.appendChild(card);
  });

  packYearbookTracks(true);
}

// ===== Track badges on the grid card: two rows, then "+N more" ==============
// The contact row has to land at the same height on every card, so a student
// with six tracks can't be allowed to push it down. Badges get two rows; the
// rest fold into a "+N more" chip — nothing is lost, opening the card lists
// every track in full.
//
// How many badges fit depends on the rendered width of the text, so it has to
// be measured, not guessed (track names are free text, and the user's browser
// may override the font). The measuring happens in one shared off-screen probe
// carrying the same classes and the same width, so it works before the badges
// are in the DOM — and on a phone, where the cards are content-visibility:auto
// and an off-screen card's badges have no layout to read at all.
/** On phone cards (≤ 480 px) the card is taller than its content because of
 *  grid-auto-rows:1fr — allow 3 rows of badges so the tracks fill the space
 *  instead of hiding behind "+N more" with empty air below. */
function getTrackRows() { return window.innerWidth <= 480 ? 3 : 2; }
let _trackProbe = null;

function trackProbeEl(width) {
  if (!_trackProbe) {
    _trackProbe = document.createElement("div");
    _trackProbe.className = "student-track-container track-probe";
    _trackProbe.setAttribute("aria-hidden", "true");
    document.body.appendChild(_trackProbe);
  }
  _trackProbe.style.width = `${width}px`;
  return _trackProbe;
}

function makeTrackBadge(text, extraClass) {
  const el = document.createElement("span");
  el.className = extraClass ? `student-track ${extraClass}` : "student-track";
  el.textContent = text;
  return el;
}

/** True when these badges (+ a "+n more" chip, if any) lay out in TRACK_ROWS rows. */
function trackBadgesFit(probe, shown, hiddenCount) {
  probe.innerHTML = "";
  shown.forEach((t) => probe.appendChild(makeTrackBadge(t)));
  if (hiddenCount > 0) probe.appendChild(makeTrackBadge(`+${hiddenCount} more`, "student-track-more"));
  // Badges on the same row share an offsetTop, so the number of distinct tops
  // IS the number of rows the flex container wrapped them into.
  const rows = new Set();
  for (const el of probe.children) rows.add(el.offsetTop);
  return rows.size <= getTrackRows();
}

/** Fill one card's badge row with as many tracks as fit, then a "+N more" chip. */
function fillTrackContainer(container, tracks, width) {
  container.innerHTML = "";
  if (!tracks.length) return;

  const probe = trackProbeEl(width);

  // Take the tracks in order, and SKIP one that doesn't fit instead of stopping
  // at it. The pass before this kept the longest PREFIX that fitted, so a
  // single long name cost every shorter track behind it however much room was
  // left: "Network, Network Engineering, Network Security, IoT" came out as
  // "Network  +3 more" on ONE line with the whole second line empty, and five
  // other cards showed one badge where two fitted.
  // Each trial assumes every track not yet placed ends up hidden, so the chip
  // being measured is never narrower than the one finally rendered — the fit
  // can only get better, never worse.
  const shown = [];
  const hidden = [];
  tracks.forEach((t, i) => {
    const hiddenIfKept = hidden.length + (tracks.length - i - 1);
    if (trackBadgesFit(probe, shown.concat([t]), hiddenIfKept)) shown.push(t);
    else hidden.push(t);
  });
  // One badge is the floor; the CSS clips if even that overflows. A card with
  // tracks that shows none of them reads as missing data.
  if (!shown.length) shown.push(hidden.shift());

  // Second pass: put back what the first pass rejected too early.
  //
  // The pass above judges each track WHERE IT STANDS in the list, against a
  // chip that assumes everything after it is hidden — so a wide track can be
  // dropped for a chip that, once the narrower tracks behind it are placed,
  // isn't there any more. Al-Hasan is the case: "Automotive, Embedded Systems,
  // PCB Design" was tested as [Automotive] [Embedded Systems + "+1 more"],
  // three rows, so Embedded Systems went out; PCB Design then fitted beside
  // Automotive and the card ended on "Automotive, PCB Design" over a "+1 more"
  // sitting alone on a row with 130px of empty space beside it — room for the
  // very badge that had been rejected.
  //
  // So retry each hidden track AT THE END of the row, where the chip it makes
  // unnecessary has freed its width. Only tracks that would otherwise not
  // appear at all move, and only behind the ones already placed, so the order
  // a student typed survives everywhere it can be honoured. Repeat until a
  // sweep moves nothing: each one that lands can shrink the chip enough for the
  // next (and dropping the last one drops the chip entirely).
  for (let moved = true; moved && hidden.length; ) {
    moved = false;
    for (let i = 0; i < hidden.length; i++) {
      if (!trackBadgesFit(probe, shown.concat([hidden[i]]), hidden.length - 1)) continue;
      shown.push(hidden.splice(i, 1)[0]);
      moved = true;
      break;
    }
  }

  shown.forEach((t) => container.appendChild(makeTrackBadge(t)));
  if (hidden.length) {
    const chip = makeTrackBadge(`+${hidden.length} more`, "student-track-more");
    chip.title = hidden.join(" · ");   // hover still tells you what they are
    container.appendChild(chip);
  }
}

/** Inner width of a card's badge row — the card's box minus its side padding. */
function cardTrackWidth(card) {
  const cs = getComputedStyle(card);
  return card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
}

/**
 * (Re)pack the badges of every card in the yearbook grid. Skips the work when
 * the card width hasn't moved since the last pass, unless `force` — a fresh
 * render (new cards, still empty) and a font swap (same width, new metrics)
 * both need a pass at an unchanged width.
 */
function packYearbookTracks(force) {
  const grid = document.getElementById("studentsGrid");
  if (!grid) return;
  const first = grid.querySelector(".student-card");
  if (!first) return;
  watchYearbookWidth(grid);

  const width = cardTrackWidth(first);
  const cards = grid.querySelectorAll(".student-card");

  if (!(width > 0)) {
    // The section is still hidden, so there is nothing to measure against. Show
    // every badge rather than none (the CSS clips to two rows) and let the
    // observer below re-pack the moment the grid gets a real width.
    grid.dataset.trackW = "";
    cards.forEach((card) => {
      const box = card.querySelector(".student-track-container");
      if (!box) return;
      box.innerHTML = "";
      (card._tracks || []).forEach((t) => box.appendChild(makeTrackBadge(t)));
    });
    return;
  }

  if (!force && grid.dataset.trackW === String(width)) return;
  grid.dataset.trackW = String(width);
  cards.forEach((card) => {
    const box = card.querySelector(".student-track-container");
    if (box) fillTrackContainer(box, card._tracks || [], width);
  });
}

// A card's width changes with the viewport AND when the yearbook section goes
// from hidden (width 0) to visible, so watch the grid box itself rather than
// window resize — one signal covers both.
let _trackWidthObserver = null;
let _trackPackTimer = null;
function watchYearbookWidth(grid) {
  if (_trackWidthObserver || typeof ResizeObserver === "undefined") return;
  _trackWidthObserver = new ResizeObserver(() => {
    clearTimeout(_trackPackTimer);
    _trackPackTimer = setTimeout(() => packYearbookTracks(false), 120);
  });
  _trackWidthObserver.observe(grid);
}

// Badge widths change when the webfont swaps in — same card width, new metrics.
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => packYearbookTracks(true));
}

/**
 * Pack ONE card that lives outside the yearbook grid — portal.js renders the
 * same card markup as the admin's "Yearbook card preview". Without this the
 * preview would clip the overflow badges instead of folding them into the chip
 * the real card shows, which is the one thing a preview must not do.
 */
window.packCardTracks = function (card) {
  const box = card && card.querySelector(".student-track-container");
  if (!box) return;
  const tracks = card._tracks || Array.from(box.children).map((el) => el.textContent);
  card._tracks = tracks;
  const width = cardTrackWidth(card);
  if (width > 0) fillTrackContainer(box, tracks, width);
};

let currentSearchQuery = "";

// ===== Yearbook filters (popover: University / Faculty / Department / Track) =====
// Each dimension is an independent multi-select. A student matches a dimension
// if it has NO selections, or its value is one of the selected ones (OR within
// a dimension). Dimensions combine with AND. So you can filter by track only,
// university only, or any mix — none depends on the others.
// ===== Campus scope — Faculty-scope-spec.md §2 ==============================
// Boys and girls are two separate faculties: separate students, separate
// projects, separate teams, partly separate departments. So the campus is NOT a
// filter among others — it is the partition the whole view sits inside, it
// lives in the URL (/yearbook/boys, /projects/girls), and switching it is a
// navigation. Every list the public site renders goes through campusStudents()
// / campusProjects(), so a girls' page cannot show a boys' record — or even a
// boys-only department as a zero-count filter option — by accident.
//
// `gender` stays the field name in the data (it is the R2 shard's partition
// key); "campus" is only the label, because that is what it means here
// (content-plan.md §2.2).
const CAMPUSES = [
  { gender: "male", slug: "boys", label: "Boys" },
  { gender: "female", slug: "girls", label: "Girls" },
];
const DEFAULT_CAMPUS = "male";
let currentCampus = DEFAULT_CAMPUS;

function campusSlug(gender) {
  return (CAMPUSES.find((c) => c.gender === gender) || CAMPUSES[0]).slug;
}
function campusLabel(gender) {
  return (CAMPUSES.find((c) => c.gender === gender) || CAMPUSES[0]).label;
}
function campusFromSlug(slug) {
  const hit = CAMPUSES.find((c) => c.slug === String(slug || "").toLowerCase());
  return hit ? hit.gender : null;
}
// The scoped pools. Strict equality, deliberately: a record with no gender
// belongs to no campus rather than to both — the publish pipeline can't shard
// it either (lib/publish/build.ts), so it is a data error to surface, not to
// paper over by showing the person on both campuses.
function campusStudents(gender = currentCampus) {
  return (STUDENTS || []).filter((s) => s.gender === gender);
}
function campusProjects(gender = currentCampus) {
  return (GRADUATION_PROJECTS || []).filter((p) => p.gender === gender);
}
// Restore the campus for a path like /yearbook/girls. The path is the only
// source — nothing else carries a campus between visits.
function readCampusFromPath(pathname = location.pathname) {
  const m = (pathname || "").match(/^\/(?:yearbook|projects)\/([^/]+)/);
  return m ? campusFromSlug(m[1]) : null;
}

// University and Faculty are gone as dimensions (Faculty-scope-spec.md §1): the
// university is a constant and the faculty is derived from the campus, so
// neither is a thing to filter by — and content-plan.md §2.1 bans them as
// filter labels outright.
const FILTER_DIMENSIONS = [
  { key: "department", label: "Department", field: "department", fallback: () => "" },
  { key: "classYear", label: "Class year", field: "classYear", fallback: () => "" },
  { key: "track", label: "Track", field: "tracks", multi: true, fallback: () => "" },
];
const yearbookFilter = {
  department: new Set(),
  classYear: new Set(),
  track: new Set(),
};

// All values a student contributes to a dimension (tracks can be an array).
function _studentValues(s, dim) {
  if (dim.multi) {
    let v = s[dim.field];
    if (!v) return [];
    return (Array.isArray(v) ? v : [v]).filter(Boolean);
  }
  return [s[dim.field] || dim.fallback()].filter(Boolean);
}

// Count how many students fall under each value of a dimension, honouring the
// OTHER active dimensions (so counts reflect what you'd actually get). This is
// what lets us hide options nobody matches and show a live count beside each.
function _countsForDimension(dim) {
  const counts = new Map();
  campusStudents().forEach((s) => {
    // A value's count should reflect every other active filter except this one.
    if (!matchesYearbookScope(s, dim.key)) return;
    _studentValues(s, dim).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  });
  return counts;
}

// Order class years newest-first; otherwise alphabetical.
function _sortFilterValues(key, values) {
  if (key === "classYear") {
    return [...values].sort((a, b) => {
      const na = parseInt(a, 10), nb = parseInt(b, 10);
      if (isNaN(na) && isNaN(nb)) return a.localeCompare(b);
      if (isNaN(na)) return 1;
      if (isNaN(nb)) return -1;
      return nb - na;
    });
  }
  const label = (v) => _filterValueLabel({ key }, v);
  return [...values].sort((a, b) => label(a).localeCompare(label(b)));
}

// Filter values are stored and matched by their raw field value (e.g. a
// department's id, "ece") so matching stays correct across the whole app —
// but a department id is never something to show a visitor. This is the one
// place that turns a stored value into what the filter option/chip/heading
// actually displays.
function _filterValueLabel(dim, v) {
  return dim.key === "department" ? (deptDisplayName(v) || v) : v;
}

// ── Option search, shared by both filter panels (yearbook and projects) ──
// The faculty catalogue means the Track dimension alone can carry a hundred
// values once the departments fill up, and picking one out by eye is the slow
// path.
// The box used to hide itself until there were "enough" options to be worth
// searching, which meant the two panels didn't look or behave the same as each
// other — the projects filter, sitting on nine options, had no search at all.
// It's always there now: one control, same place, whatever the list is doing.
function _filterSearchQuery(inputId) {
  const el = document.getElementById(inputId);
  return el ? el.value.trim().toLowerCase() : "";
}

// A key press that belongs to the caret, not to the page. Backspace typed into
// the panel's own search box has to delete a character — closing the panel on it
// would make that box impossible to correct.
function _isTypingTarget(t) {
  const tag = ((t && t.tagName) || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || !!(t && t.isContentEditable);
}

// Build / refresh the filter popover. Only renders an option when at least one
// person matches it (given the other active filters), with a count beside it.
// A whole group is hidden when it has fewer than two real options to pick from.
function buildFilterPanel() {
  const groupsWrap = document.getElementById("filterGroups");
  if (!groupsWrap) return;

  // Drop any active selections that no longer exist in the data (e.g. after a
  // refresh removed a student) so stale chips don't linger.
  FILTER_DIMENSIONS.forEach((dim) => {
    const present = new Set();
    campusStudents().forEach((s) => _studentValues(s, dim).forEach((v) => present.add(v)));
    yearbookFilter[dim.key].forEach((v) => { if (!present.has(v)) yearbookFilter[dim.key].delete(v); });
  });

  const q = _filterSearchQuery("filterSearch");

  const html = FILTER_DIMENSIONS.map((dim) => {
    const counts = _countsForDimension(dim);
    const selected = yearbookFilter[dim.key];
    // Include selected values even if currently zero-count so the user can untick them.
    const allValues = _sortFilterValues(dim.key, new Set([...counts.keys(), ...selected]));
    // Hide a group only when it has NO real values at all. (We intentionally show
    // single-value groups like University/Department/Class so the visitor can see
    // the cohort that's actually present — e.g. "Al-Azhar University · 27".)
    if (allValues.length === 0) return "";
    // Search matches what the option READS AS, not the stored value — a
    // department is stored as "ece" but shown as its full name, and typing what
    // you can see has to work.
    const values = q
      ? allValues.filter((v) => _filterValueLabel(dim, v).toLowerCase().includes(q))
      : allValues;
    if (values.length === 0) return "";

    const opts = values.map((v) => {
      const n = counts.get(v) || 0;
      const isOn = selected.has(v);
      const esc = (x) => String(x).replace(/"/g, "&quot;");
      return `<button type="button" class="filter-opt${isOn ? " is-on" : ""}" role="checkbox" aria-checked="${isOn}"
        data-dim="${dim.key}" data-val="${esc(v)}">
        <span class="filter-opt-check" aria-hidden="true"></span>
        <span class="filter-opt-label">${esc(_filterValueLabel(dim, v))}</span>
        <span class="filter-opt-count">${n}</span>
      </button>`;
    }).join("");

    return `<div class="filter-group" data-dim="${dim.key}">
      <div class="filter-group-title">${dim.label}</div>
      <div class="filter-opts">${opts}</div>
    </div>`;
  }).join("");

  setHtmlIfChanged(groupsWrap, html || (q
    ? `<p class="filter-empty">Nothing matches “${escHtml(q)}”.</p>`
    : `<p class="filter-empty">No filters available yet.</p>`));
  updateFilterButtonCount();
  renderActiveFilterChips();
}

// Total number of active selections across all dimensions.
function _activeFilterCount() {
  return FILTER_DIMENSIONS.reduce((n, dim) => n + yearbookFilter[dim.key].size, 0);
}

// Reflect the active-filter count on the Filter button's badge.
function updateFilterButtonCount() {
  const badge = document.getElementById("filterCount");
  if (!badge) return;
  const n = _activeFilterCount();
  badge.textContent = n;
  badge.style.display = n ? "" : "none";
  const btn = document.getElementById("filterToggleBtn");
  if (btn) btn.classList.toggle("has-active", n > 0);
}

// Removable chips under the search row, one per active selection.
function renderActiveFilterChips() {
  const wrap = document.getElementById("activeFilters");
  if (!wrap) return;
  const chips = [];
  FILTER_DIMENSIONS.forEach((dim) => {
    yearbookFilter[dim.key].forEach((v) => {
      const esc = (x) => String(x).replace(/"/g, "&quot;");
      chips.push(`<button type="button" class="active-filter-chip" data-dim="${dim.key}" data-val="${esc(v)}">
        ${esc(_filterValueLabel(dim, v))} <span class="active-filter-x" aria-hidden="true">×</span>
      </button>`);
    });
  });
  setHtmlIfChanged(wrap, chips.join(""));
  wrap.style.display = chips.length ? "" : "none";
}

// Toggle a single value in a dimension, then re-filter + rebuild counts.
function toggleFilterValue(dimKey, val) {
  const set = yearbookFilter[dimKey];
  if (set.has(val)) set.delete(val); else set.add(val);
  buildFilterPanel();
  applyFilters();
}

function clearAllFilters() {
  FILTER_DIMENSIONS.forEach((dim) => yearbookFilter[dim.key].clear());
  // Reset means the panel you'd get on a fresh open, so the search box goes
  // back to empty too — otherwise "Clear all" leaves most options still hidden.
  const search = document.getElementById("filterSearch");
  if (search) search.value = "";
  buildFilterPanel();
  applyFilters();
}

// Wire the filter button, popover and option/chip clicks (called once at init).
function initYearbookFilters() {
  const btn = document.getElementById("filterToggleBtn");
  const panel = document.getElementById("filterPanel");
  const groups = document.getElementById("filterGroups");
  const clearBtn = document.getElementById("filterClearBtn");
  const chipsWrap = document.getElementById("activeFilters");
  const backdrop = document.getElementById("filterSheetBackdrop");
  const sheetClose = document.getElementById("filterSheetClose");
  const sheetReset = document.getElementById("filterSheetReset");
  const sheetApply = document.getElementById("filterSheetApply");
  // Typing re-renders the option list; the query itself lives on the input, so
  // every other caller of buildFilterPanel() keeps it without knowing about it.
  const search = document.getElementById("filterSearch");
  if (search) search.addEventListener("input", () => buildFilterPanel());

  // On phones the panel is a bottom sheet: it needs a backdrop and a page-scroll
  // lock. We detect the sheet breakpoint at open time so a rotation/resize is
  // honoured. Closing always cleans both up regardless of viewport.
  //
  // The panel normally lives inside .yb-filter-wrap (so the desktop popover
  // anchors to the button). But .container is a stacking context (z-index:1), so
  // a fixed sheet inside it can't rise above the body-level backdrop. As a sheet
  // we PORTAL the panel to <body> on open and return it to its anchor on close.
  const isSheet = () => window.matchMedia("(max-width: 700px)").matches;
  const homeParent = panel ? panel.parentNode : null;

  // ── Back closes the sheet, not the site ──
  // As a bottom sheet the panel IS the screen, and Back (the gesture or the
  // hardware key) is how you leave a screen. With no entry of its own that Back
  // popped the /yearbook entry underneath instead — the visitor asked to close a
  // panel and got thrown off the section, or off the site entirely when the
  // yearbook was the first page they landed on. Push the SAME path, exactly like
  // the project card's history pane, so Back peels off one layer at a time and
  // the section underneath is left alone by the global popstate handler.
  //
  // Only as a sheet. The desktop popover isn't modal — an outside click closes
  // it, and a click that lands on a nav link would then race our history.back()
  // against the navigation's own pushState and bounce the visitor backwards.
  // Backspace covers the popover instead (see the keydown handler below).
  let pushed = false;
  const onPop = () => { pushed = false; closePanel(true); };
  const openPanel = () => {
    if (!panel) return;
    if (isSheet()) {
      document.body.appendChild(panel);           // escape .container's context
      if (backdrop) backdrop.hidden = false;
      document.body.classList.add("filter-sheet-open");
      if (!pushed) {
        try {
          history.pushState({ ...(history.state || {}), overlay: "filter", mode: currentMode },
                            "", location.pathname + location.search);
          pushed = true;
        } catch (_) {}
        window.addEventListener("popstate", onPop);
      }
    }
    panel.style.display = "";
    btn.setAttribute("aria-expanded", "true");
  };
  const closePanel = (fromPopState = false) => {
    if (!panel) return;
    panel.style.display = "none";
    btn.setAttribute("aria-expanded", "false");
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove("filter-sheet-open");
    if (homeParent && panel.parentNode !== homeParent) homeParent.appendChild(panel); // restore anchor
    // Closing from the UI (×, Show results, the button, the backdrop, Escape)
    // consumes the entry we pushed. Closing BECAUSE it was popped must not step
    // back again — that would take the section down with the panel.
    window.removeEventListener("popstate", onPop);
    const wasPushed = pushed;
    pushed = false;
    if (!fromPopState && wasPushed) { try { history.back(); } catch (_) {} }
  };

  if (btn) btn.addEventListener("click", (e) => {
    e.stopPropagation();
    (panel && panel.style.display === "none") ? openPanel() : closePanel();
  });
  // Bottom-sheet controls: × and backdrop dismiss; Reset clears; "Show results"
  // (filters already applied live) just closes the sheet.
  if (sheetClose) sheetClose.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); });
  if (backdrop) backdrop.addEventListener("click", () => closePanel());
  if (sheetReset) sheetReset.addEventListener("click", (e) => { e.stopPropagation(); clearAllFilters(); });
  if (sheetApply) sheetApply.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); });

  // Option toggles inside the popover. Stop propagation BEFORE the rebuild so the
  // document-level outside-click handler below never sees this click — otherwise
  // buildFilterPanel() replaces the option element, the click target detaches,
  // and panel.contains(detachedTarget) is false → the panel would wrongly close.
  // This keeps the popover open so you can pick several filters in one go.
  if (groups) groups.addEventListener("click", (e) => {
    const opt = e.target.closest(".filter-opt");
    if (!opt) return;
    e.stopPropagation();
    toggleFilterValue(opt.dataset.dim, opt.dataset.val);
  });

  if (clearBtn) clearBtn.addEventListener("click", (e) => { e.stopPropagation(); clearAllFilters(); });

  // Removing a chip clears that one selection.
  if (chipsWrap) chipsWrap.addEventListener("click", (e) => {
    const chip = e.target.closest(".active-filter-chip");
    if (!chip) return;
    toggleFilterValue(chip.dataset.dim, chip.dataset.val);
  });

  // Click outside / Escape closes the popover.
  document.addEventListener("click", (e) => {
    if (!panel || panel.style.display === "none") return;
    if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
    closePanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closePanel(); return; }
    // Backspace = "back one layer" on a laptop. Browsers stopped mapping it to
    // history.back() years ago, so with the panel open it did nothing at all —
    // and where it still navigates it would leave the page rather than close the
    // panel. Handle it ourselves, but never while the caret is in a field: the
    // panel's own search box needs Backspace to delete a character.
    if (e.key === "Backspace" && panel && panel.style.display !== "none" &&
        !_isTypingTarget(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      closePanel();
    }
  });
}

// Does a student pass the active filters? `exceptKey` lets count-building ignore
// the dimension it's currently counting (so options aren't hidden by themselves).
function matchesYearbookScope(s, exceptKey) {
  for (const dim of FILTER_DIMENSIONS) {
    if (dim.key === exceptKey) continue;
    const sel = yearbookFilter[dim.key];
    if (sel.size === 0) continue;
    const vals = _studentValues(s, dim);
    if (!vals.some((v) => sel.has(v))) return false;
  }
  return true;
}

// Back-compat shim: the old cascading builder name is still called after data
// loads / on yearbook entry. Route it to the new popover builder.
function buildYearbookFilters() { buildFilterPanel(); }

// The old track-stats row was replaced by the Filter popover. Kept as a no-op
// so existing callers (applyDbPayload, switchMode, etc.) stay valid; the popover
// is rebuilt via buildFilterPanel() instead.
function renderStats() {}

function filterStudents(query) {
  currentSearchQuery = query.trim().toLowerCase();
  applyFilters();
}

function applyFilters(animate = true) {
  const filtered = campusStudents().filter((s) => {
    // Active popover filters (Department / Class year / Track)
    if (!matchesYearbookScope(s)) return false;

    // Text search (name or track)
    if (currentSearchQuery) {
      const inName = s.name.toLowerCase().includes(currentSearchQuery);
      const inTrack = (s.tracks || []).some((t) => t.toLowerCase().includes(currentSearchQuery));
      if (!inName && !inTrack) return false;
    }

    return true;
  });

  // Sort alphabetically, but always keep Abdallah Shehawey first
  filtered.sort((a, b) => {
    const PINNED = "abdallah shehawey";
    const aPin = a.name.toLowerCase() === PINNED;
    const bPin = b.name.toLowerCase() === PINNED;
    if (aPin) return -1;
    if (bPin) return 1;
    return a.name.localeCompare(b.name);
  });

  renderYearbook(filtered, animate);
  updateYearbookHeading();
  updateDocumentTitle();
}

// ===== Campus tabs (Boys / Girls) ==========================================
// One row of two tabs at the top of the Yearbook and the Projects section. They
// are navigation, not filters: picking one changes the URL, re-scopes every
// list and count, and clears filters that belong to the campus you just left
// (a department the other campus doesn't even offer must not survive the
// switch). Counts come from the data already in memory, so an empty campus says
// so instead of pretending to load.
function renderCampusTabs() {
  ["yearbook", "projects"].forEach((mode) => {
    const host = document.querySelector(`#mode-${mode} .campus-tabs`);
    if (!host) return;
    // Same rule as the home stats: a campus whose students haven't arrived does
    // not have "0" of them. The count is a placeholder pill until they do.
    const loading = !_gridsRevealed;
    const html = CAMPUSES.map((c) => {
      const n = mode === "yearbook" ? campusStudents(c.gender).length : campusProjects(c.gender).length;
      const on = c.gender === currentCampus;
      return `<button type="button" class="campus-tab${on ? " active" : ""}" role="tab"
        aria-selected="${on}" data-campus="${c.slug}">
        <span class="campus-tab-label">${c.label}</span>
        <span class="campus-tab-count${loading ? " is-loading" : ""}">${loading ? "" : n}</span>
      </button>`;
    }).join("");
    // Idempotent: this runs on every entry to either tab, and re-assigning the
    // same innerHTML would throw away the buttons (and their listeners) to build
    // identical ones — the flicker rule the grids already follow.
    if (!setHtmlIfChanged(host, html)) return;
    host.querySelectorAll(".campus-tab").forEach((btn) => {
      btn.addEventListener("click", () => setCampus(campusFromSlug(btn.dataset.campus)));
    });
  });
}

// Switch campus. `fromHistory` is a replay (Back/Forward or the initial route),
// which must not push another entry — the URL is already the one we want.
function setCampus(gender, { fromHistory = false } = {}) {
  if (!gender || !CAMPUSES.some((c) => c.gender === gender)) return;
  const changed = gender !== currentCampus;
  currentCampus = gender;
  // The choice lives in the URL for as long as this visit lasts; it is not
  // persisted, so the next visit starts on Boys again (see boot in init()).
  if (changed) {
    // Filter selections are campus-specific values (a department id, a track a
    // cohort uses). Carrying them across would leave the other campus looking
    // empty for a reason the visitor can't see.
    FILTER_DIMENSIONS.forEach((dim) => {
      yearbookFilter[dim.key].clear();
      projectFilter[dim.key].clear();
    });
    currentSearchQuery = "";
    currentProjectSearch = "";
    const ys = document.getElementById("yearbookSearch");
    if (ys) ys.value = "";
    const ps = document.getElementById("projectSearch");
    if (ps) ps.value = "";
  }
  if (!fromHistory && (currentMode === "yearbook" || currentMode === "projects")) {
    try { history.pushState({ mode: currentMode }, "", modeToPath(currentMode)); } catch (_) {}
  }
  renderCampusTabs();
  buildFilterPanel();
  buildProjectFilterPanel();
  if (typeof renderActiveFilterChips === "function") renderActiveFilterChips();
  if (typeof renderProjectActiveChips === "function") renderProjectActiveChips();
  // Boys ↔ Girls swaps every card on the screen for a different set of people —
  // as much of a change as any filter, and those have always animated. Both
  // grids, because switching campus on one tab changes the other one too.
  // Not when the campus didn't actually change (tapping the tab you're on), and
  // not on a Back/Forward replay, which lands you where you left off.
  const entrance = changed && !fromHistory;
  applyFilters(entrance);
  renderProjects(entrance);
}
window.setCampus = setCampus;
window.currentCampusGender = () => currentCampus;

// Reflect the active scope in the Yearbook heading + subtitle. Each dimension
// is now a multi-select Set: show the single chosen value, "N selected" for
// several, or a sensible default when nothing is picked.
function updateYearbookHeading() {
  const titleEl = document.querySelector("#mode-yearbook .yearbook-title");
  const subEl = document.querySelector("#mode-yearbook .yearbook-subtitle");
  const pick = (key, fallback, singular) => {
    const set = yearbookFilter[key];
    if (!set || set.size === 0) return fallback;
    if (set.size === 1) return _filterValueLabel({ key }, [...set][0]);
    return `${set.size} ${singular}`;
  };
  if (titleEl) {
    // Keep the camera icon, replace only the trailing text node.
    const yrSet = yearbookFilter.classYear;
    let label;
    if (!yrSet || yrSet.size === 0) label = "All Classes";
    else if (yrSet.size === 1) label = `Class of ${[...yrSet][0]}`;
    else label = `${yrSet.size} Classes`;
    let textNode = [...titleEl.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (textNode) textNode.textContent = " " + label;
    else titleEl.appendChild(document.createTextNode(" " + label));
  }
  if (subEl) {
    // content-plan.md §4.5: "{campus} · Faculty of Engineering · Al-Azhar
    // University", plus the department scope when the visitor picked one.
    // "Nothing selected" must read as the whole faculty, not silently default to
    // one department — that's exactly the EECE-only framing this site moved past.
    const parts = [
      campusLabel(currentCampus),
      "Faculty of Engineering",
      "Al-Azhar University",
      pick("department", "", "departments"),
    ].filter(Boolean);
    subEl.textContent = parts.join(" · ");
  }
}

// Reflect the active scope in the Projects heading — same idea as
// updateYearbookHeading(), but the subtitle stays fixed (content-plan.md
// §4.6): only the title names a department/class, and only when the user
// actually picked one.
function updateProjectsHeading() {
  const titleEl = document.querySelector("#mode-projects .projects-title");
  if (!titleEl) return;
  const pick = (key, singular) => {
    const set = projectFilter[key];
    if (!set || set.size === 0) return "";
    if (set.size === 1) return _filterValueLabel({ key }, [...set][0]);
    return `${set.size} ${singular}`;
  };
  const dept = pick("department", "departments");
  const year = pick("classYear", "classes");
  let label;
  if (dept && year) label = `${dept} graduation projects, ${year}`;
  else if (dept) label = `${dept} graduation projects`;
  else if (year) label = `Graduation projects, Class of ${year}`;
  else label = "Graduation projects";

  let textNode = [...titleEl.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
  if (textNode) textNode.textContent = " " + label;
  else titleEl.appendChild(document.createTextNode(" " + label));
}

// ===== Home page live stats =====
// A document counts here on the same test the project card uses to show a row
// for it (thesis-upload.js::isLive) — published, or partial because one of the
// two mirrors failed. Anything still uploading or failed is not archived and
// must not be counted: this number is a claim about what a reader can go and
// open right now.
const HOME_DOC_KINDS = ["thesis", "proposal", "presentation"];
function archivedDocCount(projects) {
  let n = 0;
  (projects || []).forEach((p) => {
    HOME_DOC_KINDS.forEach((k) => {
      const d = p && p[k];
      if (d && (d.status === "published" || d.status === "partial")) n++;
    });
  });
  return n;
}

function renderHomeStats() {
  // A stat that hasn't loaded is not zero. Until the payload settles these read
  // as a placeholder bar rather than "0 Students", which is both wrong and the
  // one number on the page nobody would want to see. The count-up then runs
  // once, from 0 to the real figure, when there is a real figure to run to.
  const loading = !_gridsRevealed;
  const set = (id, n) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle("is-loading", loading);
    if (loading) el.textContent = "";
    else animateCount(el, n);
  };
  const years = new Set(STUDENTS.map((s) => s.classYear).filter(Boolean));
  set("statStudents", STUDENTS.length);
  set("statProjects", GRADUATION_PROJECTS.length);
  set("statDocs", archivedDocCount(GRADUATION_PROJECTS));
  set("statYears", years.size);

  renderHomeTrackBreakdown();
  renderHomeProjectTrackBreakdown();
  renderHomeProjects();
}

// Normalise a track name so trivial variants merge into one bucket:
// case-insensitive, trims, collapses spaces, and singularises a trailing "s"
// ("Embedded Systems" === "Embedded System", "Network Security" === "Network security").
// Words that legitimately end in "s" and must NOT be singularised.
const _NO_SINGULAR = new Set(["devops", "analysis", "physics", "mathematics", "os", "ios", "aws"]);

// Synonym map: many phrasings of the same specialization collapse to one track.
// Each `match` is a list of normalised substrings (lowercased, "&"/"and"/spaces
// stripped). Rules are tried TOP-DOWN and MORE-SPECIFIC FIRST, so e.g.
// "Embedded Linux" is caught before the generic "embedded" rule, and
// "Network Security" before the generic "network" rule.
const _TRACK_ALIASES = [
  { match: ["embeddedlinux"], canonical: "Embedded Linux" },
  { match: ["networksecurity", "cybersecurity"], canonical: "Network Security" },
  { match: ["digitaldesign", "digitalverification", "digitalic", "asicverification", "asicdesign", "rtldesign", "digitaldesignverification"], canonical: "Digital Design & Verification" },
  { match: ["embeddedsystem", "embeddedsw", "embeddedsoftware", "embedded"], canonical: "Embedded Systems" },
  { match: ["networkengineer", "networking", "ccna", "network"], canonical: "Network Engineer" },
  { match: ["devops"], canonical: "DevOps" },
  { match: ["artificialintelligence", "machinelearning", "deeplearning"], canonical: "AI" },
];

function _normForAlias(s) {
  return String(s).toLowerCase().replace(/&/g, "").replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "");
}

function canonicalTrack(raw) {
  let t = String(raw).trim().replace(/\s+/g, " ");
  if (!t) return "";

  // 1) Synonym collapse — the strongest rule (handles the Digital Design family,
  //    ASIC Verification, etc. all mapping to one canonical track).
  const norm = _normForAlias(t);
  for (const rule of _TRACK_ALIASES) {
    if (rule.match.some((m) => norm === m || norm.includes(m))) return rule.canonical;
  }

  // 2) Otherwise: singularise trailing "s" + title-case (keeps unknown/custom tracks tidy).
  const words = t.split(" ");
  const last = words[words.length - 1];
  if (last.length > 3 && /[a-z]s$/i.test(last) && !/ss$/i.test(last) && !_NO_SINGULAR.has(last.toLowerCase())) {
    words[words.length - 1] = last.replace(/s$/i, "");
  }
  const ACR = new Set(["ai", "ic", "asic", "rf", "dsp", "os", "ui", "ux", "qa"]);
  // Tokens with a fixed mixed-case spelling that must be preserved verbatim.
  const MIXED = { iot: "IoT", devops: "DevOps", ios: "iOS" };
  return words
    .map((w) => {
      const lw = w.toLowerCase();
      if (MIXED[lw]) return MIXED[lw];
      if (ACR.has(lw) || w.length <= 3) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ");
}

// How many placeholder tiles to shimmer while we wait for the data.
const HOME_TRACK_SKELETON_COUNT = 6;

// Count students per track (scalable, merges duplicates) and render on Home.
// Until the data loads we show a shimmer skeleton (no fake fixed tracks). The
// moment students arrive we render EVERY real track found in the data, in full,
// with the counts animating up — so the section reflects reality, not a guess.
function renderHomeTrackBreakdown() {
  const section = document.getElementById("homeTracksSection");
  const grid = document.getElementById("homeTrackGrid");
  if (!grid || !section) return;
  section.style.display = "";

  // ── No data yet → loading skeleton ──
  if (!STUDENTS || STUDENTS.length === 0) {
    if (!grid.classList.contains("is-loading")) {
      grid.classList.add("is-loading");
      grid.innerHTML = Array.from({ length: HOME_TRACK_SKELETON_COUNT })
        .map(() => `
          <div class="home-track-item home-track-skeleton" aria-hidden="true">
            <span class="home-track-count skeleton-box"></span>
            <span class="home-track-name skeleton-box"></span>
          </div>`).join("");
    }
    return;
  }

  // ── Data loaded → real, full track breakdown ──
  const counts = {};
  STUDENTS.forEach((s) => {
    const tracks = s.tracks || [];
    if (!tracks.length) return;
    const seen = new Set(); // de-dupe variants within one student
    tracks.forEach((t) => {
      const key = canonicalTrack(t);
      if (!key || seen.has(key)) return;
      seen.add(key);
      counts[key] = (counts[key] || 0) + 1;
    });
  });

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!entries.length) { section.style.display = "none"; return; }

  renderHomeTrackGrid(grid, document.getElementById("homeTrackMore"), entries);
}

// How many tiles a breakdown shows before the toggle takes over. This was a
// flat six, on the belief that six was two rows everywhere — it isn't. The grid
// is 4 columns on a laptop, where six is a full row plus a half-empty one; only
// the phone's 3 and the tablet's 2 divide into it. So derive the cap from the
// column count instead: two whole rows, and never fewer than six tiles (at 2
// columns two rows would be a stingy four).
const HOME_TRACK_ROWS = 2;
const HOME_TRACK_MIN_VISIBLE = 6;

// Columns come from --home-track-cols, which the CSS sets beside every
// grid-template-columns (a custom property resolves even while the home
// section is display:none, which the computed grid-template-columns does not).
function homeTrackVisible(grid) {
  const declared = parseInt(getComputedStyle(grid).getPropertyValue("--home-track-cols"), 10);
  const cols = Math.max(1, declared || 4);
  return cols * Math.max(HOME_TRACK_ROWS, Math.ceil(HOME_TRACK_MIN_VISIBLE / cols));
}

// Both breakdowns are the same tile grid over different counts, so they share
// one renderer.
//
// Everything past the sixth tile is rendered but `hidden`, and the toggle only
// flips the attribute: expanding costs no rebuild, counts that have already
// animated stay where they are, and nothing hidden is reachable by Tab or a
// screen reader. Rendering all of them in full was nineteen tiles — most of
// them reading "1" — standing between the reader and the rest of the page.
function renderHomeTrackGrid(grid, moreBtn, entries) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

  // Leaving the skeleton state (or the track set changed) → rebuild tiles.
  const wasLoading = grid.classList.contains("is-loading");
  grid.classList.remove("is-loading");
  const sameSet = !wasLoading && grid.childElementCount === entries.length &&
    entries.every(([t], i) => grid.children[i]?.dataset.track === t);

  if (!sameSet) {
    // Track names are student-supplied — canonicalTrack tidies the spelling, it
    // does not make the string safe to interpolate.
    grid.innerHTML = entries.map(([track]) => `
      <div class="home-track-item" data-track="${esc(track)}">
        <span class="home-track-count">0</span>
        <span class="home-track-name">${esc(track)}</span>
      </div>`).join("");
    // A different set of tracks is a different list; it opens collapsed.
    if (moreBtn) delete moreBtn.dataset.expanded;
  }
  entries.forEach(([, n], i) => {
    const numEl = grid.children[i]?.querySelector(".home-track-count");
    if (numEl) animateCount(numEl, n);
  });
  applyHomeTrackCap(grid, moreBtn);
  watchHomeTrackGrid(grid, moreBtn);
}

function applyHomeTrackCap(grid, moreBtn) {
  const expanded = !!(moreBtn && moreBtn.dataset.expanded);
  const visible = homeTrackVisible(grid);
  Array.from(grid.children).forEach((el, i) => {
    el.hidden = !expanded && i >= visible;
  });
  if (!moreBtn) return;
  const extra = grid.childElementCount - visible;
  moreBtn.hidden = extra <= 0;
  if (extra <= 0) return;
  moreBtn.textContent = expanded ? "Show fewer" : `Show ${extra} more`;
  moreBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
}

// The cap is a function of the column count, so crossing a breakpoint has to
// re-apply it — otherwise a laptop that started narrow keeps a phone's six
// tiles. Observe the grid box rather than window resize, for the same reason
// watchYearbookWidth does: it also fires when the home section goes from hidden
// (width 0) to visible. Re-observing a grid already being observed is a no-op,
// so this is safe to call on every render.
const _homeTrackGrids = new Map();
let _homeTrackObserver = null;
let _homeTrackCapTimer = null;
function watchHomeTrackGrid(grid, moreBtn) {
  _homeTrackGrids.set(grid, moreBtn || null);
  if (typeof ResizeObserver === "undefined") return;
  if (!_homeTrackObserver) {
    _homeTrackObserver = new ResizeObserver(() => {
      clearTimeout(_homeTrackCapTimer);
      _homeTrackCapTimer = setTimeout(() => {
        _homeTrackGrids.forEach((btn, g) => applyHomeTrackCap(g, btn));
      }, 120);
    });
  }
  _homeTrackObserver.observe(grid);
}

// Count GRADUATION PROJECTS per track (a project's OWN tracks, not its members')
// and render on Home, mirroring the students breakdown. A multi-track project is
// counted under each of its tracks. Hidden until projects load.
function renderHomeProjectTrackBreakdown() {
  const section = document.getElementById("homeProjectTracksSection");
  const grid = document.getElementById("homeProjectTrackGrid");
  if (!grid || !section) return;

  if (!GRADUATION_PROJECTS || GRADUATION_PROJECTS.length === 0) {
    section.style.display = "none";
    return;
  }

  const counts = {};
  GRADUATION_PROJECTS.forEach((p) => {
    const seen = new Set();
    projectTracks(p).forEach((t) => {
      const key = canonicalTrack(t);
      if (!key || seen.has(key)) return;
      seen.add(key);
      counts[key] = (counts[key] || 0) + 1;
    });
  });

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!entries.length) { section.style.display = "none"; return; }
  section.style.display = "";

  renderHomeTrackGrid(grid, document.getElementById("homeProjectTrackMore"), entries);
}

// ===== Home: real projects =====
// A landing page for a yearbook that shows no work and no faces is asking to
// be taken on its own word. These three cards are the argument, and they open
// the SAME detail card the Projects grid opens (openProjectDetailById) — the
// home page is a way in, not a second, thinner rendering of a project.
//
// Everything drawn here is already in memory from the grid's own shards, so
// the section costs no request. It stays hidden until there is something in it.
const HOME_PROJECT_COUNT = 3;
// Kind → the word on the preview chip. Fixed strings, so they are safe to
// interpolate; the kinds themselves are HOME_DOC_KINDS in publish order.
const HOME_DOC_LABELS = [["thesis", "Book"], ["proposal", "Proposal"], ["presentation", "Presentation"]];

// Which three, and in what order — the site owner's pick, not a ranking.
//
// Pinned by slug AND campus because a slug is only unique within one: both
// faculties have a "V2X - Collision Avoidance", and the two are different
// projects by different teams. Renaming a project changes its slug, so a pin
// that no longer resolves is dropped rather than rendered as a hole, and the
// automatic order below fills the gap — the section is never empty because a
// name was edited.
const HOME_PINNED_PROJECTS = [
  { slug: "v2x-collision-avoidance", gender: "male" },
  { slug: "ucie-standard-package-rev-3-0-ver-1-0", gender: "male" },
  { slug: "vxt-ai-accelerator", gender: "male" },
];

// The fallback order, for whatever the pins don't fill. There is no createdAt
// on the public project card — the shard deliberately carries only what the
// grid renders — so "newest" is not available to sort on, and inventing it
// would mean widening the shard for a decoration. Ordered instead by class
// year, then by how much of the project is actually finished and published.
function homeFeaturedProjects() {
  const all = GRADUATION_PROJECTS || [];
  const picked = [];
  const taken = new Set();

  HOME_PINNED_PROJECTS.forEach(({ slug, gender }) => {
    const hit = all.find((p) => projectSlug(p) === slug && (!gender || p.gender === gender));
    if (hit && !taken.has(hit)) { taken.add(hit); picked.push(hit); }
  });

  if (picked.length < HOME_PROJECT_COUNT) {
    const scored = all.filter((p) => !taken.has(p)).map((p) => ({
      p,
      year: parseInt(p.classYear, 10) || 0,
      docs: archivedDocCount([p]),
      team: p.memberCount || (Array.isArray(p.team) ? p.team.length : 0),
    }));
    scored.sort((a, b) =>
      b.year - a.year ||
      b.docs - a.docs ||
      b.team - a.team ||
      String(a.p.name || "").localeCompare(String(b.p.name || ""))
    );
    scored.slice(0, HOME_PROJECT_COUNT - picked.length).forEach((s) => picked.push(s.p));
  }

  return picked.slice(0, HOME_PROJECT_COUNT);
}

function renderHomeProjects() {
  const section = document.getElementById("homeProjectsSection");
  const grid = document.getElementById("homeProjectsGrid");
  if (!section || !grid) return;

  const picked = homeFeaturedProjects();
  if (!picked.length) { section.style.display = "none"; return; }
  section.style.display = "";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

  // Re-rendering identical markup would restart the entry animation and throw
  // away any avatar that had already decoded, and renderHomeStats runs again on
  // every data refresh.
  const signature = picked.map((p) => `${projectId(p)}:${archivedDocCount([p])}`).join("|");
  if (grid.dataset.signature === signature) return;
  grid.dataset.signature = signature;

  grid.innerHTML = picked.map((project) => {
    const team = Array.isArray(project.team) ? project.team : Object.values(project.team || {});
    const sorted = [...team].sort((a, b) => {
      if (a.leader && !b.leader) return -1;
      if (!a.leader && b.leader) return 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    // Four faces, then "+n". A full team of seven turns the row into a wall.
    const shown = sorted.slice(0, 4);
    const rest = sorted.length - shown.length;
    const faces = shown.map((m) => {
      const student = resolveTeamMemberRecord(m);
      const initials = esc(getInitials(m.name || ""));
      const bg = student ? esc(avatarColor(student)) : "";
      // Initials sit underneath and the photo covers them once it decodes, so a
      // photo that never loads leaves a face rather than a hole. No retry ladder
      // here (the grid's cards own that) — this is a preview, and one failed
      // request must not turn into four.
      const img = student && student.photo
        ? `<img class="home-proj-face-img" alt="" loading="lazy" decoding="async" src="${esc(sizedPhotoUrl(student.photo, PHOTO_W_PILL))}">`
        : "";
      return `<span class="home-proj-face" style="background:${bg}" title="${esc(m.name || "")}">${initials}${img}</span>`;
    }).join("");
    const more = rest > 0 ? `<span class="home-proj-face is-more">+${rest}</span>` : "";

    // Plain chips, not Thesis.cardBadge — that renders <a>s to the archive, and
    // the whole card is one <button>. They also shouldn't be links here: this
    // card's one job is to open the project, where the real Open/Download
    // controls live with their DOIs.
    const docs = HOME_DOC_LABELS
      .filter(([kind]) => { const d = project[kind]; return d && (d.status === "published" || d.status === "partial"); })
      .map(([, label]) => `<span class="home-proj-doc">${label}</span>`)
      .join("");

    return `<button type="button" class="home-proj-card" data-action="home-project" data-project="${esc(projectId(project))}">
        <span class="home-proj-cat">${esc(project.category || "Graduation project")}</span>
        <span class="home-proj-name">${esc(project.name || "Untitled project")}</span>
        <span class="home-proj-faces">${faces}${more}</span>
        ${docs ? `<span class="home-proj-docs">${docs}</span>` : ""}
      </button>`;
  }).join("");

  // A photo that 404s hides itself and the initials show through.
  grid.querySelectorAll(".home-proj-face-img").forEach((img) => {
    img.addEventListener("error", () => { img.style.display = "none"; }, { once: true });
  });

  const all = document.getElementById("homeProjectsAll");
  if (all) {
    const n = (GRADUATION_PROJECTS || []).length;
    all.textContent = n > HOME_PROJECT_COUNT ? `Browse all ${n} projects` : "Browse the projects";
  }
}

// Small count-up animation (reused by home stats).
function animateCount(el, target) {
  // A number that is already on screen does not count itself up again. Home is
  // re-rendered by every payload (three in the first second of a warm load) and
  // by every visit to the tab, and each pass restarted the roll from 0 — four
  // stat tiles spinning for no reason, which is the "everything is flickering"
  // the site was showing on reload.
  if (el.textContent === String(target)) return;
  const duration = 1200;
  const start = performance.now();
  function tick(now) {
    const p = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - p) * (1 - p);
    el.textContent = Math.round(target * eased);
    if (p < 1) requestAnimationFrame(tick);
    else el.textContent = target;
  }
  requestAnimationFrame(tick);
}

// ===== Graduation Projects Data =====
// Loaded from data/projects.js

let currentProjectCat = "All";

// SVG icons per project *family*. Categories were broadened (e.g. "Digital IC
// Design", "Embedded Systems", "Networking"…), so we key the icons by a small
// set of families and resolve any category to one of them via categoryFamily().
// This way every project gets an icon + colour, not just the original three.
const PROJ_ICONS = {
  digital: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/></svg>`,
  // Embedded and network keep the marks the site has always used. They were
  // briefly redrawn as line icons for consistency with the rest of the set;
  // the owner asked for the originals back, so these two are FIXED — treat
  // them as the site's identity for those tracks, not as a style choice to
  // be revisited. The PNG is a raster and therefore ignores --cat-stroke;
  // .proj-card-img-icon's filter is what tints it, and every container that
  // can show a category mark sizes that class alongside its svg rule.
  embedded: `<img src="icons/embedded_icon.png" alt="" class="proj-card-img-icon" />`,
  network: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  // The old one was a second chip with a smaller core — indistinguishable
  // from `digital` at 22px, which is the size it actually renders at.
  ai: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.85 5.05L18.9 9.9l-5.05 1.85L12 16.8l-1.85-5.05L5.1 9.9l5.05-1.85L12 3z"/><path d="M18.4 15l.75 2.05 2.05.75-2.05.75-.75 2.05-.75-2.05-2.05-.75 2.05-.75.75-2.05z"/></svg>`,
  robotics: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 8V5M12 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM2 13v2M22 13v2"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/></svg>`,
  control: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
  comms: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.93 19.07A10 10 0 0 1 4.93 4.93M19.07 4.93a10 10 0 0 1 0 14.14M7.76 16.24a6 6 0 0 1 0-8.49M16.24 7.76a6 6 0 0 1 0 8.49"/><circle cx="12" cy="12" r="2"/></svg>`,
  signal: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12c1.5 0 1.5-7 3-7s1.5 14 3 14 1.5-9 3-9 1.5 5 3 5 1.5-3 3-3 1.5 2 3 2"/></svg>`,
  rf: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="11"/><path d="M5 11l7-8 7 8"/><circle cx="12" cy="20" r="1"/><path d="M8 11h8"/></svg>`,
  power: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  biomedical: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2 5 4-10 2 5h6"/></svg>`,
  security: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  software: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  // The four faculty departments that had no family of their own. Without
  // these, every Civil / Architecture / Mechanical / Petroleum project fell
  // through to the `digital` default and wore an integrated-circuit icon.
  civil: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 21h20"/><path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6"/><path d="M9 11h.01M15 11h.01"/></svg>`,
  architecture: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M12 3L4 21M12 3l8 18"/><circle cx="12" cy="5" r="2"/><path d="M7 15h10"/></svg>`,
  mechanical: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2"/></svg>`,
  petroleum: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V7l7 5V7l7 5v9"/><path d="M2 21h20"/><path d="M12 7V3"/></svg>`,
};

// Map a free-text category (new or legacy) onto one of the icon families above.
// Keyword-based so "Digital IC Design", "ASIC Verification" → digital, etc.
function categoryFamily(category) {
  const c = String(category || "").toLowerCase();
  if (/embedded|firmware|iot|microcontroller|rtos/.test(c)) return "embedded";
  if (/digital|asic|fpga|verilog|vlsi|ic design/.test(c)) return "digital";
  if (/network|cloud|web|backend|frontend|full.?stack|software|devops|mobile|app/.test(c)) {
    return /network/.test(c) ? "network" : "software";
  }
  if (/security|cyber|crypto/.test(c)) return "security";
  if (/\bai\b|artificial|machine learning|deep learning|\bml\b|computer vision|\bnlp\b|neural|data science|data analysis/.test(c)) return "ai";
  if (/robot|automation|mechatron/.test(c)) return "robotics";
  if (/control|plc|scada/.test(c)) return "control";
  if (/communication|comms|wireless|5g|telecom/.test(c)) return "comms";
  if (/signal|dsp|audio|image proc/.test(c)) return "signal";
  if (/\brf\b|antenna|microwave|radar/.test(c)) return "rf";
  if (/power|energy|electronics|grid|battery|renewable/.test(c)) return "power";
  if (/bio|medical|health|ecg|eeg/.test(c)) return "biomedical";
  // ── The non-electrical departments ──
  // Order matters here. Architecture is tested before civil so "Transportation
  // Planning" (urban planning) doesn't get claimed by civil's /transportation/,
  // and petroleum before mechanical so "Petroleum Production Engineering"
  // doesn't get claimed by mechanical's /production/.
  if (/architect|interior|landscape|urban|heritage|housing|planning|cities|\bbim\b/.test(c)) return "architecture";
  if (/petroleum|drilling|reservoir|mining|mineral|\boil\b|\bgas\b|geolog|well log|pipeline|refin/.test(c)) return "petroleum";
  if (/structur|construction|concrete|geotech|bridge|highway|surveying|irrigation|hydraul|water|wastewater|sanitary|transportation|traffic|\bgis\b/.test(c)) return "civil";
  if (/mechanic|manufactur|hvac|refrigerat|thermo|automotive|aerospace|\bcad\b|\bcfd\b|material|machining|production|maintenance/.test(c)) return "mechanical";
  return "digital"; // sensible default so a card never renders without an icon
}

// The icon HTML + the family class for a given category (used by both the
// Projects grid and the profile's Graduation Project tab so they always match).
function categoryIcon(category) {
  const fam = categoryFamily(category);
  return { html: PROJ_ICONS[fam] || PROJ_ICONS.digital, family: fam };
}
// portal.js is an ES module and can't see this file's scope. Every list that
// shows a project — the grid, the profile tab, the admin picker, the pending
// queue, the project chooser — now draws its icon from HERE, so a category
// looks the same everywhere it appears.
window.categoryIcon = categoryIcon;
window.categoryFamily = categoryFamily;

// Display labels for category badges
const CAT_LABELS = {
  Digital: "Digital Design",
  Embedded: "Embedded Systems",
  Network: "Network",
};

/** The label to show for a category, falling back to the raw value. Uses an
 * own-property check: a project whose category is "constructor" or "toString"
 * would otherwise read a function off Object.prototype and render it. */
function catDisplayLabel(category) {
  return Object.prototype.hasOwnProperty.call(CAT_LABELS, category)
    ? CAT_LABELS[category]
    : category || "";
}

// The category tabs were removed in favour of the Filter (Track / University /
// …) popover, so currentProjectCat stays "All" and category filtering now lives
// in the Track dimension. Kept as a thin helper for any remaining callers
// (e.g. openProjectFromId resetting the view) — it no longer touches the DOM.
function switchProjectCat(cat) {
  currentProjectCat = cat;
  renderProjects();
}

// The projects grid has no markup skeletons of its own (index.html leaves it
// empty), so its loading state is built here — the shape of a card, none of its
// claims. Used before the data settles AND while the reveal gate is shut.
// The placeholders ship in the markup (index.html), so the usual case here is
// "leave them exactly where they are" — repainting identical HTML would restart
// every sweep mid-stroke. This rebuilds them only if something has already
// emptied the grid, e.g. a campus switch back into a still-loading state.
function projectsLoadingSkeleton(grid) {
  if (grid.querySelector(":scope > .project-skeleton")) return;
  setHtmlIfChanged(grid, Array.from({ length: 6 }).map(() => `
    <div class="project-card project-skeleton" aria-hidden="true">
      <span class="skeleton-box sk-line sk-title"></span>
      <span class="skeleton-box sk-line sk-meta"></span>
      <span class="skeleton-box sk-line sk-body"></span>
      <span class="skeleton-box sk-line sk-body sk-short"></span>
    </div>`).join(""));
}

function renderProjects(animate = true) {
  const grid = document.getElementById("projectsGrid");
  if (!grid) return;
  updateProjectsHeading();
  // Held on the loading skeleton until the screen is released — the same single
  // reveal as the yearbook (see maybeRevealGrids).
  if (!_gridsRevealed) return projectsLoadingSkeleton(grid);
  grid.dataset.dbv = String(_dbVersion); // rendered against the current data

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Combine the category tab + the text search + the dimension filters
  // (University / Faculty / Department / Class / Track), then sort by project
  // name — the title the card actually shows. A project that isn't named yet
  // has no title to sort on, so those sink to the end, ordered by team leader.
  const leaderName = (p) => { const l = (p.team || []).find((m) => m.leader); return l ? l.name : ""; };
  const filtered = campusProjects()
    .filter((p) => currentProjectCat === "All" || p.category === currentProjectCat)
    .filter((p) => matchesProjectScope(p))
    .filter((p) => matchesProjectSearch(p))
    .sort((a, b) => {
      const aName = (a.name || a.title || "").trim();
      const bName = (b.name || b.title || "").trim();
      if (!aName !== !bName) return aName ? -1 : 1; // unnamed projects last
      return (aName && bName)
        ? aName.localeCompare(bName, undefined, { sensitivity: "base", numeric: true })
        : leaderName(a).localeCompare(leaderName(b));
    });

  if (filtered.length === 0) {
    grid.dataset.sig = "";
    // Same rule as the yearbook: before the first payload settles, an empty
    // grid means "still arriving", not "there are none". Telling a visitor
    // this campus has no projects and then filling the grid a second later is
    // a lie that reads as a glitch — hold a loading skeleton instead.
    if (!_dataSettled) return projectsLoadingSkeleton(grid);
    setHtmlIfChanged(grid, `<p class="no-projects">${projectsEmptyMessage()}</p>`);
    return;
  }

  // Same guard as the yearbook grid: a warm load applies three payloads in the
  // first second, and rebuilding the cards each time re-fetched every team
  // avatar and replayed the entrance animation. Skip when nothing a card paints
  // has changed. (See yearbookRenderSignature for the full reasoning.)
  const sig = JSON.stringify(filtered.map((p) => [
    p._key, p.category, p.name || p.title || "", p.description || "",
    (p.tracks || []).join("|"),
    (p.team || []).map((m) => [m.name, m.leader ? 1 : 0, memberStudentId(m), m.uid || ""]),
    window.Thesis ? String(window.Thesis.cardBadge(p) || "") : "",
  ]));
  if (grid.dataset.sig === sig && gridCardCount(grid) === filtered.length) {
    filtered.forEach((project, i) => {
      const card = grid.children[i];
      if (card) card._project = project;
    });
    return;
  }
  grid.dataset.sig = sig;

  grid.innerHTML = "";
  grid.__lastHtml = null; // the cards are built node by node — drop the loading/empty marker

  // Same rule as the yearbook: this render animates the cards it builds, and a
  // tab entry onto an unchanged grid replays it on the nodes already there.
  const staggerLimit = animate ? PROJECT_STAGGER_LIMIT : 0;

  filtered.forEach((project, idx) => {
    // Per-project key so "All" view colours each card by its own category. The
    // family (digital/embedded/…) drives both the colour and the icon, so any
    // category — old or newly added — still gets a styled icon top-right.
    const catKey = categoryFamily(project.category);
    const card = document.createElement("div");
    card.className = `project-card cat-${catKey}`;
    staggerCardIn(card, idx, staggerLimit);
    if (project._key) card.dataset.projKey = project._key;

    // ── Card Top: badge + icon ──
    const cardTop = document.createElement("div");
    cardTop.className = "project-card-top";
    const iconSvg = categoryIcon(project.category).html;
    // `category` is free text a team member types into their own project and
    // is rendered on the public grid for every visitor — it must be escaped.
    // It wasn't, which made the badge a stored-XSS sink reachable by anyone
    // who could edit a project. (The project DETAIL overlay already escaped
    // the same value; only the card missed it.) Own-property lookup too, so a
    // category of "constructor" reads a label rather than Object.prototype's.
    const catLabel = catDisplayLabel(project.category);
    cardTop.innerHTML = `
            <span class="project-cat-badge cat-${catKey}">${iconSvg} ${escHtml(catLabel)}</span>
            <div class="project-card-icon cat-${catKey}">${iconSvg}</div>
        `;

    // ── Team Section ──
    const teamSection = document.createElement("div");
    teamSection.className = "project-team";

    const teamLabel = document.createElement("span");
    teamLabel.className = "project-team-label";
    teamLabel.textContent = "Team";

    const membersRow = document.createElement("div");
    membersRow.className = "project-members";

    // Sort team: leader first, then rest alphabetically
    const sortedTeam = [...(project.team || [])].sort((a, b) => {
      if (a.leader && !b.leader) return -1;
      if (!a.leader && b.leader) return 1;
      return a.name.localeCompare(b.name);
    });

    sortedTeam.forEach((member) => {
      const student = resolveTeamMemberRecord(member);

      const pill = document.createElement("button");
      pill.className =
        "project-member-pill" + (member.leader ? " is-leader" : "");
      pill.title = member.leader ? `${member.name} — Team Leader` : member.name;
      pill.type = "button";

      // Crown for leader — star SVG
      if (member.leader) {
        const leaderIcon = document.createElement("span");
        leaderIcon.className = "leader-icon";
        leaderIcon.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
        pill.appendChild(leaderIcon);
      }

      // Avatar — show initials first, swap to photo lazily when card enters viewport
      if (student && student.photo) {
        const fb = document.createElement("span");
        fb.className = "member-avatar-sm-initials";
        fb.style.background = avatarColor(student);
        fb.textContent = getInitials(member.name);
        pill.appendChild(fb);

        const img = document.createElement("img");
        img.alt = member.name;
        img.className = "member-avatar-sm";
        img.style.display = "none";
        pill.appendChild(img);

        let retryCount = 0;
        let cancelled = false;
        const MAX_RETRIES = 3;
        const RETRY_DELAYS = [2000, 4000, 8000];
        const unwatch = _watchCardRemoval(pill, "projectsGrid", () => { cancelled = true; });

        function tryLoadMember() {
          if (cancelled) return;
          let url = r2PhotoUrl(student.photo);
          if (retryCount === 1) url = url.replace(/\.jpg$/i, '.jpeg');
          else if (retryCount === 2) url = url.replace(/\.jpg$/i, '.webp');
          else if (retryCount > 2) {
            const sep = url.includes("?") ? "&" : "?";
            url = url.replace(/\.jpg$/i, '.webp') + sep + "_r=" + retryCount;
          }
          // PHOTO_W_FACE, not a width of this pill's own — the same url the
          // yearbook card and the prefetch use, so this is a cache hit.
          url = sizedPhotoUrl(url, PHOTO_W_FACE);
          img.onload = () => {
            if (cancelled) return;
            img.style.display = "";
            if (pill.contains(fb)) pill.replaceChild(img, fb);
            unwatch();
          };
          img.onerror = () => {
            if (cancelled) return;
            if (retryCount < MAX_RETRIES) {
              setTimeout(() => { retryCount++; tryLoadMember(); }, RETRY_DELAYS[retryCount] || 8000);
            }
          };
          img.src = url;
        }

        // ── Lazy load: start only when the project card enters the viewport ──
        const io = new IntersectionObserver((entries, obs) => {
          if (entries[0].isIntersecting) {
            obs.disconnect();
            tryLoadMember();
          }
        }, { rootMargin: "200px" });
        // Observe the parent project-card (pill may not be in DOM yet)
        const parentCard = pill.closest(".project-card") || pill;
        io.observe(parentCard);
      } else {
        const av = document.createElement("span");
        av.className = "member-avatar-sm-initials";
        // An unresolved member still gets a stable colour, keyed off whatever
        // identity the team entry carries.
        av.style.background = avatarColor(student || memberStudentId(member) || member.name);
        av.textContent = getInitials(member.name);
        pill.appendChild(av);
      }

      const nameSpan = document.createElement("span");
      nameSpan.textContent = member.name;
      pill.appendChild(nameSpan);

      // Click → open student modal (pass teamLeader flag for leaders)
      if (student) {
        pill.style.cursor = "pointer";
        const studentData = member.leader
          ? { ...student, teamLeader: true }
          : student;
        pill.addEventListener("click", () => openPhotoModal(studentData));
      } else {
        pill.style.cursor = "default";
        pill.style.opacity = "0.7";
      }

      membersRow.appendChild(pill);
    });

    teamSection.appendChild(teamLabel);
    teamSection.appendChild(membersRow);

    // ── Track badges (project's own tracks: primary first, then sub-tracks) ──
    const tracks = projectTracks(project);
    let tracksEl = null;
    if (tracks.length) {
      tracksEl = document.createElement("div");
      tracksEl.className = "project-tracks";
      tracksEl.innerHTML = tracks
        .map((t, i) =>
          `<span class="project-track-chip${i === 0 ? " is-primary" : ""}">${esc(t)}</span>`
        )
        .join("");
    }

    // ── Description (rendered Markdown, truncated on the card) ──
    // No description → the same slot renders a quiet empty state instead, so
    // the card keeps its shape and its rhythm rather than opening a hole
    // between the track chips and the team row.
    const descEl = document.createElement("div");
    if (project.description) {
      descEl.className = "project-desc md-rendered";
      descEl.innerHTML = renderMarkdown(project.description);
    } else {
      descEl.className = "desc-empty desc-empty-card";
      descEl.innerHTML = emptyDescriptionInner();
    }

    card.appendChild(cardTop);
    // ── Project name (between category badge and track chips) ──
    const projName = project.name || project.title || "";
    if (projName) {
      const nameEl = document.createElement("h3");
      nameEl.className = "project-card-name";
      nameEl.textContent = projName;
      card.appendChild(nameEl);
    }
    if (tracksEl) card.appendChild(tracksEl);
    card.appendChild(descEl);
    card.appendChild(teamSection);

    // ── Book badge (appears only when published) ──
    if (window.Thesis) {
      const bookHtml = window.Thesis.cardBadge(project);
      if (bookHtml) {
        const bookEl = document.createElement("div");
        bookEl.className = "project-book-row";
        bookEl.innerHTML = bookHtml;
        card.appendChild(bookEl);
      }
    }

    // ── Make the card clickable → open a full project detail modal ──
    card.classList.add("project-card-clickable");
    // Live record off the node, not this closure — the signature guard above
    // keeps these cards across payloads and re-points `_project`.
    card._project = project;
    card.addEventListener("click", (e) => {
      // Don't hijack clicks on member pills (they open their own modal)
      if (e.target.closest(".project-member-pill")) return;
      // Don't hijack clicks on the book badge (it links to the archive)
      if (e.target.closest("[data-book]")) return;
      openProjectDetailModal(card._project, sortedTeam);
    });

    grid.appendChild(card);
  });


}

// ===== Project detail: icons + repo-link helpers =====
const PD_ICON_GITHUB = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>`;
const PD_ICON_LINK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;
const PD_ICON_SUPERVISOR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>`;

const PD_ICON_GITLAB = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 21.4-3.3-10.2H15.3L12 21.4Zm-9.3-10.2h6L12 21.4 2.7 11.2Zm18.6 0L12 21.4l3.3-10.2h6ZM8.7 11.2 6.6 4.7c-.1-.3-.6-.3-.7 0l-2.1 6.5h4.9Zm11.5 0L18 4.7c-.1-.3-.5-.3-.6 0l-2.1 6.5h4.9Z"/></svg>`;
const PD_ICON_CODE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>`;
const PD_ICON_VIDEO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></svg>`;
const PD_ICON_DOC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7l-5-5Z"/><path d="M14 2v5h5"/><path d="M9 13h6M9 17h6"/></svg>`;
const PD_ICON_DESIGN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19l7-7 2 2-7 7-2-2Z"/><path d="M18 13 8.5 3.5a2.1 2.1 0 0 0-3 3L15 16"/><path d="M2 22l4-1-3-3-1 4Z"/></svg>`;
const PD_ICON_DATA = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>`;
const PD_ICON_SITE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 0 20a15.3 15.3 0 0 1 0-20Z"/></svg>`;

/* ── What is this link? ────────────────────────────────────────────────────
 *
 * The field started life as "the GitHub repo", so a link was either a GitHub
 * URL (GitHub mark) or Not-GitHub (a chain link) — and once teams could add
 * several links with their own names, "Not-GitHub" started covering the demo
 * video, the dataset, the Drive folder with the poster, and the deployed site.
 * A chain link on all of them tells the reader nothing about which is which.
 *
 * So the host decides an ICON and a fallback NAME. Two rules:
 *
 *   1. The name the team typed ALWAYS wins. This only fills a blank.
 *   2. The fallback is the SERVICE, not a category — a YouTube link nobody
 *      named says "YouTube", not "Video"; a Drive link says "Google Drive".
 *      "Video" describes it, but the reader already knows it is a video from
 *      the icon; what they don't know, and what decides whether they click,
 *      is where it is going.
 *
 * Icons are shared across a family (one play glyph for every video host) —
 * a per-service logo set is a maintenance burden and the family is what the
 * picture is for. Names are not shared.
 *
 * Ordered: the first pattern that matches wins, so `drive.google.com` is
 * matched before any generic google rule could claim it.
 */
const LINK_KINDS = [
  { re: /(^|\.)github\.com$/i,          icon: PD_ICON_GITHUB, name: "GitHub" },
  { re: /(^|\.)gitlab\.com$/i,          icon: PD_ICON_GITLAB, name: "GitLab" },
  { re: /(^|\.)bitbucket\.org$/i,       icon: PD_ICON_CODE,   name: "Bitbucket" },
  { re: /(^|\.)codeberg\.org$/i,        icon: PD_ICON_CODE,   name: "Codeberg" },
  { re: /(^|\.)sourceforge\.net$/i,     icon: PD_ICON_CODE,   name: "SourceForge" },

  { re: /(^|\.)(youtube\.com|youtu\.be)$/i, icon: PD_ICON_VIDEO, name: "YouTube" },
  { re: /(^|\.)vimeo\.com$/i,           icon: PD_ICON_VIDEO,  name: "Vimeo" },
  { re: /(^|\.)dailymotion\.com$/i,     icon: PD_ICON_VIDEO,  name: "Dailymotion" },

  { re: /(^|\.)drive\.google\.com$/i,   icon: PD_ICON_DOC,    name: "Google Drive" },
  { re: /(^|\.)docs\.google\.com$/i,    icon: PD_ICON_DOC,    name: "Google Docs" },
  { re: /(^|\.)dropbox\.com$/i,         icon: PD_ICON_DOC,    name: "Dropbox" },
  { re: /(^|\.)(onedrive\.live\.com|1drv\.ms)$/i, icon: PD_ICON_DOC, name: "OneDrive" },
  { re: /(^|\.)notion\.(so|site)$/i,    icon: PD_ICON_DOC,    name: "Notion" },

  { re: /(^|\.)zenodo\.org$/i,          icon: PD_ICON_DOC,    name: "Zenodo" },
  { re: /(^|\.)arxiv\.org$/i,           icon: PD_ICON_DOC,    name: "arXiv" },
  { re: /(^|\.)doi\.org$/i,             icon: PD_ICON_DOC,    name: "DOI" },
  { re: /(^|\.)researchgate\.net$/i,    icon: PD_ICON_DOC,    name: "ResearchGate" },
  { re: /(^|\.)ieee\.org$/i,            icon: PD_ICON_DOC,    name: "IEEE" },
  { re: /(^|\.)archive\.org$/i,         icon: PD_ICON_DOC,    name: "Internet Archive" },
  { re: /(^|\.)academia\.edu$/i,        icon: PD_ICON_DOC,    name: "Academia.edu" },

  { re: /(^|\.)figma\.com$/i,           icon: PD_ICON_DESIGN, name: "Figma" },
  { re: /(^|\.)behance\.net$/i,         icon: PD_ICON_DESIGN, name: "Behance" },
  { re: /(^|\.)dribbble\.com$/i,        icon: PD_ICON_DESIGN, name: "Dribbble" },
  { re: /(^|\.)canva\.com$/i,           icon: PD_ICON_DESIGN, name: "Canva" },

  { re: /(^|\.)kaggle\.com$/i,          icon: PD_ICON_DATA,   name: "Kaggle" },
  { re: /(^|\.)huggingface\.co$/i,      icon: PD_ICON_DATA,   name: "Hugging Face" },
  { re: /(^|\.)colab\.research\.google\.com$/i, icon: PD_ICON_DATA, name: "Colab" },
  { re: /(^|\.)wandb\.ai$/i,            icon: PD_ICON_DATA,   name: "Weights & Biases" },

  { re: /(^|\.)vercel\.app$/i,          icon: PD_ICON_SITE,   name: "Vercel" },
  { re: /(^|\.)netlify\.app$/i,         icon: PD_ICON_SITE,   name: "Netlify" },
  { re: /(^|\.)github\.io$/i,           icon: PD_ICON_SITE,   name: "GitHub Pages" },
  { re: /(^|\.)pages\.dev$/i,           icon: PD_ICON_SITE,   name: "Cloudflare Pages" },
  { re: /(^|\.)herokuapp\.com$/i,       icon: PD_ICON_SITE,   name: "Heroku" },
  { re: /(^|\.)streamlit\.app$/i,       icon: PD_ICON_SITE,   name: "Streamlit" },
  { re: /(^|\.)render\.com$/i,          icon: PD_ICON_SITE,   name: "Render" },

  { re: /(^|\.)linkedin\.com$/i,        icon: PD_ICON_SITE,   name: "LinkedIn" },
];

// The host, from any of the shapes a link is stored in — a full URL, a bare
// host path (`github.com/x/y`), or an SSH remote.
function linkHost(url) {
  const u = String(url || "").trim();
  const ssh = u.match(/^git@([^:]+):/i);
  if (ssh) return ssh[1].toLowerCase();
  try {
    const host = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname
      .replace(/^www\./i, "").toLowerCase();
    // A hostname with no dot is not one: `new URL("https://not a url")` parses
    // happily and hands back "not", which would otherwise be drawn as a
    // website. No host → the neutral chain link, which is the honest icon for
    // something we can't identify.
    return host.includes(".") ? host : "";
  } catch {
    return "";
  }
}

function linkKind(url) {
  const host = linkHost(url);
  if (!host) return { icon: PD_ICON_LINK, name: "Link" };
  const hit = LINK_KINDS.find((k) => k.re.test(host));
  if (hit) return { icon: hit.icon, name: hit.name };
  // A host we don't recognise: name it after itself. The team's own domain is
  // a better answer than "Website" for the same reason "YouTube" beats
  // "Video" — the reader wants to know where the link goes, and the host is
  // exactly that. Kept to two labels so a long subdomain chain can't push the
  // URL beside it off the row.
  return { icon: PD_ICON_SITE, name: host.split(".").slice(-2).join(".") };
}
window.linkKind = linkKind;

// A link can be stored as a full URL, a bare host path, or an SSH remote — and
// it may be missing entirely. These normalise all of that for display.
// (`isGithubUrl` used to live here; linkKind subsumed it — GitHub is one row in
// LINK_KINDS now rather than the one special case the whole field bent around.)
function repoHref(repo) {
  const u = String(repo || "").trim();
  const ssh = u.match(/^git@github\.com:(.+?)(\.git)?$/i);
  if (ssh) return `https://github.com/${ssh[1]}`;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}
function repoLabel(repo) {
  return String(repo || "").trim()
    .replace(/^git@github\.com:/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/^github\.com\//i, "")   // GitHub is already named by its icon+label
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
}
// A project may carry several code links (`repos`), and every project saved
// before it could carries exactly one (`repo`). Both shapes reach the front
// end — an R2 shard published a minute ago against the old build, a card the
// editor patched in memory — so normalising is not optional here.
function projectRepoList(project) {
  const list = (project && Array.isArray(project.repos) ? project.repos : [])
    .map((r) => (typeof r === "string" ? { url: r } : (r || {})))
    .filter((r) => String(r.url || "").trim());
  if (list.length) return list;
  const legacy = String((project && project.repo) || "").trim();
  return legacy ? [{ url: legacy }] : [];
}

// Supervisor, repository, and the project's documents — one rectangle, one
// list. Shared by the project detail modal and the Graduation Project tab on a
// profile, so a project reads the same wherever it is shown. The supervisor row
// always renders — a missing supervisor is the department's answer, not the
// team's, so a muted placeholder there costs nobody anything.
//
// The project's documents are rows here rather than a section of their own
// because they're the same kind of fact about the project as who supervised it
// and where the code lives — and a row that matches its neighbours gets read,
// while a panel bolted on underneath gets skipped.
//
// `viewer.canEdit` decides whether the empty document rows show at all. A
// stranger sees a Book row only once there is a book to open: an "Add the
// project book" prompt they can't act on — or worse, a "no book" marker — turns
// the grid into a list of who hasn't finished.
//
// The repository row follows the same rule, and for the same reason: "Not
// linked yet" is a public note that this team hasn't published its code, on a
// card its owner can't answer. The team and the admin still see it, because for
// them it's the reminder that the field exists and is empty.
function projectDetailsHtml(project, viewer) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
  const supervisor = `<div class="pd-detail">
      <span class="pd-detail-icon">${PD_ICON_SUPERVISOR}</span>
      <span class="pd-detail-label">Supervisor</span>
      ${project.supervisor
        ? `<span class="pd-detail-val">${esc(project.supervisor)}</span>`
        : `<span class="pd-detail-val pd-detail-none">Not assigned yet</span>`}
    </div>`;

  // One row per link, and the ICON follows what the link actually is — see
  // LINK_KINDS. These stopped being "the repo" the moment a team could add
  // several: the second one is as often the demo video, the dataset or the
  // deployed site as it is a second repository, and drawing a chain link on
  // all of them made the list say nothing until you clicked each row.
  //
  // The NAME the team typed always wins; the kind only supplies the fallback,
  // so an unnamed GitHub link still reads "GitHub" exactly as it always did.
  // With no links at all the row is the team's own to-do, so only they see it.
  const repoList = projectRepoList(project);
  const repo = repoList.length
    ? repoList.map((r) => {
        const kind = linkKind(r.url);
        const name = String(r.label || "").trim() || kind.name;
        return `<div class="pd-detail">
      <span class="pd-detail-icon">${kind.icon}</span>
      <span class="pd-detail-label" title="${esc(name)}">${esc(name)}</span>
      <a href="${esc(repoHref(r.url))}" target="_blank" rel="noopener noreferrer" class="pd-repo-link" title="${esc(repoLabel(r.url))}">${esc(repoLabel(r.url))}</a>
    </div>`;
      }).join("")
    // title on the link, because the phone layout clamps it to one line with an
    // ellipsis (style.css @600px) — the full path has to stay reachable without
    // following the link.
    : (viewer && viewer.canEdit)
      ? `<div class="pd-detail">
      <span class="pd-detail-icon">${PD_ICON_LINK}</span>
      <span class="pd-detail-label">Links</span>
      <span class="pd-detail-val pd-detail-none">Nothing linked yet</span>
    </div>`
      : "";

  const docs = window.Thesis
    ? window.Thesis.detailRows(project, { canEdit: !!(viewer && viewer.canEdit) })
    : "";

  return `<div class="pd-details">${supervisor}${repo}${docs}</div>`;
}

// ===== Project edit history (admin-only) =====
// The trail lives in a separate, append-only Firebase node (projectAudit/$pid)
// that only the admin can read and no member can rewrite or delete — see the
// rules in database.rules.json. portal.js owns the Firebase handle, so the pane
// pulls the entries through window.fetchProjectAudit(). Each entry is {at,
// action, uid, email, name, role, changes:[{field,from,to}]}.
//
// Legacy fallback: a few projects briefly carried the log inside their own
// record (project.editLog) before it moved to the audit node. Still render that
// if the audit node has nothing.
function projectEditLog(project) {
  const raw = project && project.editLog;
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : Object.values(raw);
  return list
    .filter((e) => e && typeof e === "object")
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}

// "3 hours ago" / "5 days ago" — the exact stamp rides in the title attribute.
function editLogWhen(ts) {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(ts).toLocaleDateString();
}

function projectHistoryHtml(log) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
  if (!Array.isArray(log) || !log.length) {
    return `<p class="pd-hist-empty">No edits recorded yet. The trail starts with the next save.</p>`;
  }
  // Numbered oldest-first (#1 = the first ever edit) but listed newest-first, so
  // "who edited it second" is readable straight off the list.
  const total = log.length;
  // A change is {field, from, to}. Entries written before the values were
  // recorded are a bare field name — still render those, just without the diff.
  // A list field (Team, Repositories) records only what moved, as "removed: …"
  // on one side and "added: …" on the other. Where nothing moved in one
  // direction that side is blank because there was nothing to say, not because
  // a value was cleared — so it renders as the one side, with no arrow and no
  // "empty" facing it. A blank scalar still means cleared and still says so.
  const LIST_SIDE = /^(added|removed): /;
  const changeHtml = (c) => {
    if (typeof c === "string") return `<div class="pd-hist-change"><span class="pd-hist-chip">${esc(c)}</span></div>`;
    if (!c || !c.field) return "";
    const val = (v, cls) => (String(v || "").trim()
      ? `<span class="pd-hist-val ${cls}">${esc(v)}</span>`
      : `<span class="pd-hist-val pd-hist-val-empty">empty</span>`);
    const from = String(c.from || "").trim();
    const to = String(c.to || "").trim();
    const diff = (!to && LIST_SIDE.test(from)) ? val(from, "pd-hist-from")
      : (!from && LIST_SIDE.test(to)) ? val(to, "pd-hist-to")
      : `${val(from, "pd-hist-from")}<span class="pd-hist-arrow">→</span>${val(to, "pd-hist-to")}`;
    return `<div class="pd-hist-change">
      <span class="pd-hist-chip">${esc(c.field)}</span>
      <span class="pd-hist-diff">${diff}</span>
    </div>`;
  };
  // What the entry says happened. The server writes schema actions
  // (lib/schema.ts ProjectAuditAction) — "create", "edit", "thesis-upload",
  // "proposal-publish"… — so this maps them to a phrase rather than testing
  // for one and calling everything else "edited". "created"/"updated" are the
  // pre-rewrite RTDB spellings; entries written then are still in the trail.
  const ACTION_TEXT = {
    create: "created the project",
    created: "created the project",
    edit: "edited",
    updated: "edited",
    approve: "approved",
    delete: "deleted the project",
    "member-add": "added a member",
    "member-remove": "removed a member",
  };
  const actionText = (a) => {
    if (!a) return "edited";
    if (ACTION_TEXT[a]) return ACTION_TEXT[a];
    // "<kind>-<verb>" — thesis-upload, presentation-remove, proposal-publish…
    const m = /^(thesis|proposal|presentation)-(upload|publish|reject|remove)$/.exec(a);
    if (m) {
      const noun = m[1] === "thesis" ? "the book" : "the " + m[1];
      return { upload: "uploaded", publish: "published", reject: "rejected", remove: "removed" }[m[2]] + " " + noun;
    }
    return String(a).replace(/-/g, " ");
  };

  return `<ol class="pd-hist-list">${log.map((e, i) => {
    // An entry always carries a uid (the rules pin it to the writer's token).
    // portal.js's fetchProjectAudit has already resolved that uid to a name
    // through profiles/{uid} → students/{id}, so "Account 0Fqru1" now means
    // the account genuinely has no card behind it — someone who signed in,
    // edited, and never claimed a profile — not merely an old entry.
    const who = e.name || e.email || (e.uid ? "Account " + String(e.uid).slice(0, 6) : "Unknown");
    const stamp = e.at ? new Date(e.at).toLocaleString() : "";
    const changes = Array.isArray(e.changes) ? e.changes : [];
    const isAdminEntry = e.role === "admin";
    return `<li class="pd-hist-item">
      <span class="pd-hist-num">#${total - i}</span>
      <div class="pd-hist-body">
        <div class="pd-hist-line">
          <span class="pd-hist-who">${esc(who)}</span>
          ${e.role ? `<span class="pd-hist-role pd-hist-role-${isAdminEntry ? "admin" : "member"}">${isAdminEntry ? "Admin" : "Member"}</span>` : ""}
          <span class="pd-hist-action">${esc(actionText(e.action))}</span>
        </div>
        ${e.email && e.email !== who ? `<div class="pd-hist-email">${esc(e.email)}</div>` : ""}
        ${e.via ? `<div class="pd-hist-email">${esc(e.via)}</div>` : ""}
        ${changes.length ? `<div class="pd-hist-changes">${changes.map(changeHtml).join("")}</div>` : ""}
      </div>
      <time class="pd-hist-when" title="${esc(stamp)}">${esc(editLogWhen(e.at))}</time>
    </li>`;
  }).join("")}</ol>`;
}

// ===== Project Detail Modal =====
// Opened when a user clicks a project card in the GP grid. Shows all project
// info in a scrollable overlay: name, category, tracks, full description,
// supervisor, GitHub repo, and clickable team members.
//
// The grid's ProjectCard shard (script.js:fetchFirebaseData) carries
// everything this card RENDERS — team, tracks, category, description,
// supervisor, repo, and the published documents (lib/manifest.ts ProjectCard).
// So the card is complete on first paint, off data the grid already had in
// memory, and opening one costs no network at all.
//
// It did not always: supervisor/repo/documents used to be left to an on-open
// client Firestore read, so every card opened reading "Not assigned yet /
// Not linked yet / Add the project book" and rewrote itself a beat later.
// That is the same content flashing through a wrong state, and on a slow
// connection it reads as data that has gone missing.
//
// The live Firestore doc is still fetched, but only for someone who can EDIT
// this project: the editor needs the fields the public shard deliberately
// omits (a failed upload's `error`, the staging r2Key, licence) and it needs
// them fresher than the publish pipeline's debounce. A visitor spends no read.
function openProjectDetailModal(project, sortedTeam, opts = {}) {
  _renderProjectDetailSync(project, sortedTeam, opts);

  const canEdit = viewerCanEditProject(project);
  if (canEdit && !project._enriched && typeof window.fetchProjectDoc === "function" && project._key) {
    window.fetchProjectDoc(project._key).then((full) => {
      if (!full) return;
      Object.assign(project, full, { _key: project._key, _enriched: true });
      patchRecordPhotos(project);
      if (_openProjectDetail === project) {
        _renderProjectDetailSync(project, sortedTeam, { ...opts, fromHistory: true });
      }
    }).catch(() => {});
  }
}

function _renderProjectDetailSync(project, sortedTeam, opts = {}) {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

  // Re-rendering the card that is ALREADY on screen — the enrichment fetch
  // landing a second after it opened, fresh Firebase data, auth resolving, a
  // save from its own Edit button — must NOT look like the card closed and
  // reopened. Same project → keep the overlay that is already up (and its open
  // animation, and where the description was scrolled to) and swap only the
  // markup inside it. Anything else → the old card really is going away, so it
  // leaves through its own teardown: a bare .remove() would strand its
  // popstate/key listeners, and the next Escape would run TWO close paths and
  // step history back twice.
  const prevOverlay = document.querySelector(".proj-detail-overlay");
  const inPlace = !!prevOverlay && !!_openProjectDetail && !!projectId(project) &&
                  projectId(_openProjectDetail) === projectId(project);
  if (prevOverlay && !inPlace) {
    if (typeof prevOverlay._teardown === "function") prevOverlay._teardown();
    prevOverlay.remove();
  }
  // An in-place re-render's _detachHandlers() is deliberately NOT called here.
  // It is destructive — it flips this render's `closed` flag, so the old close()
  // is dead afterwards — and until the markup is built we don't yet know whether
  // there is anything to re-render at all. It now happens further down, only on
  // the path that actually rewrites the panel. Detaching here and then skipping
  // the rewrite left the card with no working close(): the × still closed it
  // (the new wiring ran) but Back did not.
  const keepScrollTop = inPlace
    ? ((prevOverlay.querySelector(".pd-body") || {}).scrollTop || 0)
    : 0;
  // An in-place refresh (fresh data, auth resolving) rebuilds the panel's markup
  // underneath whatever the reader is doing. If the history pane was covering
  // the card, it has to come back covering the card — and it already owns a
  // history entry, so the re-open must NOT push a second one.
  const keepHistoryOpen = inPlace && (() => {
    const pane = prevOverlay.querySelector(".pd-hist-pane");
    return !!pane && !pane.hidden;
  })();
  const keepHistoryPushed = inPlace && !!prevOverlay._histPushed;

  const catKey = categoryFamily(project.category);
  const iconObj = categoryIcon(project.category);
  const catLabel = catDisplayLabel(project.category) || "Project";

  // Tracks
  const tracks = projectTracks(project);
  const tracksHtml = tracks.length
    ? `<div class="project-tracks pd-tracks">${tracks
        .map((t, i) => `<span class="project-track-chip${i === 0 ? " is-primary" : ""}">${esc(t)}</span>`)
        .join("")}</div>`
    : "";

  // Description (full, no clamp)
  const descHtml = project.description
    ? `<div class="pd-desc md-rendered">${renderMarkdown(project.description)}</div>`
    : `<div class="desc-empty desc-empty-modal">${emptyDescriptionInner()}</div>`;

  // The Supervisor / repo / documents rectangle is built further down: it needs
  // canEditProject, which isn't known yet at this point.

  // Meta line (bits pre-escaped — the department renders as an <abbr>)
  const metaBits = [
    esc(SITE_UNIVERSITY),
    deptAbbrHtml(project.department),
    esc(project.classYear || ""),
  ].filter(Boolean);

  // Team members: photo only. The name isn't printed — it rides on title/aria-label
  // (hover tooltip + screen readers), and clicking still opens the student's card.
  const membersHtml = sortedTeam.map((m) => {
    const student = resolveTeamMemberRecord(m);
    const initials = getInitials(m.name);
    const isLeader = m.leader;
    let avatarHtml;
    if (student && student.photo) {
      // PHOTO_W_FACE, not a width picked for this 42-48px box. The owner
      // reported these faces loading again, with a visible empty ring, on a
      // card opened straight after browsing the yearbook where the very same
      // faces had already arrived — on laptop and phone alike. They had:
      // asking for width 160 here made a DIFFERENT url from the yearbook's 384,
      // and a different url is a different download no matter how warm the
      // other one is. Reusing the face url makes this a cache hit and the
      // portrait is simply there. Same rule as the card, the quick card and the
      // profile avatar — one url per face, so a face fetched anywhere on the
      // site is fetched once. Slightly larger than this box needs, deliberately:
      // a bitmap already in memory beats a smaller one that isn't.
      avatarHtml = `<img class="pd-member-av" src="${esc(sizedPhotoUrl(student.photo, PHOTO_W_FACE))}" alt="" loading="lazy" data-fallback="next" /><span class="pd-member-av pd-member-initials" style="display:none;background:${esc(avatarColor(student))}">${initials}</span>`;
    } else {
      avatarHtml = `<span class="pd-member-av pd-member-initials" style="background:${esc(avatarColor(student || memberStudentId(m) || m.name))}">${initials}</span>`;
    }
    const label = esc(m.name) + (isLeader ? " — Team leader" : "");
    return `<button type="button" class="pd-member${isLeader ? " is-leader" : ""}${student ? "" : " pd-member-static"}" data-name="${esc(m.name)}" data-sid="${esc(memberStudentId(m))}" data-uid="${esc(m.uid || "")}" title="${label}" aria-label="${label}">
      ${avatarHtml}${isLeader ? '<span class="pd-leader-star" aria-hidden="true">★</span>' : ""}
    </button>`;
  }).join("");

  // Edit history: admins only. The pane slides over the panel instead of living
  // in the flex column — growing the pinned footer would push the card into its
  // scroll safety valve. Contents load from the audit node on first open (async).
  // ── The three project actions ────────────────────────────────────────────
  // Bare icons, sitting next to the project's name at the top of the card. As
  // labelled pills in the team row they measured 399px against the 302px that
  // row has on a 390px screen: "Delete" was cut off at the card's edge and the
  // whole panel became a horizontal scroller to reach it. Each keeps its name
  // in `title`/`aria-label`, so a screen reader, a hover and a long-press all
  // still say what it does.
  const showHistory = !!window.__isAdmin;
  const historyBtnHtml = showHistory
    ? `<button type="button" class="pd-hist-btn pd-icon-only" aria-expanded="false" title="Edit history" aria-label="Edit history">${uiIcon("clock")}</button>`
    : "";

  // Edit button: mirrors the profile GP-tab rights and the write rules — the
  // admin on every project, a member (uid in memberUids) on their own.
  const canEditProject = viewerCanEditProject(project);
  const editBtnHtml = canEditProject
    ? `<button type="button" class="pd-hist-btn pd-edit-btn pd-icon-only" title="Edit project" aria-label="Edit project">${uiIcon("pencil")}</button>`
    : "";
  // Delete: admin only — deliberately NOT offered to a team member, who may
  // edit their project but not make it disappear. Same boundary firestore.rules
  // draws (`allow delete: if isAdmin()`), and the same one the yearbook card's
  // delete button draws for a student.
  const deleteBtnHtml = window.__isAdmin
    ? `<button type="button" class="pd-hist-btn pd-del-btn pd-icon-only" title="Delete project" aria-label="Delete project">${uiIcon("trash")}</button>`
    : "";
  // Who sees what: a team member gets the pencil on their own project, the admin
  // gets all three. A visitor gets none, and the row isn't rendered at all.
  const headBtnsHtml = `${editBtnHtml}${historyBtnHtml}${deleteBtnHtml}`;
  // Needs canEditProject: the team sees the empty Book / Proposal rows as an
  // invitation to upload, a visitor sees only what is actually published.
  const detailsHtml = projectDetailsHtml(project, { canEdit: canEditProject });
  const historyPaneHtml = showHistory
    ? `<div class="pd-hist-pane" hidden>
         <div class="pd-hist-head">
           <h4 class="pd-hist-title">Edit history</h4>
           <button type="button" class="pd-hist-close" aria-label="Close edit history">&times;</button>
         </div>
         <div class="pd-hist-scroll"><p class="pd-hist-empty">Loading…</p></div>
       </div>`
    : "";

  const overlay = inPlace ? prevOverlay : document.createElement("div");
  if (!inPlace) overlay.className = "proj-detail-overlay";
  // Three fixed regions: the title block stays pinned at the top, the supervisor
  // /repo/team block stays pinned at the bottom, and only the description in the
  // middle scrolls — so a long write-up never pushes the project's identity or
  // its credits out of view. A long TEAM doesn't fight the description either:
  // it's one row of faces that scrolls sideways.
  const panelHtml = `
    <div class="pd-panel glass-panel">
      <button type="button" class="pd-close" aria-label="Close">&times;</button>

      <div class="pd-top">
        <div class="pd-header">
          <span class="pd-icon cat-${catKey}">${iconObj.html}</span>
          <div class="pd-header-text">
            <span class="pd-cat-label">${esc(catLabel)}</span>
            <span class="pd-meta">${metaBits.join(" · ")}</span>
          </div>
        </div>
        ${tracksHtml}
        ${project.name || headBtnsHtml ? `<div class="pd-name-row">
          ${headBtnsHtml ? `<span class="pd-head-btns">${headBtnsHtml}</span>` : ""}
          ${project.name ? `<h2 class="pd-name">${esc(project.name)}</h2>` : ""}
        </div>` : ""}
      </div>

      <div class="pd-body-row">
        <span class="pd-body-label">Description</span>
        ${project.description ? `<button type="button" class="pd-expand-btn" aria-label="Expand description" title="Expand">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
          Expand
        </button>` : ""}
      </div>
      <div class="pd-body${project.description ? "" : " pd-body-empty"}" tabindex="0">
        ${descHtml}
      </div>

      <div class="pd-foot">
        ${detailsHtml}
        <div class="pd-team-section">
          <div class="pd-team-head">
            <h4 class="pd-team-title">Team</h4>
          </div>
          <div class="pd-member-grid">${membersHtml}</div>
        </div>
      </div>
      ${historyPaneHtml}
    </div>`;

  // ── An in-place re-render that would change nothing does nothing ──
  // openProjectDetailModal fires a Firestore enrichment fetch and re-renders
  // this panel ~300ms after it opened, for any viewer who can edit the project
  // — which for an ADMIN is EVERY project. Measured on the owner's device, that
  // second render produced a byte-identical 16812-character string, and
  // rewriting innerHTML with it threw the whole panel away and rebuilt it:
  // photos re-decoded, markdown re-rendered, description scrolled back to the
  // top. That is the flicker the owner reported on the graduation-project cards.
  //
  // The test has to run BEFORE _detachHandlers() below, because that call is
  // destructive and cannot be undone. Compare against what was last WRITTEN,
  // never against innerHTML — the browser hands that back re-serialised, so it
  // never matches (same trap setHtmlIfChanged exists to avoid).
  if (inPlace && overlay.__lastHtml === panelHtml) {
    // Re-point at the live record even though the markup is unchanged: a fresh
    // payload builds new objects, and the handlers already on screen read this.
    _openProjectDetail = project;
    return;
  }
  // Only now, on the path that really does replace the markup: retire the old
  // render's wiring, so its listeners and its close() cannot act on the nodes
  // this render is about to swap in.
  if (inPlace && typeof overlay._detachHandlers === "function") overlay._detachHandlers();
  overlay.__lastHtml = panelHtml;
  overlay.innerHTML = panelHtml;

  if (!inPlace) document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";
  // Park the drifting background before the open animation's first frame.
  syncOverlayBackdrop();
  // Remember what's on screen so auth resolution / fresh data can rebuild it
  // (refreshOpenProjectDetail). Set AFTER the old modal's teardown cleared it.
  _openProjectDetail = project;

  if (inPlace) {
    // Already open and already animated in — just put the reader back where it
    // was, so new data landing doesn't yank the description to the top.
    const body = overlay.querySelector(".pd-body");
    if (body && keepScrollTop) body.scrollTop = keepScrollTop;
  } else {
    // Animate in — but only once the card has actually been painted. Building
    // this panel costs a real chunk of main-thread work (parse, style, layout,
    // first paint of ~100 nodes), and starting the transition on the very next
    // frame meant the animation's opening frames raced that work and dropped.
    // Two frames: the first commits the card at its starting transform, the
    // second begins the move with nothing left queued behind it.
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("is-open")));
  }

  // History entry so the hardware/browser Back button closes THIS card instead
  // of switching the section behind it (mirrors the student quick-card). The
  // URL becomes the project's shareable /project/<key> deep link while open.
  // A history replay (Back/Forward re-opening this card) must not push again —
  // the entry it belongs to is already the current one.
  if (!opts.fromHistory && !_isOverlayPath("project")) {
    _overlayReturnScroll = window.scrollY;
    const key = projectId(project);
    try {
      history.pushState(
        { overlay: "project", mode: currentMode },
        "",
        key ? `/project/${encodeURIComponent(key)}` : location.pathname
      );
    } catch (_) {}
  }

  // Close handlers. Closing via UI (×, backdrop, Esc) consumes our history
  // entry with history.back(); closing via popstate must NOT step back again.
  let closed = false;
  const close = (fromPopState = false) => {
    if (closed) return;
    closed = true;
    _openProjectDetail = null;
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("keydown", onKey);
    // A description reader open on top of this card belongs to it — the card is
    // going away, so the reader goes with it rather than being left floating over
    // a page it no longer has anything to do with.
    if (typeof overlay._closeReader === "function") overlay._closeReader(true);
    // Same for an open edit-history pane: it is part of this card, not a thing
    // that outlives it. Told the entry is already gone (fromPopState), so it
    // doesn't step back on its own — the card's own back() below is the one
    // step this close is allowed to take.
    if (typeof overlay._closeHistory === "function") overlay._closeHistory(true);
    overlay.classList.remove("is-open");
    setTimeout(() => {
      overlay.remove();
      // Only release the page scroll if no NEW project card replaced this one
      // (refreshOpenProjectDetail swaps the overlay without closing the view).
      if (!document.querySelector(".proj-detail-overlay")) document.body.style.overflow = "";
      syncOverlayBackdrop();
    }, 280);
    if (!fromPopState && _isOverlayPath("project")) history.back();
  };
  // Take the card off the screen WITHOUT touching history — for navigation that
  // pushes forward off this card (opening a member's full profile, a nav link).
  // The /project/<key> entry stays in the stack, so Back rebuilds the card.
  overlay._teardown = () => close(true);
  // Retire this render's wiring while the overlay itself stays on screen: used
  // by an in-place re-render, which replaces the markup these listeners point
  // at. `closed` also neuters this render's close(), so a stray Escape from the
  // old listeners can never remove the card the new render just refilled.
  overlay._detachHandlers = () => {
    closed = true;
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("keydown", onKey);
    // The history pane's listener goes with them — it closes over THIS render's
    // pane node, which the refill is about to detach. Left attached, the next
    // Back would run it against an orphan and step history back for a pane that
    // is no longer on screen. It only unhooks the listener; the pane's open/
    // closed state has to survive for keepHistoryOpen to read it.
    if (typeof overlay._detachHistory === "function") overlay._detachHistory();
  };
  // Back pops the /project/<key> entry → the path is no longer the overlay's,
  // so tear the card down. Back from a member card ON TOP of this one lands
  // back on /project/<key>, which keeps this card open — one step at a time.
  // Landing ON a /student entry that recorded THIS card as its base (Back from
  // the member's full profile) also keeps the card open: the member card is
  // re-opened on top of it by the global popstate handler.
  const onPop = (e) => {
    if (_isOverlayPath("project")) return;
    const st = (e && e.state) || {};
    if (_isOverlayPath("student") && st.baseProject === projectId(project)) return;
    close(true);
  };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    // A member's photo card stacked on top owns the first Escape.
    const pm = document.getElementById("photoModal");
    if (pm && pm.style.display === "flex") return;
    // …and so does the description reader (Expand), if one is open on top —
    // it has its own Escape listener that closes just the reader.
    if (document.querySelector(".pd-reader-overlay")) return;
    // …and so does the history pane, if it's covering the card.
    const pane = overlay.querySelector(".pd-hist-pane");
    if (pane && !pane.hidden) return closeHistory();
    // An open popover — the document download picker — is closed by the browser
    // on this same Escape. Without this the card goes with it, and one keypress
    // undoes two things the reader only asked to undo one of.
    if (overlay.querySelector("[popover]:popover-open")) return;
    close();
  };
  window.addEventListener("popstate", onPop);
  document.addEventListener("keydown", onKey);
  overlay.querySelector(".pd-close").addEventListener("click", () => close());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

  // Expand → the card's own description box is sized to share the panel with
  // the pinned header/footer, which is cramped for a long write-up. Open the
  // same rendered markdown in a dedicated, larger reading overlay instead.
  const pdExpandBtn = overlay.querySelector(".pd-expand-btn");
  if (pdExpandBtn) {
    pdExpandBtn.addEventListener("click", () => {
      const reader = document.createElement("div");
      reader.className = "pd-reader-overlay";
      reader.innerHTML = `
        <div class="pd-reader-panel">
          <div class="pd-reader-head">
            <div class="pd-reader-head-text">
              <span class="pd-reader-cat">${esc(catLabel)}</span>
              ${project.name ? `<h3 class="pd-reader-name">${esc(project.name)}</h3>` : ""}
            </div>
            <button type="button" class="pd-reader-close" aria-label="Close">&times;</button>
          </div>
          <div class="pd-reader-body">${descHtml}</div>
        </div>`;
      document.body.appendChild(reader);
      // Freeze the background before the first animated frame, and drop the
      // project overlay's own blur now that this one covers it.
      syncOverlayBackdrop();
      // Two frames before moving, same as the card above: let the reader's body
      // paint first so the transition doesn't race it.
      requestAnimationFrame(() => requestAnimationFrame(() => reader.classList.add("is-open")));

      // The reader needs a history entry of its own. Without one, Back (the
      // phone's gesture/button) popped the card's /project/<key> entry instead:
      // the card underneath tore itself down and the reader — a direct child of
      // <body>, not of the card — was left covering the whole screen with
      // nothing left to close it. The entry keeps the SAME /project/<key> path,
      // so the card's popstate handler still sees its own path and stays open
      // underneath while Back peels off one layer at a time.
      let readerPushed = false;
      try {
        history.pushState(
          { overlay: "reader", project: projectId(project), mode: currentMode },
          "",
          location.pathname
        );
        readerPushed = true;
      } catch (_) {}

      let readerClosed = false;
      const closeReader = (fromPopState = false) => {
        if (readerClosed) return;
        readerClosed = true;
        reader.classList.remove("is-open");
        document.removeEventListener("keydown", onReaderKey);
        window.removeEventListener("popstate", onReaderPop);
        setTimeout(() => {
          reader.remove();
          syncOverlayBackdrop();
        }, 250);
        // Closing from the UI consumes the entry we pushed; closing because the
        // entry was ALREADY popped must not step back a second time and take the
        // project card down with it.
        if (!fromPopState && readerPushed) { try { history.back(); } catch (_) {} }
      };
      // Any Back/Forward closes the reader and nothing else — the card it was
      // opened from is one more step behind it.
      const onReaderPop = () => closeReader(true);
      const onReaderKey = (e) => { if (e.key === "Escape") closeReader(); };
      document.addEventListener("keydown", onReaderKey);
      window.addEventListener("popstate", onReaderPop);
      reader.addEventListener("click", (e) => { if (e.target === reader) closeReader(); });
      reader.querySelector(".pd-reader-close").addEventListener("click", () => closeReader());
      // Lets the card take its reader with it when the card itself goes away.
      overlay._closeReader = closeReader;
    });
  }

  // Clicking a team member → open their photo modal (same as the yearbook card)
  overlay.querySelectorAll(".pd-member:not(.pd-member-static)").forEach((btn) => {
    btn.addEventListener("click", () => {
      const student = resolveTeamMemberRecord({ studentId: btn.dataset.sid, uid: btn.dataset.uid, name: btn.dataset.name });
      if (student) openPhotoModal(student);
    });
  });

  // Edit project (admin: any project; member: their own) — opens the shared
  // editor on top of this card; its save refetches, and applyDbPayload then
  // rebuilds this card with the fresh record.
  const pdEditBtn = overlay.querySelector(".pd-edit-btn");
  if (pdEditBtn) pdEditBtn.addEventListener("click", () => {
    if (typeof window.openProjectEditor === "function") window.openProjectEditor(project);
  });

  // Delete project (admin). The portal module owns the write, the confirm and
  // the republish; this card only has to take itself off the screen afterwards.
  // close() — not _teardown() — because /project/<key> now addresses a project
  // that no longer exists, and close() is the path that pops it off history.
  const pdDelBtn = overlay.querySelector(".pd-del-btn");
  if (pdDelBtn) pdDelBtn.addEventListener("click", async () => {
    if (typeof window.adminDeleteProject !== "function") return;
    pdDelBtn.disabled = true;
    const deleted = await window.adminDeleteProject(project);
    if (deleted) close();
    else pdDelBtn.disabled = false;
  });

  // "Add the project book" / "Add a proposal or a presentation" — the same
  // editor, opened with that document's section scrolled into view ("extras"
  // for the shared proposal-or-presentation slot, where the kind is chosen).
  // The upload lives in one place; this row is a shortcut to it, not a second
  // way of doing it.
  overlay.querySelectorAll("[data-add-doc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (typeof window.openProjectEditor === "function") {
        window.openProjectEditor(project, { focusDoc: btn.dataset.addDoc });
      }
    });
  });

  // Admin-only edit history: slides over the card, closed by its ×, Escape, or
  // the toggle itself. Contents come from the append-only audit node, fetched
  // once on first open.
  // All three header buttons share .pd-hist-btn for styling and the edit button
  // is rendered FIRST, so a bare ".pd-hist-btn" selector grabbed the edit button
  // — wiring the history toggle onto "Edit project" and leaving "Edit history"
  // dead. Name the other two explicitly rather than relying on render order:
  // that is what made this break the first time.
  const histBtn = overlay.querySelector(".pd-hist-btn:not(.pd-edit-btn):not(.pd-del-btn)");
  const histPane = overlay.querySelector(".pd-hist-pane");
  // This render owns no pushed entry until it opens the pane. Reset explicitly:
  // the flag lives on the ELEMENT, which an in-place refresh reuses, and an
  // admin who has just been re-rendered as a non-admin has no pane to close.
  // The keepHistoryOpen branch at the bottom puts it back when there is one.
  overlay._histPushed = false;
  let histLoaded = false;
  // The pane covers the whole card, so on a phone it IS the screen — and Back
  // (the gesture or the hardware key) is how you leave a screen. Without an
  // entry of its own, that Back popped the card's /project/<key> entry instead:
  // the pane and the card underneath both vanished and the reader was thrown
  // out to the grid, having asked to undo one thing. It pushes the SAME path,
  // exactly like the description reader, so the card's own popstate handler
  // still recognises its path and stays open underneath while Back peels off
  // one layer at a time.
  function openHistory({ push = true } = {}) {
    if (!histPane || !histPane.hidden) return;
    histPane.hidden = false;
    requestAnimationFrame(() => histPane.classList.add("is-open"));
    histBtn.setAttribute("aria-expanded", "true");
    histPane.querySelector(".pd-hist-close").focus();
    if (push) {
      try {
        history.pushState(
          { overlay: "history", project: projectId(project), mode: currentMode },
          "",
          location.pathname
        );
        overlay._histPushed = true;
      } catch (_) {}
    }
    window.addEventListener("popstate", onHistPop);
    loadHistory();
  }
  function closeHistory(fromPopState = false) {
    if (!histPane || histPane.hidden) return;
    histPane.classList.remove("is-open");
    histBtn.setAttribute("aria-expanded", "false");
    setTimeout(() => { histPane.hidden = true; }, 200);
    histBtn.focus();
    window.removeEventListener("popstate", onHistPop);
    // Closing from the UI (×, the toggle, Escape) consumes the entry we pushed.
    // Closing BECAUSE it was popped must not step back again — that would take
    // the card down with the pane.
    const pushed = overlay._histPushed;
    overlay._histPushed = false;
    if (!fromPopState && pushed) { try { history.back(); } catch (_) {} }
  }
  // Any Back/Forward while the pane is up closes the pane and nothing else.
  const onHistPop = () => closeHistory(true);
  // Lets the card take an open history pane with it when the card itself goes,
  // and lets an in-place re-render retire this render's listener.
  overlay._closeHistory = closeHistory;
  overlay._detachHistory = () => window.removeEventListener("popstate", onHistPop);
  async function loadHistory() {
    if (histLoaded) return;
    histLoaded = true;
    const scroll = histPane.querySelector(".pd-hist-scroll");
    let entries = null;
    if (typeof window.fetchProjectAudit === "function") {
      entries = await window.fetchProjectAudit(project._key);
    }
    if (entries === null) {
      // A read error (rules not published yet, or offline). Fall back to any
      // legacy in-record log so something still shows, and flag the state.
      const legacy = projectEditLog(project);
      scroll.innerHTML =
        `<p class="pd-hist-empty">Couldn't load the secure audit log${legacy.length ? " — showing the older in-record copy" : ""}.</p>` +
        (legacy.length ? projectHistoryHtml(legacy) : "");
      return;
    }
    // Audit node is the source of truth; if it's empty, show the legacy copy.
    const log = entries.length ? entries : projectEditLog(project);
    scroll.innerHTML = projectHistoryHtml(log);
  }
  if (histBtn && histPane) {
    histBtn.addEventListener("click", () => {
      if (!histPane.hidden) return closeHistory();
      openHistory();
    });
    histPane.querySelector(".pd-hist-close").addEventListener("click", () => closeHistory());
    // Data landed while the pane was covering the card: this render replaced the
    // markup, so put the pane back up. The entry from the first open is still on
    // the stack, so this re-open must not push another one.
    if (keepHistoryOpen) {
      overlay._histPushed = keepHistoryPushed;
      openHistory({ push: false });
      // No open animation — it never left the screen as far as the reader saw.
      histPane.classList.add("is-open");
    }
  }
}

// ===== GP Projects filtering (search + University/Faculty/Department/Class/Track) =====
// Mirrors the Yearbook filter UX. Each project derives its hierarchy fields from
// its own metadata; when a field is missing we fall back to the team leader's
// (then any member's) yearbook record, so older project records still filter.
let currentProjectSearch = "";
const projectFilter = {
  department: new Set(),
  classYear: new Set(),
  track: new Set(),
};

function _projTeam(p) {
  return Array.isArray(p.team) ? p.team : Object.values(p.team || {});
}

// Every value a project contributes to a dimension — derived ONLY from the
// project's own metadata, never from its members. A graduation project belongs
// to exactly one track (the track the PROJECT is about); if a Communications
// student joins an Embedded project, the project still filters as Embedded only.
// Hierarchy fields fall back to the cohort defaults so legacy records still
// filter. Used for BOTH matching and the filter-panel option list, so what the
// panel offers and what it matches are always identical.
function _projectValues(p, dim) {
  if (dim.key === "track") {
    // ALL of the project's own tracks (primary + sub). Filtering by any one of
    // them surfaces the project, so a multi-track project appears under each of
    // its tracks.
    return projectTracks(p);
  }
  const v = p[dim.field] || dim.fallback();
  return v ? [v] : [];
}

// The filter panel and matching share the same project-only value source so the
// options shown always correspond to projects that actually match.
const _projectValuesForDisplay = _projectValues;

function matchesProjectScope(p, exceptKey) {
  for (const dim of FILTER_DIMENSIONS) {
    if (dim.key === exceptKey) continue;
    const sel = projectFilter[dim.key];
    if (sel.size === 0) continue;
    const vals = _projectValues(p, dim);
    if (!vals.some((v) => sel.has(v))) return false;
  }
  return true;
}

// Search matches project name, ANY team member's name, the team name and the
// supervisor — case-insensitive, English/Arabic alike.
function matchesProjectSearch(p) {
  const q = currentProjectSearch;
  if (!q) return true;
  const hay = [
    p.name, p.title, p.category, p.teamName, p.team_name, p.supervisor,
    ..._projTeam(p).map((m) => m.name),
  ].filter(Boolean).join(" ").toLowerCase();
  return hay.includes(q);
}

function filterProjectsSearch(query) {
  currentProjectSearch = String(query || "").trim().toLowerCase();
  renderProjects();
}

function _projCountsForDimension(dim) {
  const counts = new Map();
  campusProjects().forEach((p) => {
    if (currentProjectCat !== "All" && p.category !== currentProjectCat) return;
    if (!matchesProjectScope(p, dim.key)) return;
    // Use display values (project's own tracks only) so the panel doesn't show
    // tracks that only exist in a team member's yearbook profile.
    _projectValuesForDisplay(p, dim).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  });
  return counts;
}

function buildProjectFilterPanel() {
  const groupsWrap = document.getElementById("projFilterGroups");
  if (!groupsWrap) return;

  // Drop selections that no longer exist in the data (project may have been removed).
  FILTER_DIMENSIONS.forEach((dim) => {
    const present = new Set();
    campusProjects().forEach((p) => _projectValues(p, dim).forEach((v) => present.add(v)));
    projectFilter[dim.key].forEach((v) => { if (!present.has(v)) projectFilter[dim.key].delete(v); });
  });

  const q = _filterSearchQuery("projFilterSearch");

  const html = FILTER_DIMENSIONS.map((dim) => {
    const counts = _projCountsForDimension(dim);
    const selected = projectFilter[dim.key];
    // Only show values that either have projects behind them (count > 0)
    // OR are currently selected (so user can deselect them).
    // Counts are built from _projectValuesForDisplay (project's own track only)
    // so no phantom tracks from team members' yearbook profiles appear here.
    const allValues = _sortFilterValues(
      dim.key,
      new Set([...counts.keys(), ...selected])
    ).filter((v) => (counts.get(v) || 0) > 0 || selected.has(v));

    // Hide the entire group if there are no options at all.
    if (allValues.length === 0) return "";
    // Match on the displayed label, not the stored value (see buildFilterPanel).
    const values = q
      ? allValues.filter((v) => _filterValueLabel(dim, v).toLowerCase().includes(q))
      : allValues;
    if (values.length === 0) return "";

    const opts = values.map((v) => {
      const n = counts.get(v) || 0;
      const isOn = selected.has(v);
      const esc = (x) => String(x).replace(/"/g, "&quot;");
      return `<button type="button" class="filter-opt${isOn ? " is-on" : ""}" role="checkbox" aria-checked="${isOn}"
        data-dim="${dim.key}" data-val="${esc(v)}">
        <span class="filter-opt-check" aria-hidden="true"></span>
        <span class="filter-opt-label">${esc(_filterValueLabel(dim, v))}</span>
        <span class="filter-opt-count">${n}</span>
      </button>`;
    }).join("");
    return `<div class="filter-group" data-dim="${dim.key}">
      <div class="filter-group-title">${dim.label}</div>
      <div class="filter-opts">${opts}</div>
    </div>`;
  }).join("");

  setHtmlIfChanged(groupsWrap, html || (q
    ? `<p class="filter-empty">Nothing matches “${escHtml(q)}”.</p>`
    : `<p class="filter-empty">No filters available yet.</p>`));
  _updateProjFilterButtonCount();
  _renderProjActiveChips();
}

function _projActiveFilterCount() {
  return FILTER_DIMENSIONS.reduce((n, dim) => n + projectFilter[dim.key].size, 0);
}
function _updateProjFilterButtonCount() {
  const badge = document.getElementById("projFilterCount");
  const btn = document.getElementById("projFilterToggleBtn");
  if (!badge) return;
  const n = _projActiveFilterCount();
  badge.textContent = n;
  badge.style.display = n ? "" : "none";
  if (btn) btn.classList.toggle("has-active", n > 0);
}
function _renderProjActiveChips() {
  const wrap = document.getElementById("projActiveFilters");
  if (!wrap) return;
  const chips = [];
  FILTER_DIMENSIONS.forEach((dim) => {
    projectFilter[dim.key].forEach((v) => {
      const esc = (x) => String(x).replace(/"/g, "&quot;");
      chips.push(`<button type="button" class="active-filter-chip" data-dim="${dim.key}" data-val="${esc(v)}">
        ${esc(_filterValueLabel(dim, v))} <span class="active-filter-x" aria-hidden="true">×</span>
      </button>`);
    });
  });
  setHtmlIfChanged(wrap, chips.join(""));
  wrap.style.display = chips.length ? "" : "none";
}
function toggleProjectFilterValue(dimKey, val) {
  const set = projectFilter[dimKey];
  if (set.has(val)) set.delete(val); else set.add(val);
  buildProjectFilterPanel();
  renderProjects();
}
function clearAllProjectFilters() {
  FILTER_DIMENSIONS.forEach((dim) => projectFilter[dim.key].clear());
  const search = document.getElementById("projFilterSearch");
  if (search) search.value = "";
  buildProjectFilterPanel();
  renderProjects();
}

// Wire the project Filter button, popover/bottom-sheet and option/chip clicks.
function initProjectFilters() {
  const btn = document.getElementById("projFilterToggleBtn");
  const panel = document.getElementById("projFilterPanel");
  const groups = document.getElementById("projFilterGroups");
  const clearBtn = document.getElementById("projFilterClearBtn");
  const chipsWrap = document.getElementById("projActiveFilters");
  const backdrop = document.getElementById("filterSheetBackdrop");
  const sheetClose = document.getElementById("projFilterSheetClose");
  const sheetReset = document.getElementById("projFilterSheetReset");
  const sheetApply = document.getElementById("projFilterSheetApply");
  const search = document.getElementById("projFilterSearch");
  if (search) search.addEventListener("input", () => buildProjectFilterPanel());
  if (!panel) return;

  const isSheet = () => window.matchMedia("(max-width: 700px)").matches;
  const homeParent = panel.parentNode;
  // Same deal as the yearbook's panel: as a bottom sheet it owns the screen, so
  // it owns a history entry and Back closes it instead of leaving the section.
  let pushed = false;
  const onPop = () => { pushed = false; closePanel(true); };
  const openPanel = () => {
    if (isSheet()) {
      document.body.appendChild(panel);           // escape .container's stacking context
      if (backdrop) backdrop.hidden = false;
      document.body.classList.add("filter-sheet-open");
      if (!pushed) {
        try {
          history.pushState({ ...(history.state || {}), overlay: "filter", mode: currentMode },
                            "", location.pathname + location.search);
          pushed = true;
        } catch (_) {}
        window.addEventListener("popstate", onPop);
      }
    }
    panel.style.display = "";
    if (btn) btn.setAttribute("aria-expanded", "true");
  };
  const closePanel = (fromPopState = false) => {
    panel.style.display = "none";
    if (btn) btn.setAttribute("aria-expanded", "false");
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove("filter-sheet-open");
    if (homeParent && panel.parentNode !== homeParent) homeParent.appendChild(panel);
    window.removeEventListener("popstate", onPop);
    const wasPushed = pushed;
    pushed = false;
    if (!fromPopState && wasPushed) { try { history.back(); } catch (_) {} }
  };

  if (btn) btn.addEventListener("click", (e) => {
    e.stopPropagation();
    (panel.style.display === "none") ? openPanel() : closePanel();
  });
  if (sheetClose) sheetClose.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); });
  if (sheetReset) sheetReset.addEventListener("click", (e) => { e.stopPropagation(); clearAllProjectFilters(); });
  if (sheetApply) sheetApply.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); });
  // The shared backdrop is dismissed by the yearbook handler too; add ours so it
  // works regardless of which panel opened it.
  if (backdrop) backdrop.addEventListener("click", () => closePanel());

  if (groups) groups.addEventListener("click", (e) => {
    const opt = e.target.closest(".filter-opt");
    if (!opt) return;
    e.stopPropagation();
    toggleProjectFilterValue(opt.dataset.dim, opt.dataset.val);
  });
  if (clearBtn) clearBtn.addEventListener("click", (e) => { e.stopPropagation(); clearAllProjectFilters(); });
  if (chipsWrap) chipsWrap.addEventListener("click", (e) => {
    const chip = e.target.closest(".active-filter-chip");
    if (!chip) return;
    toggleProjectFilterValue(chip.dataset.dim, chip.dataset.val);
  });
  document.addEventListener("click", (e) => {
    if (panel.style.display === "none") return;
    if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
    closePanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closePanel(); return; }
    // Backspace closes the panel on a laptop — see initYearbookFilters().
    if (e.key === "Backspace" && panel.style.display !== "none" &&
        !_isTypingTarget(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      closePanel();
    }
  });
}

// ── Project deep-linking ──
// openProjectFromId scrolls the Projects grid to that project's card and gives
// it a brief highlight, so a refresh / shared link lands on the right project.
//
// A project's URL id is its own name once it has one (/project/v2x-collision-
// avoidance). Until then it falls back to the Firebase key, which is the
// placeholder the project was created with (/project/Network_AhmedTaha).
// The key itself NEVER changes: it still addresses /projects/<key>, the audit
// log and memberUids, so renaming a project only moves its URL — nothing in the
// database is rewritten and no permission is lost.

// Short, stable tail off the immutable key. Only used to break a tie when two
// projects carry the same name.
function projectKeyTail(key) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h.toString(36).slice(0, 6);
}

function projectSlug(project) {
  return project ? slugify(project.name || project.title || "") : "";
}

// May the signed-in viewer edit this project? The one answer every surface
// asks — the grid card, the detail modal, the profile's Graduation Project
// tab — so they can never drift apart and offer Edit in one place and not
// another.
//
// Cosmetic only. The real boundary is firestore.rules
// (`request.auth.uid in resource.data.memberUids`) and the API's
// requireProjectMember; this decides whether to DRAW the button.
//
// memberUids arrives on the R2 shard, which is a PUBLISHED PROJECTION rebuilt
// on a schedule (once a day on Hobby). So a student who claimed their card
// since the last publish is a member in Firestore — the rules and the API
// both say yes — while the JSON this page is rendering from still predates
// them, and they see their own project with no Edit button until the cron
// happens to run. That is the "I registered and still can't edit" report, and
// it hits every new student, not one of them.
//
// Hence the second clause: __myProjectId is the project their OWN claimed
// student record points at, read from Firestore this page load (portal.js),
// and confirmed by /api/projects/sync-membership — never from the shard. A
// student's rights on their own project therefore never wait on a publish.
function viewerCanEditProject(project) {
  if (window.__isAdmin) return true;
  if (!window.__myUid || !project) return false;
  if (project.memberUids && project.memberUids[window.__myUid]) return true;
  const key = project._key || project.id || "";
  return !!(key && window.__myProjectId && key === window.__myProjectId);
}

function projectId(project) {
  if (!project) return "";
  const slug = projectSlug(project);
  if (!slug) return project._key || ""; // unnamed (or Arabic-only name) → placeholder key
  const sameSlug = (GRADUATION_PROJECTS || []).filter((p) => projectSlug(p) === slug);
  if (sameSlug.length > 1 && project._key) return `${slug}-${projectKeyTail(project._key)}`;
  return slug;
}

// Resolve a URL id back to a project. Matches (in order) the raw Firebase key,
// the current name slug, then the bare slug of a disambiguated id — so links
// shared before a project was named, or before it was renamed, keep resolving.
function findProjectById(id) {
  if (!id) return null;
  const projects = GRADUATION_PROJECTS || [];
  return (
    projects.find((p) => (p._key || "") === id) ||
    projects.find((p) => projectId(p) === id) ||
    projects.find((p) => projectSlug(p) && projectSlug(p) === id) ||
    null
  );
}

// Open a project's DETAIL CARD from just its key. Used by history replays —
// Back/Forward landing on a /project/<key> entry, or on a member-card entry
// that recorded this project as its base — so the exact card the user saw is
// put back on screen. fromHistory keeps it from pushing a duplicate entry.
function openProjectDetailById(id, opts = {}) {
  if (!id) return false;
  const proj = findProjectById(id);
  if (!proj) return false;
  const team = Array.isArray(proj.team) ? proj.team : Object.values(proj.team || {});
  const sortedTeam = [...team].sort((a, b) => {
    if (a.leader && !b.leader) return -1;
    if (!a.leader && b.leader) return 1;
    return a.name.localeCompare(b.name);
  });
  openProjectDetailModal(proj, sortedTeam, opts);
  return true;
}

// Rebuild the OPEN project card (if any) with the current record and auth
// state. Its Edit/history buttons render by auth, which may resolve after a
// /project/<key> deep link already opened the card — portal.js calls this from
// onAuthStateChanged — and applyDbPayload calls it when fresh data lands.
function refreshOpenProjectDetail() {
  if (!_openProjectDetail) return;
  openProjectDetailById(projectId(_openProjectDetail), { fromHistory: true });
}
window.refreshOpenProjectAuth = refreshOpenProjectDetail;

function openProjectFromId(id) {
  if (!id) return false;
  const proj = findProjectById(id);
  if (!proj) return false;
  if (currentMode !== "projects") return false; // grid not rendered yet
  // The category tab must include this project for its card to exist.
  if (currentProjectCat !== "All" && proj.category !== currentProjectCat) {
    switchProjectCat("All");
  }
  const grid = document.getElementById("projectsGrid");
  if (!grid) return false;
  // Cards are tagged with the Firebase key, not the URL id — a renamed project
  // still has to find its own card.
  const card = grid.querySelector(`[data-proj-key="${CSS.escape(proj._key || "")}"]`);
  if (!card) return false;
  // "instant", not "auto": `auto` defers to the CSS scroll-behavior, and `html`
  // sets that to smooth for in-page anchors — so this animated the grid
  // sideways under a detail card that was already opening over it. Same reason
  // switchMode's scroll is pinned instant.
  card.scrollIntoView({ behavior: "instant", block: "center" });
  card.classList.add("project-card-highlight");
  setTimeout(() => card.classList.remove("project-card-highlight"), 2400);
  return true;
}

// A /project/<id> deep link (cold load, refresh, or a link someone shared) must
// end up with the project's detail card OPEN — highlighting its grid card only
// left the visitor staring at the grid, wondering which of these was the link.
function openProjectDeepLink(id) {
  if (!findProjectById(id)) return false;
  openProjectFromId(id);              // scroll + highlight the card underneath
  return openProjectDetailById(id);   // and open it (pushes the canonical URL)
}



let currentMode = "home";

// ===== Shared DOM Removal Watcher =====
// One MutationObserver per grid (not one per card) to avoid hundreds of observers.
// gridId: "studentsGrid" or "projectsGrid" — looked up lazily so it works before
//         the card is added to the DOM.
// Usage: const unwatch = _watchCardRemoval(el, "studentsGrid", onRemoved)
const _cardWatchers = new Map(); // gridId → { obs, callbacks: Map<el, fn> }
function _watchCardRemoval(el, gridId, onRemoved) {
  if (!_cardWatchers.has(gridId)) {
    const callbacks = new Map();
    const obs = new MutationObserver(() => {
      const gridEl = document.getElementById(gridId);
      callbacks.forEach((cb, watchedEl) => {
        if (!gridEl || !gridEl.contains(watchedEl)) {
          cb();
          callbacks.delete(watchedEl);
        }
      });
      // Self-cleanup when no more watchers
      if (callbacks.size === 0) {
        obs.disconnect();
        _cardWatchers.delete(gridId);
      }
    });
    // Observe the grid when available, otherwise observe body as fallback
    const target = document.getElementById(gridId) || document.body;
    obs.observe(target, { childList: true, subtree: true });
    _cardWatchers.set(gridId, { obs, callbacks });
  }

  const { callbacks } = _cardWatchers.get(gridId);
  callbacks.set(el, onRemoved);

  // Return an unwatch function so the caller can clean up on success
  return function unwatch() {
    callbacks.delete(el);
    const entry = _cardWatchers.get(gridId);
    if (entry && entry.callbacks.size === 0) {
      entry.obs.disconnect();
      _cardWatchers.delete(gridId);
    }
  };
}

// ===== Swipe Gesture (Mode Switching) =====
const MODES = ["home", "yearbook", "projects"];

function initSwipeGesture() {
  let touchStartX = 0;
  let touchStartY = 0;
  let isSwiping = false;
  let swipeBlockedByScroll = false; // true when touch started inside a scrollable element

  document.addEventListener(
    "touchstart",
    (e) => {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      isSwiping = true;

      // Block mode-switch if the gesture starts inside a horizontally scrollable
      // element (e.g. project-tabs track bar) so the user can scroll it freely,
      // or inside a modal overlay — a swipe there must never flip the section
      // hiding behind the open card.
      const scrollableParent = e.target.closest(
        ".project-tabs, [data-no-swipe], .proj-detail-overlay, .photo-modal"
      );
      swipeBlockedByScroll = !!scrollableParent;
    },
    { passive: true },
  );

  document.addEventListener(
    "touchend",
    (e) => {
      if (!isSwiping) return;
      isSwiping = false;

      // Don't switch modes if swipe started on a scrollable sub-element
      if (swipeBlockedByScroll) return;

      const deltaX = e.changedTouches[0].clientX - touchStartX;
      const deltaY = e.changedTouches[0].clientY - touchStartY;

      // Only handle if horizontal movement is dominant and > 60px threshold
      if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY)) return;

      const currentIdx = MODES.indexOf(currentMode);
      // Tell the transition which way the finger went, so the new section comes
      // in from the side the old one left towards. The gesture is the authority,
      // not the tab order: swiping left off the LAST tab wraps round to Home,
      // and that still has to look like moving forwards.
      if (deltaX < 0) {
        // Swipe LEFT → next mode
        const nextIdx = (currentIdx + 1) % MODES.length;
        _navDirection = "next";
        switchMode(MODES[nextIdx]);
      } else {
        // Swipe RIGHT → previous mode
        const prevIdx = (currentIdx - 1 + MODES.length) % MODES.length;
        _navDirection = "prev";
        switchMode(MODES[prevIdx]);
      }
    },
    { passive: true },
  );
}


// ===== Keyboard Navigation (desktop — mirrors the mobile swipe) =====
// ← / → cycle through modes, and 1 / 2 / 3 jump straight to a mode.
function initKeyboardNav() {
  document.addEventListener("keydown", (e) => {
    // Never hijack typing or shortcut combos
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || e.target.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // Don't switch modes while the photo modal is open (Esc closes it)
    const modal = document.getElementById("photoModal");
    if (modal && modal.style.display === "flex") return;

    // Same for the project detail card — arrows must not flip the section
    // hiding behind the open overlay (Esc closes it via its own handler).
    if (document.querySelector(".proj-detail-overlay")) return;

    // On a portal page (Submit / Approvals) the nav keys are disabled so they
    // don't yank the user out mid-form; Esc takes them back home instead.
    if (PORTAL_MODES.includes(currentMode)) {
      if (e.key === "Escape") switchMode("home");
      return;
    }

    const idx = MODES.indexOf(currentMode);
    switch (e.key) {
      case "ArrowRight":
        _navDirection = "next"; // wraps like the swipe, and reads like it too
        switchMode(MODES[(idx + 1) % MODES.length]);
        break;
      case "ArrowLeft":
        _navDirection = "prev";
        switchMode(MODES[(idx - 1 + MODES.length) % MODES.length]);
        break;
      case "1":
        switchMode("yearbook");
        break;
      case "2":
        switchMode("projects");
        break;
      default:
        return;
    }
  });
}

// ===== Initialize =====
document.addEventListener("DOMContentLoaded", async () => {
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  initSwipeGesture(); // Init immediately — no need to wait for Firebase
  initKeyboardNav();
  initNavMenu();
  initYearbookFilters();
  initProjectFilters();
  initContactForm();
  initFullProfile();

  // Footer copyright year — stamped, not hard-coded, so the fine print doesn't
  // quietly go stale next January.
  const footerYear = document.getElementById("footerYear");
  if (footerYear) footerYear.textContent = String(new Date().getFullYear());

  // Render local fallback data right away so the UI is usable from the start
  await loadDrivePhotos();
  buildYearbookFilters();
  applyFilters();
  renderStats();

  // If we have a cached Firebase payload from a previous online visit, replay
  // it immediately. This makes the full yearbook/projects appear instantly on
  // offline loads instead of waiting for ~30s of network retries to time out.
  const _cachedDb = readOfflineCache();
  if (_cachedDb) applyDbPayload(_cachedDb);

  // The cached payload above fills the model but is not allowed to paint yet —
  // the network is a moment away from confirming or replacing it, and painting
  // twice is the reload flicker. This is the escape hatch: if the network is
  // slow or gone, show what we have rather than skeletons forever.
  setTimeout(() => {
    _revealDeadlineHit = true;
    maybeRevealGrids();
  }, REVEAL_DEADLINE_MS);

  // Browser Back/Forward (and backspace) navigate between views in-page.
  window.addEventListener("popstate", (e) => {
    const st = e.state || {};
    // Resolve the target mode from the URL first (survives state loss on refresh),
    // falling back to the history state, then home.
    const urlMode = pathToMode();
    const mode = urlMode || st.mode || "home";

    // ── Landing ON a member quick-card entry (/student) ──
    // Back from the full profile the card led to, or Forward after closing it.
    // The entry's state records the real base (the path alone can't — /student
    // sits on any section, on a project card, or on a full profile): rebuild
    // whatever is missing underneath, then re-open the card itself on top.
    if (st.overlay === "student") {
      const member = st.student && typeof findStudentByKey === "function"
        ? findStudentByKey(st.student) : null;
      const baseOwner = st.baseProfile ? findStudentById(st.baseProfile) : null;
      if (baseOwner) {
        // The card was opened from ON a full profile → put that profile back
        // underneath, unless it never left the screen.
        if (!(currentMode === "profile" && _openProfileStudent && !_fpEditing &&
              profileId(_openProfileStudent) === st.baseProfile)) {
          _fpEditing = false;
          openFullProfile(baseOwner, { fromHistory: true });
        }
      } else {
        const base = st.mode || "yearbook";
        if (currentMode !== base) {
          if (typeof closeFullProfile === "function") closeFullProfile();
          const restoreScroll = _overlayReturnScroll;
          switchMode(base, true);
          if (restoreScroll != null) _restoreScrollRobust(restoreScroll);
        }
        // The card sat on a project detail card → restore it underneath (it
        // stays open on its own when we only stepped one entry off it).
        if (st.baseProject && !document.querySelector(".proj-detail-overlay")) {
          openProjectDetailById(st.baseProject, { fromHistory: true });
        }
      }
      // URL is already /student, so this re-open pushes nothing.
      if (member) openPhotoModal(member);
      return;
    }

    // Landing on a /profile/<id>[/edit] entry (e.g. Back from another section, or
    // Forward into the inline editor). Rebuild the same full-page profile.
    if (mode === "profile") {
      // Leaving any open edit form that lived in submit mode.
      if (typeof window.__hideEditForm === "function") window.__hideEditForm();
      const urlId = profileIdFromPath();
      const wantEdit = /\/edit\/?$/.test(location.pathname);
      // The SAME profile is already on screen, read-only on both sides (e.g. we
      // just closed a member quick-card that was opened from it): the page under
      // the card never changed. Rebuilding it would reset the active tab and the
      // scroll position — leave it alone. The card's own popstate listener
      // removes the card itself.
      // Compared by RESOLUTION, not by string: the entry may carry an older
      // name for the same person (a slug, or a handle since changed), and
      // string-comparing it against the canonical id would rebuild a page that
      // is already correct — losing the open tab and the scroll position.
      const urlStudent = urlId ? findStudentById(urlId) : null;
      if (currentMode === "profile" && _openProfileStudent && !_fpEditing && !wantEdit &&
          urlStudent && studentKey(urlStudent) === studentKey(_openProfileStudent)) {
        return;
      }
      _fpEditing = wantEdit;
      let s = urlStudent;
      if (!s) {
        // The entry's OWN state first — that key was written for this entry.
        // The sessionStorage copy is the last profile this tab opened, so it
        // may only stand in when it was saved under this very id; otherwise a
        // history entry whose id no longer resolves would quietly replay
        // somebody else's profile.
        let key = st.student || null;
        if (!key) {
          try {
            const saved = JSON.parse(sessionStorage.getItem("eece-open-profile") || "null") || {};
            if (saved.id && saved.id === urlId) key = saved.student;
          } catch (_) {}
        }
        s = key && typeof findStudentByKey === "function" ? findStudentByKey(key) : null;
      }
      if (s && typeof openFullProfile === "function") {
        openFullProfile(s, { fromHistory: true });
      } else if (urlId) {
        // Data not loaded yet (cold Back) → stash so applyDbPayload reopens it,
        // and hold the profile page on its skeleton meanwhile, exactly as a
        // cold deep link does.
        _pendingProfileId = urlId;
        _pendingEditAfterOpen = _fpEditing;
        showProfileLoading(urlId, { fromHistory: true });
      }
      return;
    }

    const profileWasOpen = currentMode === "profile";
    // Any other mode: tear down the profile page if it was open, then replay.
    if (typeof closeFullProfile === "function") closeFullProfile();

    // The campus lives in the path, so a replay has to restore the scope BEFORE
    // the grid re-renders — otherwise Back out of /yearbook/girls shows the
    // girls' URL with the boys' grid under it.
    const _urlCampus = readCampusFromPath();
    const _campusChanged = !!(_urlCampus && _urlCampus !== currentCampus);
    if (_campusChanged) setCampus(_urlCampus, { fromHistory: true });

    // ── Same section already on screen, nothing was covering it but an overlay ──
    // We only stepped off an overlay entry (member quick-card / project card)
    // that sat directly on the CURRENT section. Its DOM never changed — replaying
    // it here is what made closing a card feel like a full page refresh (grid
    // rebuilt, images flashing, scroll jumping). Leave it untouched; the
    // overlay's own popstate listener tears the card down.
    if (!profileWasOpen && mode === currentMode && !_campusChanged) {
      _overlayReturnScroll = null;
      // Forward onto a /project/<key> entry → make sure that card is up.
      if (_isOverlayPath("project") && !document.querySelector(".proj-detail-overlay")) {
        const seg = location.pathname.replace(/^\/+|\/+$/g, "").match(/^project\/([^/]+)$/);
        if (seg) openProjectDetailById(decodeURIComponent(seg[1]), { fromHistory: true });
      }
      return;
    }

    // Closing an overlay (quick card / full profile) → we have a saved scroll
    // position to restore so the user lands back on the same card. switchMode
    // re-renders the grid and forces scroll to the top, so re-apply our saved
    // position over the next few frames (the grid's lazy images can shift the
    // page height after the first paint, which would otherwise lose the spot).
    const restoreScroll = _overlayReturnScroll;
    switchMode(mode, true); // replay without pushing a new entry
    if (restoreScroll != null) {
      _restoreScrollRobust(restoreScroll);
      _overlayReturnScroll = null;
    }
    // Landing on a /project/<key> entry from elsewhere → reopen that card too.
    if (_isOverlayPath("project") && !document.querySelector(".proj-detail-overlay")) {
      const seg = location.pathname.replace(/^\/+|\/+$/g, "").match(/^project\/([^/]+)$/);
      if (seg) openProjectDetailById(decodeURIComponent(seg[1]), { fromHistory: true });
    }
  });

  // Land on the right view for the current URL (seed the first history entry).
  //
  // The URL is the source of truth:
  //   /profile/<id>[/edit] → reconstruct that exact profile from the id, even
  //                          on a cold refresh or a shared deep link.
  //   /project/<id>        → open the projects section + that project's card.
  //   /student             → transient quick-card overlay; needs a live student
  //                          object we don't have cold, so it falls back to the
  //                          yearbook section underneath.
  const rawPath = (location.pathname || "/").replace(/^\/+|\/+$/g, "");
  // Campus scope: the URL decides (a shared link lands where it points),
  // otherwise Boys. Deliberately NOT remembered across visits — a campus picked
  // once used to stick forever, so the site kept opening on the other faculty
  // with no sign why. Resolved before the first render so the grid never paints
  // the wrong campus and then swaps.
  currentCampus = readCampusFromPath() || DEFAULT_CAMPUS;
  const urlProfileId = profileIdFromPath();          // set on /profile/<id>[/edit]
  const isProfilePath = !!urlProfileId;
  const isEditPath = isProfilePath && /\/edit$/.test(rawPath);
  const projMatch = rawPath.match(/^project\/([^/]+)$/);
  const urlProjectId = projMatch ? decodeURIComponent(projMatch[1]) : null;

  // The section the overlay sits on. Remembered across the refresh so closing
  // the overlay returns there; defaults to yearbook for profiles, projects for
  // a project deep link.
  let savedProfile = null;
  if (isProfilePath) {
    try { savedProfile = JSON.parse(sessionStorage.getItem("eece-open-profile") || "null"); } catch (_) {}
  }
  // Whether the remembered profile is the one this URL is asking for. The
  // stashed record is a fallback for "the id in the bar didn't resolve" — but
  // it is the LAST profile this tab opened, so on a broken or mistyped link it
  // used to open that person instead, under their name, with no sign anything
  // had gone wrong. It may only stand in for the id it was saved under.
  const savedProfileIsThisOne = !!(savedProfile && savedProfile.id && savedProfile.id === urlProfileId);

  // A profile sits ON TOP of a real section. The base must be a section the user
  // can land on via Back — never "profile" itself (that would make the profile
  // its own base, leaving nothing underneath, so Back exits the site) and never
  // a transient overlay ("student") or portal page. Anything else falls back to
  // the yearbook so there is always a section beneath the profile entry.
  const BASE_SECTIONS = ["home", "yearbook", "projects"];
  let startMode;
  if (isProfilePath) {
    startMode = (savedProfile && BASE_SECTIONS.includes(savedProfile.from)) ? savedProfile.from : "yearbook";
  } else if (urlProjectId) {
    startMode = "projects";
  } else if (rawPath === "student") {
    // The quick card can't be resurrected cold (no live student object), but
    // history.state survives a reload — land on the section the card actually
    // sat on (not always the yearbook: it may have been over the Projects flow).
    const persisted = (history.state && history.state.mode) || null;
    startMode = BASE_SECTIONS.includes(persisted) ? persisted : "yearbook";
  } else {
    startMode = pathToMode();
  }
  // Seed the base section as the FIRST history entry (so Back from the overlay
  // lands on the section, and Back from the section leaves the site cleanly).
  history.replaceState({ mode: startMode }, "", modeToPath(startMode));
  switchMode(startMode, true);

  // Reopen the profile addressed by the URL. Resolve the id against the current
  // data; if the student isn't loaded yet (cold network), stash the id so
  // fetchFirebaseData reopens it the moment fresh data arrives.
  if (isProfilePath) {
    _pendingEditAfterOpen = isEditPath;
    // Cold-load on /profile/<id>[/edit]: push the profile entry on top of the
    // seeded section, and open in edit mode if the URL ends in /edit AND the
    // viewer owns it (owner check happens after auth resolves; until then we
    // render read-only and refreshOpenProfileAuth re-renders with edit if owned).
    const reopen = () => {
      const s = findStudentById(urlProfileId) ||
                (savedProfileIsThisOne && savedProfile.student ? findStudentByKey(savedProfile.student) : null);
      if (s && typeof openFullProfile === "function") {
        _fpEditing = isEditPath; // editor shows once auth confirms ownership
        openFullProfile(s);
        _pendingProfileKey = null;
        _pendingProfileId = null;
        return true;
      }
      return false;
    };
    if (!reopen()) {
      _pendingProfileId = urlProfileId;
      // Same rule once the data arrives: stand in only for the id it was saved
      // under, never for whatever this tab happened to look at last.
      _pendingProfileKey = savedProfileIsThisOne ? savedProfile.student : null;
      // Hold the screen on the profile itself rather than on the base section
      // seeded above. The section is still built and still loads underneath —
      // it is the page Back returns to — it just isn't what this URL asked for,
      // so it isn't what gets shown while the answer is on its way.
      showProfileLoading(urlProfileId);
    }
  } else if (urlProjectId) {
    _pendingProjectId = urlProjectId;
    // Cards render synchronously inside switchMode("projects") above, but the
    // data may still be loading — try now, and applyDbPayload retries on arrival.
    requestAnimationFrame(() => {
      if (_pendingProjectId && openProjectDeepLink(_pendingProjectId)) _pendingProjectId = null;
    });
  }

  // The URL has been resolved to a view and the first history entry is seeded.
  // Anything that wants to OPEN a different view on load (portal.js's first-run
  // onboarding) has to wait for this — the routing above runs behind an
  // `await loadDrivePhotos()`, so an early switchMode would be overwritten by
  // switchMode(startMode) a moment later.
  window.__routed = true;
  window.dispatchEvent(new Event("eece:routed"));

  // Fetch fresh data from Firebase in the background — no blocking await.
  // On success it calls loadDrivePhotos + renderStats + re-renders active view.
  // On failure it retries automatically with exponential backoff.
  // NOTE: prefetchStudentPhotos() is NOT called here — it runs on-demand
  //       when the user opens the Yearbook tab, to avoid competing with the
  //       page's critical resources (logo, CSS, Firebase) on initial load.
  fetchFirebaseData();
});

// ===== Mobile nav drawer (hamburger) =====
function openNavMenu() {
  document.body.classList.add("nav-open");
  const t = document.getElementById("navToggle");
  if (t) t.setAttribute("aria-expanded", "true");
}
function closeNavMenu() {
  document.body.classList.remove("nav-open");
  const t = document.getElementById("navToggle");
  if (t) t.setAttribute("aria-expanded", "false");
}
function toggleNavMenu() {
  document.body.classList.contains("nav-open") ? closeNavMenu() : openNavMenu();
}
function initNavMenu() {
  const toggle = document.getElementById("navToggle");
  if (toggle) {
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleNavMenu();
    });
  }
  // Click outside the navbar or press Esc closes the drawer.
  document.addEventListener("click", (e) => {
    if (!document.body.classList.contains("nav-open")) return;
    if (!e.target.closest(".navbar")) closeNavMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeNavMenu();
  });
}

// ===== Mode Switching (Top-Level) =====
// Submit/Admin are "portal" pages — they take over the whole screen (no header
// nav links) for a focused, page-like feel. They're reached from the navbar
// "Join Us" button / account dropdown, not from the section links.
const PORTAL_MODES = ["submit", "admin"];

// ── Clean-URL routing ──
// Every view maps to a real path (e.g. "/yearbook"), so links are shareable
// and refreshing lands on the same view. The server rewrites unknown paths
// back to index.html (see vercel.json), and we resolve the path → mode here.
// Home is the root "/", never "/home", so the canonical URL stays clean.
const VALID_MODES = ["home", "yearbook", "projects", "submit", "admin", "profile"];

// `profile` is a full-page view (like yearbook/projects), not an overlay. Its URL
// carries the student id and an optional /edit suffix, both derived from the
// currently-open profile + edit state so Back/Forward and refresh stay correct.
function modeToPath(mode) {
  if (mode === "home") return "/";
  // Faculty-scope-spec.md §2: the campus is a route segment, so a filtered view
  // is a link someone can send ("/yearbook/girls"), and switching campus is a
  // navigation the Back button understands.
  if (mode === "yearbook" || mode === "projects") return `/${mode}/${campusSlug(currentCampus)}`;
  if (mode === "profile") {
    // A 404'd profile is still AT its address — keep it, or the next
    // switchMode would quietly relabel a dead link as the yearbook.
    if (_fpNotFoundId) return `/profile/${_fpNotFoundId}`;
    const id = (typeof _openProfileStudent !== "undefined" && _openProfileStudent)
      ? profileId(_openProfileStudent) : "";
    if (!id) return "/yearbook";
    return _fpEditing ? `/profile/${id}/edit` : `/profile/${id}`;
  }
  return `/${mode}`;
}

// Back button for the portal pages (submit / edit / admin). Steps ONE entry back
// through the browser history so navigation is symmetric — pressing Back retraces
// exactly the path the user took to get here (e.g. edit → my profile → their card
// → yearbook), one step at a time, instead of jumping to a fixed section. Falls
// back to home only when there's no in-app history to step back into (e.g. the
// user deep-linked straight onto /submit in a fresh tab).
function goBackFromPortal() {
  // The very first history entry we seed has `_seed: true` in initial routing; if
  // we're already at the bottom of the stack, history.back() would leave the site,
  // so route home instead. Otherwise step back and let popstate replay the view.
  if (window.history.length > 1) {
    history.back();
  } else {
    switchMode("home");
  }
}
window.goBackFromPortal = goBackFromPortal;

/* ===== Broken-image fallbacks =====
 *
 * Three images carried `onerror="this.style.display='none'…"` attributes,
 * which is the same inline-handler pattern the CSP below was written to
 * forbid — so the browser blocked every one of them and the fallback never
 * ran: a photo whose R2 object had gone missing sat there as a broken-image
 * glyph instead of collapsing to the initials underneath. Declared with
 * `data-fallback` and handled here instead.
 *
 * Capture phase, and on `document` rather than `window`: `error` does not
 * bubble, so a listener on an ancestor only ever sees it on the way down.
 * Delegated for the same reason as the clicks below — these images are drawn
 * into panels that re-render.
 */
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.fallback) return;
  img.style.display = "none";
  // "next" reveals the sibling standing by (the initials avatar); "hide" just
  // takes the image out of the flow.
  if (img.dataset.fallback === "next" && img.nextElementSibling) {
    img.nextElementSibling.style.display = "flex";
  }
}, true);

/* ===== Declarative click actions =====
 *
 * index.html used to wire fourteen buttons with inline `onclick="…"`
 * attributes. That is what kept a Content-Security-Policy off this site: any
 * policy permitting them needs `script-src 'unsafe-inline'`, which allows
 * precisely the injected script a CSP exists to block, so the header would
 * have been decoration. The markup now carries `data-action` (plus
 * `data-mode` where the action needs one) and the behaviour lives here.
 *
 * Delegated from `document` rather than bound per element, because several of
 * these buttons live in sections that are re-rendered after the initial load —
 * a per-element listener would silently stop working on the second render.
 */
const CLICK_ACTIONS = {
  mode: (el) => switchMode(el.dataset.mode || "home"),
  "portal-back": () => goBackFromPortal(),
  contact: () => openContactModal(),
  share: () => shareSite(),
  // Sign-in itself lives in portal.js (the account menu's item calls the same
  // helper); the home-page prompt is a second entry point, not a second path.
  signin: () => window.startSignIn?.(),
  // Home's track breakdowns: reveal the tail, or fold it back.
  "tracks-more": (el) => {
    const grid = document.getElementById(el.dataset.grid || "");
    if (!grid) return;
    if (el.dataset.expanded) delete el.dataset.expanded;
    else el.dataset.expanded = "1";
    applyHomeTrackCap(grid, el);
  },
  // A home project card opens the project's real detail card, on the Projects
  // section — the same one its grid card opens, history entry included.
  "home-project": (el) => {
    const id = el.dataset.project;
    if (!id) return;
    switchMode("projects");
    openProjectDetailById(id);
  },
};

document.addEventListener("click", (event) => {
  const el = event.target.closest("[data-action]");
  if (!el) return;
  const handler = CLICK_ACTIONS[el.dataset.action];
  if (!handler) return;
  event.preventDefault();
  handler(el);
});

/* The same thing for `oninput`. The two search boxes were left behind when the
 * fourteen inline `onclick`s above were converted, and an inline handler under
 * this CSP does not warn, throw, or degrade — it simply never runs. So both
 * search fields on the live site accepted typing and filtered nothing: the
 * yearbook stayed at every student, and the projects grid at every project.
 * Bound to `document` for the same reason as the click table — the sections
 * these inputs live in are re-rendered. */
const INPUT_ACTIONS = {
  "filter-students": (el) => filterStudents(el.value),
  "filter-projects": (el) => filterProjectsSearch(el.value),
};

document.addEventListener("input", (event) => {
  const el = event.target.closest("[data-input-action]");
  if (!el) return;
  const handler = INPUT_ACTIONS[el.dataset.inputAction];
  if (handler) handler(el);
});

// Resolve the current location (or a given path) to a real mode, falling back
// to "home" for the root and anything unrecognised.
function pathToMode(pathname = location.pathname) {
  const seg = (pathname || "/").replace(/^\/+|\/+$/g, "");
  if (!seg) return "home";
  if (/^profile\//.test(seg)) return "profile";
  // /student is a transient quick-card overlay with no live student object on a
  // cold Back. It sits on top of the yearbook, so resolve it to the yearbook
  // section (returning home would drop the user to the top of the site).
  if (seg === "student") return "yearbook";
  // /project/<key> is the project detail card overlay — it sits on the
  // Projects section, so Back/Forward landing on it replays that grid.
  if (/^project\//.test(seg)) return "projects";
  // /yearbook/<campus> and /projects/<campus> — the trailing segment is the
  // scope, not a different view.
  const scoped = seg.match(/^(yearbook|projects)(?:\/([^/]+))?$/);
  if (scoped) return scoped[1];
  return VALID_MODES.includes(seg) ? seg : "home";
}

// The approvals page (/admin) is admin-only. Non-admins must not even reach it
// by typing the URL. We can only decide once auth has resolved (body.auth-ready);
// before that we let it through and re-check when onAuthStateChanged settles
// (portal.js calls enforceAdminRoute() after it resolves). Returns true if the
// route was blocked (caller should stop).
function isAdminRouteBlocked(mode) {
  if (mode !== "admin") return false;
  const resolved = document.body.classList.contains("auth-ready");
  return resolved && !window.__isAdmin;
}
function enforceAdminRoute() {
  if (currentMode === "admin" && isAdminRouteBlocked("admin")) {
    switchMode("home");
  }
}
window.enforceAdminRoute = enforceAdminRoute;

// ── Per-view <title> — content-plan.md §5 ────────────────────────────────────
// The browser tab (and anything that reads document.title, e.g. a bookmark or a
// share sheet) should name the scope the visitor is actually looking at, not
// the site's home title on every page. Crawler-facing OG tags still come from
// the static index.html — a per-URL preview needs server rendering, which this
// frontend doesn't do.
const SITE_TITLE = "Azhar Engineers";
function updateDocumentTitle() {
  const campus = campusLabel(currentCampus);
  const scopeName = (filterSet) => {
    const dept = filterSet.department;
    const year = filterSet.classYear;
    const d = dept && dept.size === 1 ? deptDisplayName([...dept][0]) : "";
    const y = year && year.size === 1 ? [...year][0] : "";
    return { d, y };
  };
  let t = SITE_TITLE;
  if (currentMode === "yearbook") {
    const { d, y } = scopeName(yearbookFilter);
    const scope = d && y ? `${d}, Class of ${y}` : d || (y ? `Class of ${y}` : "Yearbook");
    t = `${scope} · ${campus} · Al-Azhar Engineering`;
  } else if (currentMode === "projects") {
    const { d, y } = scopeName(projectFilter);
    const scope = d && y ? `${d} graduation projects, ${y}`
      : d ? `${d} graduation projects`
      : y ? `Graduation projects, Class of ${y}`
      : "Graduation projects";
    t = `${scope} · ${campus} · Al-Azhar Engineering`;
  } else if (currentMode === "profile" && _openProfileStudent) {
    const s = _openProfileStudent;
    const bits = [deptDisplayName(s.department), s.classYear ? `Class of ${s.classYear}` : ""].filter(Boolean);
    t = `${s.name || "Profile"}${bits.length ? " — " + bits.join(", ") : ""} · Azhar Engineers`;
  }
  if (document.title !== t) document.title = t;
}

function switchMode(mode, fromHistory = false) {
  // Guard the admin/approvals route: a signed-out or non-admin visitor who types
  // /admin (or hits Back into it) is bounced home instead of seeing the page.
  if (isAdminRouteBlocked(mode)) {
    if (location.pathname.replace(/^\/+|\/+$/g, "") === "admin") {
      try { history.replaceState({ mode: "home" }, "", "/"); } catch (_) {}
    }
    mode = "home";
    fromHistory = true; // we've already fixed the URL; don't push another entry
  }

  const prevMode = currentMode;
  currentMode = mode;
  // Expose active mode so the portal module can react (e.g. refresh approvals).
  document.body.dataset.mode = mode;

  // Leaving the profile page for a different section → drop edit state + the
  // remembered student so we don't re-open it. (Navigating profile→profile, e.g.
  // one member to another, keeps going through openFullProfile which manages it.)
  if (mode !== "profile" && prevMode === "profile") {
    _fpEditing = false;
    _openProfileStudent = null;
  }

  // Push a history entry so the browser Back button / backspace returns to the
  // previous view instead of leaving the site. popstate replays without pushing.
  // Clean path-based URLs (e.g. /yearbook); Home lives at the root "/". The
  // profile carries its id in the path; an edit↔view toggle is a same-mode URL
  // change, so push when the PATH changes too (not just when the mode changes).
  if (!fromHistory && (prevMode !== mode ||
      ((mode === "profile" || mode === "yearbook" || mode === "projects") &&
        location.pathname !== modeToPath(mode)))) {
    try { history.pushState({ mode }, "", modeToPath(mode)); } catch (_) {}
  }

  // ── Overlays belong to their own URL; leaving it takes them off the screen ──
  // Both cards (project detail, member quick-card) are modals pinned to a path:
  // /project/<key> and /student. They tear themselves down on popstate, but a
  // navigation that pushes FORWARD off them (opening a member's full profile,
  // clicking a nav link) fires no popstate — so without this they stayed pasted
  // over the new view. Their history entries survive, so Back rebuilds them.
  const _pd = document.querySelector(".proj-detail-overlay");
  if (_pd && !_isOverlayPath("project") && typeof _pd._teardown === "function") _pd._teardown();
  const _pm = document.getElementById("photoModal");
  if (_pm && _pm.style.display === "flex" && !_isOverlayPath("student") &&
      typeof _pm.closeModal === "function") {
    _pm.closeModal(true); // true → don't step back; we navigated forward
  }
  // Belt and braces: every card's own exit re-syncs this, but a section change is
  // the one moment where a card can leave by a route we didn't anticipate. The
  // check reads the DOM, so a stale "a card is open" state can never outlive the
  // card and leave the background frozen for good.
  syncOverlayBackdrop();

  // Always close the mobile nav drawer when navigating.
  closeNavMenu();

  // Portal pages + the profile page take over the screen: hide the top nav chrome.
  const isPortal = PORTAL_MODES.includes(mode) || mode === "profile";
  document.body.classList.toggle("portal-active", isPortal);
  // The portal modes still render inside .container; the profile doesn't, so it
  // gets its own flag that collapses the (then empty) container away.
  document.body.classList.toggle("profile-active", mode === "profile");

  updateDocumentTitle();

  // Highlight the active section link (only the 3 section modes have a link).
  document
    .querySelectorAll(".nav-link")
    .forEach((btn) => btn.classList.remove("active"));
  const activeBtn = document.querySelector(`.nav-link[data-mode="${mode}"]`);
  if (activeBtn) activeBtn.classList.add("active");

  // Show/hide sections (submit & admin are added by portal.js feature)
  const sections = {
    home: document.getElementById("mode-home"),
    yearbook: document.getElementById("mode-yearbook"),
    projects: document.getElementById("mode-projects"),
    submit: document.getElementById("mode-submit"),
    admin: document.getElementById("mode-admin"),
    profile: document.getElementById("fullProfile"),
  };
  Object.values(sections).forEach((el) => {
    if (el) el.style.display = "none";
  });

  // Instant, never smooth. `html` sets scroll-behavior: smooth for in-page
  // anchors, and it applied here too: opening a profile from halfway down the
  // yearbook animated the whole way back to the top first, so the section's own
  // 300ms entrance played at the end of a long scroll that the user never asked
  // for. From the top it was a no-op, which is why it only felt wrong after
  // scrolling. The new section starts at its top; the entrance is the motion.
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  if (mode === "home" && sections.home) {
    sections.home.style.display = "block";
    renderHomeStats();
  } else if (mode === "yearbook") {
    sections.yearbook.style.display = "block";
    renderCampusTabs();
    // Fresh entry from another section (nav link / swipe) → start clean.
    // A history replay (Back/Forward, e.g. returning from a profile) keeps
    // the previous search + filters so the user lands where they left off.
    // Either way we only re-render from the in-memory cache — never refetch.
    if (!fromHistory && prevMode !== "yearbook") {
      document.getElementById("yearbookSearch").value = "";
      currentSearchQuery = "";
      FILTER_DIMENSIONS.forEach((dim) => yearbookFilter[dim.key].clear());
      buildFilterPanel();
    }
    // Returning via Back/Forward (from a card or profile) → no entrance
    // animation. Fresh entry from another section → animate the grid in.
    // A replay onto a grid that still carries the current data stamp (and whose
    // filters couldn't have changed while it was hidden) keeps its DOM as-is —
    // rebuilding it made every "Back" look like the page reloading.
    const _yGrid = document.getElementById("studentsGrid");
    if (!(fromHistory && _yGrid && _yGrid.dataset.dbv === String(_dbVersion))) {
      applyFilters(!fromHistory);
    }
    // Opening the tab deals the cards out again. applyFilters above only
    // animates the ones it BUILDS, and coming back to a grid that hasn't
    // changed keeps its DOM (which is the point — the photos stay decoded), so
    // without this the entrance played once per session and never again.
    if (!fromHistory) replayCardStagger("studentsGrid", ".student-card", yearbookStaggerLimit());
  } else if (mode === "projects") {
    sections.projects.style.display = "block";
    renderCampusTabs();
    // Fresh entry from another section → start clean (clear search + filters).
    // Back/Forward (returning from a project's member profile) keeps the search,
    // filters and category so the user lands exactly where they left off.
    if (!fromHistory && prevMode !== "projects") {
      const ps = document.getElementById("projectSearch");
      if (ps) ps.value = "";
      currentProjectSearch = "";
      FILTER_DIMENSIONS.forEach((dim) => projectFilter[dim.key].clear());
    }
    // Same stamp rule as the yearbook: a Back/Forward replay onto a grid that
    // is still current keeps its DOM (and its filter panel) untouched.
    const _pGrid = document.getElementById("projectsGrid");
    if (!(fromHistory && _pGrid && _pGrid.dataset.dbv === String(_dbVersion))) {
      buildProjectFilterPanel();
      // Fresh entry → animate the grid in; Back/Forward (returning from a card)
      // → no animation, so it doesn't look like you're "entering" again.
      renderProjects(!fromHistory);
    }
    // Same as the yearbook: the tab opening is itself worth an entrance, even
    // when the cards under it are the ones that were already there.
    if (!fromHistory) replayCardStagger("projectsGrid", ".project-card", PROJECT_STAGGER_LIMIT);
    updateDocumentTitle();
  } else if (mode === "submit" && sections.submit) {
    sections.submit.style.display = "block";
  } else if (mode === "admin" && sections.admin) {
    sections.admin.style.display = "block";
  } else if (mode === "profile" && sections.profile) {
    // The DOM is populated by openFullProfile() before it calls switchMode().
    sections.profile.style.display = "block";
  }

  // The one animation this navigation gets. Last, so it runs on a section that
  // is already shown and already filled — an animation started before the grid
  // renders into it plays against an empty box and finishes as the cards land.
  // Same-mode calls (an edit↔view toggle, re-opening the same profile) aren't
  // navigations and don't get one — except the very first, which is the page
  // itself arriving and has to play even when the route happens to be Home.
  if (prevMode !== mode || _firstTransition) {
    playSectionTransition(sections[mode], prevMode, mode);
  }
}



// (Countdown section removed — no countdown functions needed)

// Placeholder to prevent errors if any stale code calls these:
function switchTab() {}
function startCountdown() {}


// Particles logic removed (replaced by static CSS orbs)

// ===== Confetti =====
function launchConfetti() {
  const colors = [
    "#22d3ee",
    "#3b82f6",
    "#fbbf24",
    "#34d399",
    "#60a5fa",
    "#38bdf8",
    "#fff",
    "#fb923c",
  ];
  const shapes = ["circle", "square", "triangle", "star"];

  for (let i = 0; i < 80; i++) {
    setTimeout(() => {
      const confetti = document.createElement("div");
      confetti.classList.add("confetti");
      const shape = shapes[Math.floor(Math.random() * shapes.length)];
      confetti.style.left = Math.random() * 100 + "vw";
      confetti.style.top = "-20px";
      confetti.style.backgroundColor =
        colors[Math.floor(Math.random() * colors.length)];
      const size = Math.random() * 12 + 6;
      confetti.style.width = size + "px";
      confetti.style.height = size + "px";
      if (shape === "circle") confetti.style.borderRadius = "50%";
      else if (shape === "star") {
        confetti.style.borderRadius = "0";
        confetti.style.clipPath =
          "polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)";
      } else if (shape === "triangle") {
        confetti.style.width = "0";
        confetti.style.height = "0";
        confetti.style.borderLeft = size / 2 + "px solid transparent";
        confetti.style.borderRight = size / 2 + "px solid transparent";
        confetti.style.borderBottom =
          size +
          "px solid " +
          colors[Math.floor(Math.random() * colors.length)];
        confetti.style.backgroundColor = "transparent";
      }
      confetti.style.animationDuration = Math.random() * 2.5 + 2 + "s";
      confetti.style.animationDelay = Math.random() * 0.5 + "s";
      document.body.appendChild(confetti);
      setTimeout(() => confetti.remove(), 5000);
    }, i * 20);
  }
}

// ===== Mouse-Wheel → Horizontal Scroll on Project Tabs =====
// Lets desktop users scroll the tabs with the mouse wheel (no Shift needed)
(function () {
  const tabs = document.getElementById("projectTabs");
  if (!tabs) return;
  tabs.addEventListener("wheel", function (e) {
    // Only intercept when the tabs container is actually scrollable
    if (tabs.scrollWidth <= tabs.clientWidth) return;
    e.preventDefault();                        // stop page scroll
    tabs.scrollLeft += e.deltaY || e.deltaX;  // map vertical wheel → horizontal
  }, { passive: false });
})();

// ===== Toast (small transient feedback) =====
let _toastTimer = null;
function showToast(message) {
  let toast = document.getElementById("eeceToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "eeceToast";
    toast.className = "eece-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  void toast.offsetWidth; // reflow so the transition always plays
  toast.classList.add("show");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

// ===== Share =====
// Native share sheet on mobile; clipboard copy (with toast) everywhere else.
// Always shares the canonical production URL, never the dev preview deploy.
function shareSite() {
  const canonical =
    document.querySelector('link[rel="canonical"]')?.href ||
    location.origin + location.pathname;
  const shareData = {
    title: "Azhar Engineers",
    text: "Azhar Engineers — the people and projects of Al-Azhar Engineering 🎓",
    url: canonical,
  };

  if (navigator.share) {
    navigator.share(shareData).catch(() => {}); // user dismissed — ignore
  } else if (navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(canonical)
      .then(() => showToast("Link copied to clipboard!"))
      .catch(() => showToast(canonical));
  } else {
    showToast(canonical);
  }
}

// ===== Back-to-Top Button =====
(function initScrollTop() {
  const btn = document.getElementById("scrollTopBtn");
  if (!btn) return;
  const SHOW_AFTER = 400; // px scrolled before the button appears
  let ticking = false;

  window.addEventListener(
    "scroll",
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        btn.classList.toggle("visible", window.scrollY > SHOW_AFTER);
        ticking = false;
      });
    },
    { passive: true },
  );

  btn.addEventListener("click", () =>
    window.scrollTo({ top: 0, behavior: "smooth" }),
  );
})();

// ===== Service Worker (PWA: installable + instant repeat loads) =====
// Registered after `load` so it never competes with the page's critical
// resources. Only runs over http(s) — silently skipped on file:// previews.
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("sw.js")
      .catch((err) => console.warn("SW registration failed:", err));
  });
}
