/* ==========================================================================
 * default-cover.js — the banner every profile wears. The only one there is.
 *
 * Every profile used to open on the same flat `--gradient-2` rectangle, and
 * almost nobody uploaded a cover (2 of 27 students in 2026), so the default WAS
 * the profile header for practically everyone. This draws one instead, from the
 * record itself — name, department, class year — in the site's own palette.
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
 * TWO SHAPES, NOT ONE SCALED DOWN. The banner is a 5.7:1 strip beside a laptop's
 * avatar and a 3:1 band above a phone's, and one viewBox cannot be both: fitted
 * into the phone's box the strip letterboxed (a dead seam above and below the
 * artwork, which is what read as a broken image), and its type came out at 4px.
 * So each breakpoint has its own viewBox and its own type scale, drawn from the
 * SAME seed — same colour family, same circuit, same monogram, laid out for the
 * space it actually has. The layout is picked here rather than by swapping two
 * rendered blocks on `display`, because the two no longer share a coordinate
 * space; crossing the breakpoint re-renders (see the matchMedia listener).
 *
 * The text block rides in a <foreignObject>, because the chip + name + meta row
 * is a flexbox problem and laying it out by hand in SVG text would mean
 * measuring every run to align it.
 *
 * Exposes:
 *   window.renderDefaultCover(el, data) — data: { key, name, deptShort,
 *                                        deptFull, year }
 *   window.clearDefaultCover(el)
 * ========================================================================== */
