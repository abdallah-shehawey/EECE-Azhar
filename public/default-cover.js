/* ==========================================================================
 * default-cover.js — the banner every profile wears. The only one there is.
 *
 * Every profile used to open on the same flat `--gradient-2` rectangle, and
 * almost nobody uploaded a cover (2 of 27 students in EECE 2026), so the
 * default WAS the profile header for practically everyone. This draws one
 * instead, from the record itself — name, department, class year — in the
 * site's own palette.
 *
 * Generated, never stored: there is no image to upload, migrate or regenerate,
 * so a student who registers next year has a cover the moment they have a name.
 * Uploading one is not possible any more — the picker, the /api/upload kind,
 * the shard field and the Firestore write permission were all removed on
 * 2026-08-12, and every save writes `cover: ""`. This is the banner, for
 * everyone, always.
 *
 * Everything a student sees is derived from a hash of their handle — the colour
 * family, the circuit layout, the monogram — so their banner is theirs, is the
 * same on every visit, and still sits inside one palette when 27 of them are
 * seen in a row.
 *
 * Drawn as an inline <svg> on a 1584 x 280 viewBox — the shape .fp-cover
 * renders and image-cropper.js frames. One coordinate space, so the whole
 * banner scales with the element and the phone breakpoint needs no second
 * layout. The text block rides in a <foreignObject>, because the chip + name +
 * meta row is a flexbox problem and laying it out by hand in SVG text would
 * mean measuring every run to right-align it.
 *
 * Exposes:
 *   window.renderDefaultCover(el, data) — data: { key, name, deptShort,
 *                                        deptFull, year }
 *   window.clearDefaultCover(el)
 * ========================================================================== */
