/* ============================================================================
 * Image cropper — choose which part of a picked photo actually gets uploaded.
 *
 * Why this exists: the cover banner and the avatar are displayed at a FIXED
 * shape (a 4:1 LinkedIn-style banner, a 1:1 circle). Until now whatever the
 * camera or the designer produced was uploaded untouched and CSS
 * `background-size: cover` silently decided what survived — a centre crop that
 * beheads people and slices the top line off a designed banner. The crop now
 * happens here, in front of the user, and the uploaded file IS the crop: what
 * the frame shows is what the profile shows.
 *
 * Loaded as a CLASSIC script on purpose. script.js is classic and portal.js is
 * an ES module, and both flows pick images; a window global is the one thing
 * both can reach without restructuring either.
 *
 * Public API
 *   window.cropImageForUpload(file, kind)  -> Promise<File|null>
 *       kind is "cover" or "avatar". Resolves null ONLY when the user cancels
 *       (callers must then keep the previous image). If anything goes wrong
 *       internally it resolves the ORIGINAL file rather than blocking an
 *       upload — a missing crop UI is a worse outcome than an uncropped photo.
 *   window.openImageCropper(file, options) -> Promise<File|null>
 *       The same modal with the preset overridable (aspect, outWidth, round…).
 *       Rejects on a decode failure; cropImageForUpload is the safe wrapper.
 * ========================================================================== */