(function () {
  "use strict";

  /* — the two shapes ————————————————————————————————————————————————
     `phone` must state the SAME breakpoint as style.css's profile-header block
     (600px) and the same ratio as .fp-cover carries there, or the svg gets
     letterboxed inside its own box again. */
  var PHONE_MQ = "(max-width: 600px)";

  var WIDE = {
    id: "wide",
    W: 1584, H: 280,
    // The column the name has to fit inside — the <foreignObject> below, which
    // starts clear of the monogram and stops 64px short of the right edge.
    textX: 520, textY: 30, textW: 1000, textH: 220,
    minName: 26,
    mono: { x: 56, y: 140, size: 158 },
  };
  var SLIM = {
    id: "slim",
    // 3:1, matching .fp-cover's aspect-ratio under the phone breakpoint. Chosen
    // so the type can be sized in units that land at readable pixel sizes: on a
    // 390px phone one user unit is about 0.67px, so the 40-unit name paints at
    // ~27px and the meta row at ~13px.
    W: 540, H: 180,
    // The avatar is CENTRED here and rides 52px up through the band, so the only
    // clear space is the top strip and the two bottom corners. 76 units leaves
    // the block clear of the avatar's top edge down to a 320px screen.
    textX: 20, textY: 8, textW: 500, textH: 76,
    minName: 20,
    // Bottom-left: the one corner the centred avatar and the text block both
    // leave alone. The baseline clears the frame's bottom rule (at y=171) so the
    // letters sit inside the card rather than resting on its edge.
    mono: { x: 18, y: 162, size: 96 },
  };

  // Five cool families off the site's tokens (--accent, --gradient-1/2). Wide
  // enough apart that a yearbook's worth of banners looks varied, all close
  // enough that none of them reads as a different site. [main, deep, light]
  var FAMILIES = [
    ["#22d3ee", "#3b82f6", "#67e8f9"],  // 0 cyan   -> blue  (the site default)
    ["#38bdf8", "#2563eb", "#7dd3fc"],  // 1 azure  -> royal (the blue one)
    ["#2dd4bf", "#0ea5e9", "#5eead4"],  // 2 teal   -> sky
    ["#818cf8", "#22d3ee", "#a5b4fc"],  // 3 indigo -> cyan
    ["#a78bfa", "#3b82f6", "#c4b5fd"],  // 4 violet -> blue
  ];

  // The hash picks the family, which is right for a page full of banners and
  // wrong exactly when someone has looked at theirs and wanted a different one.
  // Handle -> FAMILIES index; everything else about the banner stays derived.
  var PINNED_FAMILY = {
    "abdallah-shehawey": 1,   // asked for the blue one (was 4, violet)
  };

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

  function n(v) {
    // SVG path data with 12 decimal places is just bytes; one is plenty at these
    // sizes and it keeps the markup readable in devtools.
    return Math.round(v * 10) / 10;
  }

  // First letter of the first and last word — the same rule the avatar
  // placeholder uses, so the two agree when neither has a picture.
  function initialsOf(name) {
    var parts = String(name || "").replace(/\./g, " ").split(/\s+/).filter(Boolean);
    if (!parts.length) return "";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function layoutFor() {
    return (window.matchMedia && window.matchMedia(PHONE_MQ).matches) ? SLIM : WIDE;
  }

  /* — the drawing ——————————————————————————————————————————————————— */

  // A handful of board traces, laid out in fractions of the shape rather than in
  // fixed units, so the phone band gets the same drawing at its own density
  // instead of the wide strip's middle third.
  function traces(rnd, color, L) {
    var W = L.W, H = L.H;
    var out = [];
    var jog = H / 10;                                   // vertical step per turn
    var lines = Math.max(4, Math.round(W / 226));       // 7 wide, 4 slim
    var dots = Math.max(8, Math.round(W / 113));        // 14 wide, 8 slim
    for (var i = 0; i < lines; i++) {
      var y = H * 0.086 + Math.floor(rnd() * 8) * jog;
      var x = Math.floor(rnd() * W * 0.164) - W * 0.038;
      var d = "M " + n(x) + " " + n(y);
      var cy = y;
      var steps = 2 + Math.floor(rnd() * 3);
      for (var s = 0; s < steps; s++) {
        x += W * 0.044 + rnd() * W * 0.095;
        d += " H " + n(x);
        var ny = Math.min(Math.max(cy + (rnd() < 0.5 ? -jog : jog), H * 0.057), H * 0.943);
        d += " L " + n(x + W * 0.0164) + " " + n(ny);
        x += W * 0.0164;
        cy = ny;
      }
      x += W * 0.038 + rnd() * W * 0.076;
      d += " H " + n(x);
      out.push('<path d="' + d + '" fill="none" stroke="' + rgba(color, 0.16) +
        '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
      out.push('<circle cx="' + n(x) + '" cy="' + n(cy) + '" r="' + n(H * 0.012) +
        '" fill="' + rgba(color, 0.34) + '"/>');
    }
    for (var j = 0; j < dots; j++) {
      out.push('<circle cx="' + Math.floor(rnd() * W) + '" cy="' + n(H * 0.036 + rnd() * H * 0.93) +
        '" r="' + n(H * 0.005 + rnd() * H * 0.0043) + '" fill="' + rgba(color, 0.15 + rnd() * 0.2) + '"/>');
    }
    return out.join("");
  }

  // The credential frame: a rounded rule just inside the edge, with a bracket
  // picked out at three of its corners. The bottom-left one is deliberately
  // absent — that corner is under the avatar on the wide layout, and carries the
  // monogram on the phone one.
  function frame(L, c1, c3) {
    var W = L.W, H = L.H;
    var k = H / 280;              // every number below is the wide banner's own
    var fi = 14 * k, o1 = 8 * k, o2 = 16 * k, o3 = 34 * k, br = 8 * k, rx = 16 * k;
    return '' +
      '<rect x="' + n(fi) + '" y="' + n(fi) + '" width="' + n(W - fi * 2) + '" height="' + n(H - fi * 2) +
        '" rx="' + n(rx) + '" fill="none" stroke="' + rgba(c3, 0.28) + '" stroke-width="1"/>' +
      '<g fill="none" stroke="' + c1 + '" stroke-width="' + n(2 * k) + '" opacity="0.85" stroke-linecap="round">' +
        '<path d="M' + n(fi + o1) + ' ' + n(fi + o3) + ' V' + n(fi + o2) +
          ' A' + n(br) + ' ' + n(br) + ' 0 0 1 ' + n(fi + o2) + ' ' + n(fi + o1) + ' H' + n(fi + o3) + '"/>' +
        '<path d="M' + n(W - fi - o3) + ' ' + n(fi + o1) + ' H' + n(W - fi - o2) +
          ' A' + n(br) + ' ' + n(br) + ' 0 0 1 ' + n(W - fi - o1) + ' ' + n(fi + o2) + ' V' + n(fi + o3) + '"/>' +
        '<path d="M' + n(W - fi - o1) + ' ' + n(H - fi - o3) + ' V' + n(H - fi - o2) +
          ' A' + n(br) + ' ' + n(br) + ' 0 0 1 ' + n(W - fi - o2) + ' ' + n(H - fi - o1) +
          ' H' + n(W - fi - o3) + '"/>' +
      '</g>';
  }

  // A first guess at the name's size from its length, so the banner paints at
  // roughly the right scale before anything is measured. fitName() corrects it
  // against the real glyphs once the webfont is up.
  function startSize(name) {
    var c = String(name || "").length;
    if (c > 24) return 50;
    if (c > 20) return 56;
    if (c > 16) return 60;
    return 64;
  }

  // The block beside the avatar on a laptop: university line, name, then the
  // department chip and class year.
  function wideText(d, L, c1, c3, year) {
    return '' +
      '<foreignObject class="fp-dc-fo" x="' + L.textX + '" y="' + L.textY + '" width="' + L.textW +
        '" height="' + L.textH + '">' +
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
      '</foreignObject>';
  }

  // The same block on a phone: centred in the strip above the avatar, and two
  // lines rather than three. The university/faculty kicker is the line that
  // goes — at this width it would paint at about 6px, and it is written out in
  // full in the About grid a thumb's width below the banner.
  function slimText(d, L, c1, c3, year) {
    return '' +
      '<foreignObject class="fp-dc-fo" x="' + L.textX + '" y="' + L.textY + '" width="' + L.textW +
        '" height="' + L.textH + '">' +
        '<div class="fp-dc-band" xmlns="http://www.w3.org/1999/xhtml">' +
          '<div class="fp-dc-band-name">' + esc(d.name || "") + '</div>' +
          ((d.deptShort || year)
            ? '<div class="fp-dc-band-meta">' +
                (d.deptShort ? '<span class="fp-dc-band-chip" style="color:' + c3 + ';border-color:' + rgba(c1, 0.55) +
                  ';background:' + rgba(c1, 0.12) + '">' + esc(d.deptShort) + '</span>' : "") +
                (d.deptShort && year ? '<span class="fp-dc-band-dot" style="background:' + rgba(c1, 0.8) + '"></span>' : "") +
                (year ? '<span class="fp-dc-band-year" style="color:' + c3 + '">' + year + '</span>' : "") +
              '</div>'
            : "") +
        '</div>' +
      '</foreignObject>';
  }

  function svgFor(d, L) {
    var key = String(d.key || d.name || "");
    var seed = hashOf(key);
    var fam = FAMILIES[Object.prototype.hasOwnProperty.call(PINNED_FAMILY, key)
      ? PINNED_FAMILY[key] % FAMILIES.length
      : seed % FAMILIES.length];
    var c1 = fam[0], c2 = fam[1], c3 = fam[2];
    var rnd = rngOf(seed);
    // Namespaced per student AND per shape: two banners on one page must not
    // share a <defs>, and neither must the two layouts across a re-render.
    var id = "dc" + seed.toString(36) + L.id;
    var W = L.W, H = L.H;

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
          '<pattern id="' + id + 'p" width="' + n(H * 0.129) + '" height="' + n(H * 0.129) +
            '" patternUnits="userSpaceOnUse">' +
            '<path d="M ' + n(H * 0.129) + ' 0 L 0 0 0 ' + n(H * 0.129) + '" fill="none" stroke="' +
              rgba(c3, 0.05) + '" stroke-width="1"/>' +
          '</pattern>' +
        '</defs>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'b)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'h)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'g)"/>' +
        '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'p)"/>' +
        traces(rnd, c3, L) +
        frame(L, c1, c3) +
        (mono ? '<text class="fp-dc-mono" x="' + L.mono.x + '" y="' + L.mono.y +
          '" style="font-size:' + L.mono.size + 'px" fill="none" stroke="' + rgba(c3, 0.30) +
          '" stroke-width="' + n(2.5 * (H / 280)) + '">' + esc(mono) + '</text>' : "") +
        (L === SLIM ? slimText(d, L, c1, c3, year) : wideText(d, L, c1, c3, year)) +
      '</svg>';
  }

  /* — fitting the name ——————————————————————————————————————————————
     startSize() guesses from the character count; this is the correction, and
     it runs twice on purpose. The first pass sizes against whatever font is
     up (PoetsenOne is `font-display: swap`, so the first paint can be a
     fallback with different metrics); the second re-runs once the real face
     has loaded, always from the guess rather than from the shrunk value, so a
     narrower fallback can't leave the name permanently too small. */
  function fitName(svg, L) {
    var el = svg && svg.querySelector(".fp-dc-name, .fp-dc-band-name");
    if (!el) return;

    var pass = function () {
      // Detached or replaced by a newer render — nothing to measure against.
      if (!el.isConnected) return;
      var size = parseFloat(el.dataset.dcStart || "") ||
        parseFloat(getComputedStyle(el).fontSize) || 64;
      el.dataset.dcStart = size;
      el.style.fontSize = size + "px";
      var guard = 0;
      while (el.scrollWidth > L.textW && size > L.minName && guard++ < 40) {
        size -= 2;
        el.style.fontSize = size + "px";
      }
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
    el._dcData = null;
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

    var L = layoutFor();
    // Re-entrancy, not idempotence for its own sake: opening one profile paints
    // it three times in the first second (cached shard, auth, live payload), and
    // rebuilding the banner on each would re-seed the circuit and re-run the fit.
    // The shape is part of the signature, so crossing the breakpoint redraws.
    var sig = [L.id, data.key, data.name, data.deptShort, data.deptFull, data.year].join("␟");
    el._dcData = data;
    if (el.dataset.dcSig === sig && el.querySelector(":scope > .fp-dc")) return true;

    var old = el.querySelector(":scope > .fp-dc");
    if (old) old.remove();
    // First child, so anything the editor appends later (the camera button, its
    // file input) still paints over the banner.
    el.insertAdjacentHTML("afterbegin", svgFor(data, L));
    el.dataset.dcSig = sig;
    el.classList.add("has-default-cover");
    fitName(el.querySelector(":scope > .fp-dc"), L);
    return true;
  };

  // Rotating a phone, or dragging a desktop window narrow, crosses the
  // breakpoint — and the two layouts are different viewBoxes, so the one on
  // screen cannot simply reflow into the other. Redraw whatever is mounted.
  if (window.matchMedia) {
    var mq = window.matchMedia(PHONE_MQ);
    var onChange = function () {
      var els = document.querySelectorAll(".has-default-cover");
      for (var i = 0; i < els.length; i++) {
        if (els[i]._dcData) window.renderDefaultCover(els[i], els[i]._dcData);
      }
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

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