(function () {
  "use strict";

  var W = 1584;
  var H = 280;

  // The width the name has to fit inside — the <foreignObject> below, which
  // starts clear of the monogram and stops 70px short of the right edge.
  var TEXT_X = 520;
  var TEXT_W = 1000;

  // Five cool families off the site's tokens (--accent, --gradient-1/2). Wide
  // enough apart that a yearbook's worth of banners looks varied, all close
  // enough that none of them reads as a different site. [main, deep, light]
  var FAMILIES = [
    ["#22d3ee", "#3b82f6", "#67e8f9"],  // cyan   -> blue  (the site default)
    ["#38bdf8", "#2563eb", "#7dd3fc"],  // azure  -> royal
    ["#2dd4bf", "#0ea5e9", "#5eead4"],  // teal   -> sky
    ["#818cf8", "#22d3ee", "#a5b4fc"],  // indigo -> cyan
    ["#a78bfa", "#3b82f6", "#c4b5fd"],  // violet -> blue
  ];

  /* — small helpers ————————————————————————————————————————————————— */

  // FNV-1a. Not for security — just a stable spread from a handle to an int, so
  // the same student lands on the same banner on every device, forever.
  function hashOf(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }

  // mulberry32 — a seeded PRNG, so the circuit under a given name never moves.
  function rngOf(seed) {
    var t = seed >>> 0;
    return function () {
      t = (t + 0x6d2b79f5) >>> 0;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function rgba(hex, a) {
    var h = hex.replace("#", "");
    return "rgba(" + parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) +
      "," + parseInt(h.slice(4, 6), 16) + "," + a + ")";
  }

  // First letter of the first and last word — the same rule the avatar
  // placeholder uses, so the two agree when neither has a picture.
  function initialsOf(name) {
    var parts = String(name || "").replace(/\./g, " ").split(/\s+/).filter(Boolean);
    if (!parts.length) return "";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  /* — the drawing ——————————————————————————————————————————————————— */

  // A handful of board traces. They stay in the left two-thirds and off the
  // bottom-left corner, which belongs to the avatar (see .fp-header's
  // --fp-overlap: the 140px circle rides 52px up over the banner).
  function traces(rnd, color) {
    var out = [];
    for (var i = 0; i < 7; i++) {
      var y = 24 + Math.floor(rnd() * 8) * 28;
      var x = Math.floor(rnd() * 260) - 60;
      var d = "M " + x + " " + y;
      var cy = y;
      var steps = 2 + Math.floor(rnd() * 3);
      for (var s = 0; s < steps; s++) {
        x += 70 + Math.floor(rnd() * 150);
        d += " H " + x;
        var ny = Math.min(Math.max(cy + (rnd() < 0.5 ? -28 : 28), 16), H - 16);
        d += " L " + (x + 26) + " " + ny;
        x += 26;
        cy = ny;
      }
      x += 60 + Math.floor(rnd() * 120);
      d += " H " + x;
      out.push('<path d="' + d + '" fill="none" stroke="' + rgba(color, 0.16) +
        '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
      out.push('<circle cx="' + x + '" cy="' + cy + '" r="3.4" fill="' + rgba(color, 0.34) + '"/>');
    }
    for (var j = 0; j < 14; j++) {
      out.push('<circle cx="' + Math.floor(rnd() * W) + '" cy="' + (10 + Math.floor(rnd() * (H - 20))) +
        '" r="' + (1.4 + rnd() * 1.2).toFixed(1) + '" fill="' + rgba(color, 0.15 + rnd() * 0.2) + '"/>');
    }
    return out.join("");
  }

  // A first guess at the name's size from its length, so the banner paints at
  // roughly the right scale before anything is measured. fitName() corrects it
  // against the real glyphs once the webfont is up.
  function startSize(name) {
    var n = String(name || "").length;
    if (n > 24) return 50;
    if (n > 20) return 56;
    if (n > 16) return 60;
    return 64;
  }

  function svgFor(d) {
    var seed = hashOf(String(d.key || d.name || ""));
    var fam = FAMILIES[seed % FAMILIES.length];
    var c1 = fam[0], c2 = fam[1], c3 = fam[2];
    var rnd = rngOf(seed);
    // Namespaced per student: two banners on one page must not share a <defs>.
    var id = "dc" + seed.toString(36);

    var year = d.year ? "Class of " + esc(d.year) : "";
    var mono = initialsOf(d.name);

    return '' +
      '<svg class="fp-dc" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" ' +
        'aria-hidden="true" focusable="false">' +
        '<defs>' +
          '<linearGradient id="' + id + 'b" x1="0" y1="0" x2="1" y2="0.4">' +
            '<stop offset="0" stop-color="#030f18"/>' +
            '<stop offset="0.6" stop-color="#05192a"/>' +
            '<stop offset="1" stop-color="#041322"/>' +
          '</linearGradient>' +
          '<radialGradient id="' + id + 'g" cx="0.94" cy="0.5" r="0.6">' +
            '<stop offset="0" stop-color="' + c1 + '" stop-opacity="0.24"/>' +
            '<stop offset="1" stop-color="' + c1 + '" stop-opacity="0"/>' +
          '</radialGradient>' +
          '<radialGradient id="' + id + 'h" cx="0.1" cy="1" r="0.7">' +
            '<stop offset="0" stop-color="' + c2 + '" stop-opacity="0.20"/>' +
            '<stop offset="1" stop-color="' + c2 + '" stop-opacity="0"/>' +
          '</radialGradient>' +
          '<pattern id="' + id + 'p" width="36" height="36" patternUnits="userSpaceOnUse">' +
            '<path d="M 36 0 L 0 0 0 36" fill="none" stroke="' + rgba(c3, 0.05) + '" stroke-width="1"/>' +
          '</pattern>' +
        '</defs>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'b)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'h)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'g)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'p)"/>' +
        traces(rnd, c3) +
        // The credential frame. Its bottom-left bracket is deliberately absent:
        // that corner is under the avatar on every desktop render.
        '<rect x="14" y="14" width="' + (W - 28) + '" height="' + (H - 28) + '" rx="16" fill="none" ' +
          'stroke="' + rgba(c3, 0.28) + '" stroke-width="1"/>' +
        '<g fill="none" stroke="' + c1 + '" stroke-width="2" opacity="0.85" stroke-linecap="round">' +
          '<path d="M22 48 V30 A8 8 0 0 1 30 22 H48"/>' +
          '<path d="M' + (W - 48) + ' 22 H' + (W - 30) + ' A8 8 0 0 1 ' + (W - 22) + ' 30 V48"/>' +
          '<path d="M' + (W - 22) + ' ' + (H - 48) + ' V' + (H - 30) + ' A8 8 0 0 1 ' + (W - 30) + ' ' +
            (H - 22) + ' H' + (W - 48) + '"/>' +
        '</g>' +
        (mono ? '<text class="fp-dc-mono" x="56" y="140" fill="none" stroke="' + rgba(c3, 0.30) +
          '" stroke-width="2.5">' + esc(mono) + '</text>' : "") +
        // Two text blocks, one shown at a time. A phone floors the banner at
        // 92px and moves the avatar to its CENTRE, straight through the middle
        // of the wide layout's name — so the narrow one puts a single line
        // across the top, which is the only band the avatar leaves alone.
        // Swapped on `display` rather than by moving the box: x/y/width are
        // CSS geometry properties only in newer engines, and a phone that
        // ignored them would render the two on top of each other.
        // Measured, not guessed: on a 390px phone the avatar's top edge lands at
        // about y=89 of this viewBox, so the whole block has to finish above it.
        // That is room for the name and nothing else — which is the right cut
        // anyway, since department and class year are repeated in full type
        // directly beneath the banner on that layout.
        '<foreignObject class="fp-dc-fo-slim" x="60" y="6" width="' + (W - 120) + '" height="80">' +
          '<div class="fp-dc-slim" xmlns="http://www.w3.org/1999/xhtml">' +
            '<div class="fp-dc-slim-name">' + esc(d.name || "") + '</div>' +
          '</div>' +
        '</foreignObject>' +
        '<foreignObject class="fp-dc-fo-wide" x="' + TEXT_X + '" y="30" width="' + TEXT_W + '" height="' + (H - 60) + '">' +
          '<div class="fp-dc-text" xmlns="http://www.w3.org/1999/xhtml">' +
            '<div class="fp-dc-kicker">' + esc(d.university || "") +
              (d.university && d.faculty ? " &middot; " : "") + esc(d.faculty || "") + '</div>' +
            '<div class="fp-dc-name" style="font-size:' + startSize(d.name) + 'px">' + esc(d.name || "") + '</div>' +
            '<div class="fp-dc-meta">' +
              (d.deptShort ? '<span class="fp-dc-chip" style="color:' + c3 + ';border-color:' + rgba(c1, 0.55) +
                ';background:' + rgba(c1, 0.12) + '">' + esc(d.deptShort) + '</span>' : "") +
              (d.deptFull && d.deptFull !== d.deptShort
                ? '<span class="fp-dc-dept">' + esc(d.deptFull) + '</span>' : "") +
              (year ? '<span class="fp-dc-dot" style="background:' + rgba(c1, 0.8) + '"></span>' +
                '<span class="fp-dc-year" style="color:' + c3 + '">' + year + '</span>' : "") +
            '</div>' +
          '</div>' +
        '</foreignObject>' +
      '</svg>';
  }

  /* — fitting the name ——————————————————————————————————————————————
     startSize() guesses from the character count; this is the correction, and
     it runs twice on purpose. The first pass sizes against whatever font is
     up (PoetsenOne is `font-display: swap`, so the first paint can be a
     fallback with different metrics); the second re-runs once the real face
     has loaded, always from the guess rather than from the shrunk value, so a
     narrower fallback can't leave the name permanently too small. */
  function fitName(svg) {
    // Both layouts, each against its own column. Whichever one the breakpoint
    // has hidden measures 0 and is simply left at the guess — which is what it
    // would have been sized to anyway.
    var targets = [
      [svg.querySelector(".fp-dc-name"), TEXT_W],
      [svg.querySelector(".fp-dc-slim-name"), W - 120],
    ].filter(function (t) { return t[0]; });
    if (!targets.length) return;

    var pass = function () {
      targets.forEach(function (t) {
        var el = t[0], max = t[1];
        // Detached or replaced by a newer render — nothing to measure against.
        if (!el.isConnected) return;
        var size = parseFloat(el.dataset.dcStart || "") ||
          parseFloat(getComputedStyle(el).fontSize) || 64;
        el.dataset.dcStart = size;
        el.style.fontSize = size + "px";
        var guard = 0;
        while (el.scrollWidth > max && size > 26 && guard++ < 40) {
          size -= 2;
          el.style.fontSize = size + "px";
        }
      });
    };

    pass();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        if (svg.isConnected) pass();
      });
    }
  }

  /* — the API ———————————————————————————————————————————————————————— */

  window.clearDefaultCover = function (el) {
    if (!el) return;
    var old = el.querySelector(":scope > .fp-dc");
    if (old) old.remove();
    el.classList.remove("has-default-cover");
    delete el.dataset.dcSig;
  };

  window.renderDefaultCover = function (el, data) {
    // A name is NOT required. It used to be, and the one place that shows is
    // the create-profile form: its header sat empty until the first character
    // was typed, which is the opposite of the promise — that the banner is
    // there for everybody, with nothing to fill in. Everything the artwork is
    // made of survives an empty name (the monogram is simply omitted, and the
    // university line carries the block), so a nameless banner is the real one
    // with the name still to come, and it fills in as they type.
    if (!el || !data) return false;

    // Re-entrancy, not idempotence for its own sake: opening one profile paints
    // it three times in the first second (cached shard, auth, live payload), and
    // rebuilding the banner on each would re-seed the circuit and re-run the fit.
    var sig = [data.key, data.name, data.deptShort, data.deptFull, data.year].join("␟");
    if (el.dataset.dcSig === sig && el.querySelector(":scope > .fp-dc")) return true;

    var old = el.querySelector(":scope > .fp-dc");
    if (old) old.remove();
    // First child, so anything the editor appends later (the camera button, its
    // file input) still paints over the banner.
    el.insertAdjacentHTML("afterbegin", svgFor(data));
    el.dataset.dcSig = sig;
    el.classList.add("has-default-cover");
    fitName(el.querySelector(":scope > .fp-dc"));
    return true;
  };

  // The record shapes differ between the profile page (a shard card) and the
  // edit form (raw field values), but the banner only ever needs these five.
  window.defaultCoverData = function (rec) {
    if (!rec) return null;
    var deptId = rec.department || "";
    return {
      key: rec.username || rec.slug || rec.id || rec.name || "",
      name: rec.name || "",
      deptShort: typeof window.deptShortName === "function" ? window.deptShortName(deptId) : deptId,
      deptFull: typeof window.deptDisplayName === "function" ? window.deptDisplayName(deptId) : "",
      year: rec.classYear || "",
      // Bare globals, not window.*: script.js declares these with `const`, which
      // shares the global scope but never becomes a property of window.
      university: typeof SITE_UNIVERSITY !== "undefined" ? SITE_UNIVERSITY : "Al-Azhar University",
      faculty: typeof SITE_FACULTY !== "undefined" ? SITE_FACULTY : "Faculty of Engineering",
    };
  };
})();