(function () {
  "use strict";

  var MAX_ZOOM = 5;

  // Output sizes match what the upload pipeline compresses to anyway
  // (portal.js compressImage: 1600px for a cover, 800px for an avatar), so the
  // crop never becomes the step that loses resolution.
  var PRESETS = {
    cover: {
      // The shape .fp-cover renders — LinkedIn's DISPLAYED banner (a shallow
      // ~1128 x 200 strip), not the 4:1 its upload page asks for. Framing at the
      // displayed shape is the whole point: whatever is inside this frame is
      // what the profile shows, with no second crop on the way there.
      aspect: 1584 / 280,
      outWidth: 1584,
      round: false,
      title: "Position your cover photo",
      recommended: "1584 × 280",
      frameMaxWidth: "",
    },
    avatar: {
      aspect: 1,
      outWidth: 800,
      round: true,
      title: "Position your profile photo",
      recommended: "800 × 800",
      frameMaxWidth: "300px",
    },
  };

  /* — Decode the picked file into an <img> ——————————————————————————————
     An <img> (not createImageBitmap) because `image-orientation: from-image`
     is the browser default for it: a portrait phone photo carrying an EXIF
     rotation is measured, dragged, and drawn to the canvas the same way up. */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        if (!img.naturalWidth || !img.naturalHeight) {
          URL.revokeObjectURL(url);
          reject(new Error("This file could not be read as an image."));
          return;
        }
        img._objectUrl = url;
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("This file could not be read as an image."));
      };
      img.src = url;
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* — Encode the cropped canvas ——————————————————————————————————————
     WebP first (every browser that runs this site encodes it, and it is what
     the upload pipeline converts to anyway); JPEG is the fallback so an old
     browser still gets a valid file instead of a null blob. */
  function canvasToFile(canvas, baseName) {
    return new Promise(function (resolve, reject) {
      var finish = function (blob, ext, type) {
        if (!blob) {
          reject(new Error("This browser could not encode the cropped image."));
          return;
        }
        var name = String(baseName || "photo").replace(/\.[^/.]+$/, "") + ext;
        resolve(new File([blob], name, { type: type, lastModified: Date.now() }));
      };
      canvas.toBlob(function (blob) {
        if (blob && blob.type === "image/webp") return finish(blob, ".webp", "image/webp");
        canvas.toBlob(function (jpeg) { finish(jpeg, ".jpg", "image/jpeg"); }, "image/jpeg", 0.92);
      }, "image/webp", 0.92);
    });
  }

  function runModal(file, img, cfg) {
    return new Promise(function (resolve, reject) {
      var nw = img.naturalWidth;
      var nh = img.naturalHeight;

      /* ── Markup ──────────────────────────────────────────────────────── */
      var overlay = el("div", "ic-overlay");
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", cfg.title);

      var panel = el("div", "ic-panel");
      var head = el("div", "ic-head");
      head.appendChild(el("h3", "ic-title", cfg.title));
      head.appendChild(el("p", "ic-sub", "Drag the image to choose the part that gets used. Zoom in for a tighter crop."));
      panel.appendChild(head);

      var frame = el("div", "ic-frame" + (cfg.round ? " ic-round" : ""));
      frame.style.aspectRatio = String(cfg.aspect);
      if (cfg.frameMaxWidth) frame.style.maxWidth = cfg.frameMaxWidth;
      var view = el("img", "ic-img");
      view.alt = "";
      view.draggable = false;
      view.src = img.src;
      frame.appendChild(view);
      frame.appendChild(el("div", "ic-thirds"));
      var stage = el("div", "ic-stage");
      stage.appendChild(frame);
      panel.appendChild(stage);

      var controls = el("div", "ic-controls");
      var zoomOut = el("button", "ic-zbtn", "−");
      zoomOut.type = "button";
      zoomOut.setAttribute("aria-label", "Zoom out");
      var slider = document.createElement("input");
      slider.type = "range";
      slider.className = "ic-zoom";
      slider.min = "1";
      slider.max = String(MAX_ZOOM);
      slider.step = "0.01";
      slider.value = "1";
      slider.setAttribute("aria-label", "Zoom");
      var zoomIn = el("button", "ic-zbtn", "+");
      zoomIn.type = "button";
      zoomIn.setAttribute("aria-label", "Zoom in");
      var reset = el("button", "ic-reset", "Reset");
      reset.type = "button";
      controls.appendChild(zoomOut);
      controls.appendChild(slider);
      controls.appendChild(zoomIn);
      controls.appendChild(reset);
      panel.appendChild(controls);

      var note = el("p", "ic-note");
      panel.appendChild(note);

      var actions = el("div", "ic-actions");
      var cancelBtn = el("button", "btn-secondary ic-cancel", "Cancel");
      cancelBtn.type = "button";
      var applyBtn = el("button", "btn-primary ic-apply", "Apply crop");
      applyBtn.type = "button";
      actions.appendChild(cancelBtn);
      actions.appendChild(applyBtn);
      panel.appendChild(actions);

      overlay.appendChild(panel);
      document.body.appendChild(overlay);

      /* ── Geometry ────────────────────────────────────────────────────────
         zoom 1 = the image exactly covers the frame (no letterbox is ever
         reachable); tx/ty are the image centre's offset from the frame centre
         in CSS pixels, clamped so a gap can never open at an edge. */
      var zoom = 1;
      var tx = 0;
      var ty = 0;
      var frameW = 0;
      var frameH = 0;
      var baseScale = 1;

      function measure() {
        var rect = frame.getBoundingClientRect();
        frameW = rect.width;
        frameH = rect.height;
        baseScale = Math.max(frameW / nw, frameH / nh);
      }
      function scale() { return baseScale * zoom; }
      function clamp() {
        var s = scale();
        var maxX = Math.max(0, (nw * s - frameW) / 2);
        var maxY = Math.max(0, (nh * s - frameH) / 2);
        tx = Math.min(maxX, Math.max(-maxX, tx));
        ty = Math.min(maxY, Math.max(-maxY, ty));
      }
      function paint() {
        var s = scale();
        view.style.width = nw * s + "px";
        view.style.height = nh * s + "px";
        view.style.transform = "translate(calc(-50% + " + tx + "px), calc(-50% + " + ty + "px))";
      }
      function relayout() {
        var prev = frameW;
        measure();
        // Keep the framed subject put across a resize / rotation: the offsets
        // are in CSS pixels, so they have to move with the frame's width.
        if (prev > 0 && frameW > 0 && prev !== frameW) {
          tx *= frameW / prev;
          ty *= frameW / prev;
        }
        clamp();
        paint();
      }

      // Warn (don't block) when the source cannot fill the target crop without
      // being blown up — a 600px-wide banner stretched to 1584 looks soft, and
      // the user is the one who can decide to pick a better file.
      var minSourceW = cfg.outWidth;
      var minSourceH = Math.round(cfg.outWidth / cfg.aspect);
      if (nw < minSourceW || nh < minSourceH) {
        note.textContent = "Heads up: this image is " + nw + " × " + nh + ", smaller than the recommended " +
          cfg.recommended + ", so it may look soft.";
        note.classList.add("is-warn");
      } else {
        note.textContent = "Recommended size: " + cfg.recommended + ".";
      }

      /* ── Zooming ─────────────────────────────────────────────────────── */
      // Zoom about a point (frame-centre-relative) so the thing under the
      // cursor / pinch stays under it instead of sliding away.
      function zoomTo(next, fx, fy) {
        next = Math.min(MAX_ZOOM, Math.max(1, next));
        if (next === zoom) return;
        var before = scale();
        zoom = next;
        var after = scale();
        if (fx != null) {
          tx = fx - (fx - tx) * (after / before);
          ty = fy - (fy - ty) * (after / before);
        } else {
          tx *= after / before;
          ty *= after / before;
        }
        slider.value = String(zoom);
        clamp();
        paint();
      }

      slider.addEventListener("input", function () { zoomTo(parseFloat(slider.value), null, null); });
      zoomIn.addEventListener("click", function () { zoomTo(zoom + 0.25, null, null); });
      zoomOut.addEventListener("click", function () { zoomTo(zoom - 0.25, null, null); });
      reset.addEventListener("click", function () {
        zoom = 1; tx = 0; ty = 0; slider.value = "1"; clamp(); paint();
      });

      frame.addEventListener("wheel", function (e) {
        e.preventDefault();
        var rect = frame.getBoundingClientRect();
        var fx = e.clientX - rect.left - rect.width / 2;
        var fy = e.clientY - rect.top - rect.height / 2;
        zoomTo(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), fx, fy);
      }, { passive: false });

      /* ── Dragging + pinch ─────────────────────────────────────────────── */
      var pointers = new Map();
      var dragFrom = null;   // { x, y, tx, ty }
      var pinchFrom = null;  // { dist, zoom }

      function pointerList() { return Array.from(pointers.values()); }

      frame.addEventListener("pointerdown", function (e) {
        frame.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        frame.classList.add("is-dragging");
        if (pointers.size === 1) {
          dragFrom = { x: e.clientX, y: e.clientY, tx: tx, ty: ty };
        } else if (pointers.size === 2) {
          var p = pointerList();
          pinchFrom = { dist: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1, zoom: zoom };
          dragFrom = null;
        }
        e.preventDefault();
      });

      frame.addEventListener("pointermove", function (e) {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size >= 2 && pinchFrom) {
          var p = pointerList();
          var dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
          var rect = frame.getBoundingClientRect();
          var midX = (p[0].x + p[1].x) / 2 - rect.left - rect.width / 2;
          var midY = (p[0].y + p[1].y) / 2 - rect.top - rect.height / 2;
          zoomTo(pinchFrom.zoom * (dist / pinchFrom.dist), midX, midY);
          return;
        }
        if (!dragFrom) return;
        tx = dragFrom.tx + (e.clientX - dragFrom.x);
        ty = dragFrom.ty + (e.clientY - dragFrom.y);
        clamp();
        paint();
      });

      function endPointer(e) {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinchFrom = null;
        if (pointers.size === 1) {
          var p = pointerList()[0];
          dragFrom = { x: p.x, y: p.y, tx: tx, ty: ty };
        }
        if (pointers.size === 0) {
          dragFrom = null;
          frame.classList.remove("is-dragging");
        }
      }
      frame.addEventListener("pointerup", endPointer);
      frame.addEventListener("pointercancel", endPointer);

      // Arrow keys nudge, so the crop is reachable without a mouse.
      frame.tabIndex = 0;
      frame.addEventListener("keydown", function (e) {
        var step = e.shiftKey ? 20 : 6;
        if (e.key === "ArrowLeft") tx -= step;
        else if (e.key === "ArrowRight") tx += step;
        else if (e.key === "ArrowUp") ty -= step;
        else if (e.key === "ArrowDown") ty += step;
        else if (e.key === "+" || e.key === "=") zoomTo(zoom + 0.2, null, null);
        else if (e.key === "-" || e.key === "_") zoomTo(zoom - 0.2, null, null);
        else return;
        e.preventDefault();
        clamp();
        paint();
      });

      /* ── Close / result ──────────────────────────────────────────────── */
      var previousFocus = document.activeElement;
      var previousOverflow = document.body.style.overflow;
      var settled = false;

      function teardown() {
        window.removeEventListener("resize", relayout);
        document.removeEventListener("keydown", onKeydown, true);
        overlay.classList.remove("is-open");
        document.body.style.overflow = previousOverflow;
        // Let the close transition finish before the node (and the object URL
        // the <img> is still painting from) goes away.
        setTimeout(function () {
          if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
          if (img._objectUrl) URL.revokeObjectURL(img._objectUrl);
        }, 200);
        if (previousFocus && previousFocus.focus) { try { previousFocus.focus(); } catch (_) {} }
      }

      function settle(value) {
        if (settled) return;
        settled = true;
        teardown();
        resolve(value);
      }

      function onKeydown(e) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); settle(null); return; }
        if (e.key !== "Tab") return;
        // Keep Tab inside the dialog — behind it sits a whole editable profile.
        var focusables = panel.querySelectorAll("button, input, [tabindex]:not([tabindex='-1'])");
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }

      cancelBtn.addEventListener("click", function () { settle(null); });
      overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) settle(null); });
      document.addEventListener("keydown", onKeydown, true);
      window.addEventListener("resize", relayout);

      applyBtn.addEventListener("click", function () {
        measure();
        var s = scale();
        // The visible frame, expressed in the source image's own pixels.
        var sw = frameW / s;
        var sh = frameH / s;
        var sx = nw / 2 - (frameW / 2 + tx) / s;
        var sy = nh / 2 - (frameH / 2 + ty) / s;
        sx = Math.max(0, Math.min(nw - sw, sx));
        sy = Math.max(0, Math.min(nh - sh, sy));

        // Never upscale past the source: a 900px-wide crop stays 900px rather
        // than being stretched to 1584 and shipping blur as extra bytes.
        var outW = Math.max(320, Math.min(cfg.outWidth, Math.round(sw)));
        var outH = Math.max(1, Math.round(outW / cfg.aspect));
        var canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        var ctx = canvas.getContext("2d");
        if (!ctx) { settle(file); return; }
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

        applyBtn.disabled = true;
        applyBtn.textContent = "Working…";
        canvasToFile(canvas, file.name).then(function (cropped) {
          settle(cropped);
        }).catch(function (err) {
          applyBtn.disabled = false;
          applyBtn.textContent = "Apply crop";
          note.textContent = err.message || "Could not process this image.";
          note.classList.add("is-warn");
        });
      });

      /* ── Go ──────────────────────────────────────────────────────────── */
      document.body.style.overflow = "hidden";
      measure();
      paint();
      requestAnimationFrame(function () {
        overlay.classList.add("is-open");
        relayout();     // the frame's real size only exists after layout runs
        applyBtn.focus();
      });

      // A dialog that fails to build is worse than no dialog: hand the caller
      // an explicit rejection so it can fall back to the untouched file.
      if (!frame.getBoundingClientRect) { settled = true; teardown(); reject(new Error("Cropper unavailable")); }
    });
  }

  function openImageCropper(file, options) {
    options = options || {};
    var preset = PRESETS[options.kind] || PRESETS.cover;
    var cfg = Object.assign({}, preset, options);
    return loadImage(file).then(function (img) { return runModal(file, img, cfg); });
  }

  function cropImageForUpload(file, kind) {
    if (!file || !window.Promise) return Promise.resolve(file);
    return openImageCropper(file, { kind: kind }).catch(function (err) {
      // Decode/encode trouble must not cost the user their upload — send the
      // original and let the server-side pipeline deal with it as before.
      console.warn("[cropper] falling back to the original file:", err);
      return file;
    });
  }

  window.openImageCropper = openImageCropper;
  window.cropImageForUpload = cropImageForUpload;
  window.IMAGE_CROP_PRESETS = PRESETS;
})();
