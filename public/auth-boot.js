/**
 * Restore the signed-in session on the FIRST frame, not when Firebase answers.
 *
 * The site used to spend a visible moment on every reload looking signed out —
 * your own profile opened as a stranger's (no Edit), and the home button read
 * "Create your profile" under someone who has had a profile for months. The
 * cause is not the session itself, which never expired: it is WHEN the answer
 * arrives. portal.js is an ES module that imports three bundles from
 * www.gstatic.com, and a module body cannot start running until every one of
 * its imports has been fetched and evaluated. Only then does Firebase read the
 * session out of IndexedDB, and if the stored ID token has aged out it also
 * refreshes it over the network before onAuthStateChanged fires.
 *
 * That is why the optimistic paint could not live inside portal.js: the cached
 * hint it reads was itself gated behind the exact round-trip it exists to hide.
 * So it lives here instead — a classic script, loaded before script.js, which
 * runs the instant the parser reaches it, with no network in front of it.
 *
 * It sets the identity globals script.js reads WHILE it renders (window.__myUid
 * and friends), paints the account menu and the home CTA, and marks the state
 * provisional. Firebase corrects it a moment later. The guess can only be wrong
 * when the session ended in another tab or was revoked, and every write is still
 * checked by Firestore rules and the API routes — a stale guess costs a rejected
 * request, never a wrong write.
 *
 * The snapshot lives in localStorage under "eece-auth-hint" and is written by
 * portal.js's updateAuthUI on every RESOLVED state (deleted on sign-out). Any
 * field added to that write must be consumed here too, or the menu paints half
 * an account and corrects itself a beat later — that visible correction is the
 * whole bug class this file exists to remove.
 */
(function () {
  var KEY = "eece-auth-hint";
  function $(id) { return document.getElementById(id); }
  function setText(id, t) { var el = $(id); if (el) el.textContent = t; }
  function show(el, on) { if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", ""); }

  /**
   * Show either the photo or the generic person glyph in the dropdown's avatar
   * circle. Both nodes stay in the DOM and we only toggle which is visible, so
   * the circle never collapses while an image loads — and a photo that fails
   * (Google's CDN 403s on some accounts) falls back to the glyph rather than
   * leaving a broken image in the menu.
   *
   * Toggle it with the ATTRIBUTE, never `el.hidden = …`: `hidden` is an IDL
   * attribute of HTMLElement, and the fallback here is an <svg>. `svg.hidden =
   * true` therefore sets a plain JS expando and reflects nothing, so the glyph
   * stayed on screen next to the photo — the two of them squeezed side by side
   * inside a 38px circle, which is what made the signed-in avatar look broken.
   */
  function paintAvatar(imgId, fallbackId, url) {
    var img = $(imgId), fallback = $(fallbackId);
    if (!img || !fallback) return;
    if (url) {
      img.onerror = function () { show(img, false); show(fallback, true); };
      if (img.getAttribute("src") !== url) img.setAttribute("src", url); // don't re-fetch on every repaint
      show(img, true);
      show(fallback, false);
    } else {
      img.removeAttribute("src");   // not src="" — that re-requests the page itself
      show(img, false);
      show(fallback, true);
    }
  }

  /**
   * Paint an identity into the navbar chip AND the dropdown's header.
   *
   * The chip shows the account's own Google photo (owner's call, 2026-08-10).
   * That was deliberately not done while the photo could only arrive after
   * Firebase answered — a generic glyph turning into a face a second into every
   * load is worse than no face at all. It is safe now because this runs from
   * the snapshot before anything else paints, so the photo is simply there.
   */
  function paintAccount(a) {
    a = a || {};
    paintChipIdentity(a.photo || "", a.name || "");
    paintAvatar("menuAccountAvatar", "menuAccountFallback", a.photo || "");
    setText("menuAccountName", a.name || "Account");
    setText("menuAccountEmail", a.email || "");
    var chip = $("userChip");
    if (chip) chip.setAttribute("aria-label", a.name ? "Account: " + a.name : "Account");
  }

  /**
   * Switch the dropdown between "pending" / "out" / "in" (see style.css), and
   * mirror it onto <html> — that is the copy boot.js can set from <head>, and
   * leaving it saying "in" after a sign-out would keep the head-time rules
   * describing a session that has ended.
   */
  function setAuthMenuState(state) {
    if (state !== "pending") document.documentElement.dataset.auth = state;
    var menu = $("userMenu");
    if (menu) menu.dataset.auth = state;
  }

  /**
   * The one menu entry that changes wording with the account: "My profile" when
   * this user already has a card, "Create profile" when they don't — icon to
   * match (a plain person vs a person-with-plus).
   */
  function paintProfileEntry(hasProfile) {
    var label = document.querySelector("#menuSubmitBtn span");
    if (label) label.textContent = hasProfile ? "My profile" : "Create profile";
    var icon = $("menuSubmitIcon");
    if (icon) {
      icon.innerHTML = hasProfile
        ? '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
        : '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/>';
    }
  }

  /**
   * The home hero's primary button says the same thing as the menu entry. Both
   * labels are in the markup and this only picks one, via <html data-hasprofile>
   * — the same switch boot.js can throw from <head>, before the button exists.
   */
  function paintHomeCta(signedIn, hasProfile) {
    document.documentElement.dataset.hasprofile = (signedIn && hasProfile) ? "1" : "0";
  }

  /**
   * The chip's photo AND the name beside it. Both are CSS variables rather than
   * an <img> and a text node, so that boot.js can declare them from <head>
   * before the navbar is parsed; this is the same mechanism, used later, for
   * the confirmed values.
   *
   * They share one <style> element and one write. Writing them separately is
   * the obvious version and it is wrong: whichever function ran second would
   * replace the element's whole textContent and take the other one's variable
   * down with it — the photo would clear the name, or the name the photo.
   */
  function paintChipIdentity(url, name) {
    var root = document.documentElement;
    var decls = "";

    var photoOk = /^(https:\/\/|data:image\/)/.test(url || "") && !/["'()\\\s]/.test(url);
    if (photoOk) decls += '--chip-photo:url("' + url + '");';
    if (photoOk) root.classList.add("chip-photo");
    else root.classList.remove("chip-photo");

    // First word only, and the characters that could close the string or start
    // another declaration are dropped — see boot.js for why this is untrusted.
    var first = String(name || "").trim().split(/\s+/)[0] || "";
    first = first.replace(/["'\\\r\n]/g, "").slice(0, 18);
    if (first) decls += '--chip-name:"' + first + '";';

    var style = document.getElementById("authChipPhoto");
    if (!decls) {
      if (style) style.textContent = "";
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = "authChipPhoto";
      document.head.appendChild(style);
    }
    var css = ":root{" + decls + "}";
    if (style.textContent !== css) style.textContent = css;
  }

  /**
   * The admin's own options. They are `display:none` in the markup, so without
   * this the one account that has them watched them appear a second into every
   * reload — the most visible "the site is still thinking" tell there was.
   */
  var ADMIN_ITEMS = ["menuAdminBtn", "menuAdminAddBtn", "menuAdminEditBtn",
                     "menuAdminAddProjBtn", "menuAdminEditProjBtn"];
  function paintAdminItems(isAdmin) {
    // The attribute is what boot.js can set from <head>; the inline value is
    // explicit on BOTH branches so this always wins over the attribute, whatever
    // the snapshot guessed.
    document.documentElement.dataset.admin = isAdmin ? "1" : "0";
    ADMIN_ITEMS.forEach(function (id) {
      var el = $(id);
      if (el) el.style.display = isAdmin ? "flex" : "none";
    });
  }

  function readHint() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; }
  }
  function writeHint(hint) {
    try {
      if (hint) localStorage.setItem(KEY, JSON.stringify(hint));
      else localStorage.removeItem(KEY);
    } catch (_) { /* private mode / quota — the site just loses the head start */ }
  }

  /** Paint the last resolved session, before anything can contradict it. */
  function applySnapshot() {
    // boot.js already parsed it in <head>; re-read only if it didn't run.
    var hint = window.__authHint || readHint();
    if (hint && hint.signedIn) {
      /* The globals come FIRST. script.js runs next and decides the owner's
         "Edit profile" button, the project-edit controls and the admin controls
         from exactly these three values while it renders. Handing them over
         after that render is what made a refresh on your own profile open as a
         visitor's copy for a second. */
      window.__myUid = hint.uid || null;
      window.__isAdmin = !!hint.isAdmin;
      window.__myProjectId = hint.projectId || null;
      // Which card IS this account's own profile. The published shard carries no
      // uids, so ownerUid cannot be compared until Firestore has been read —
      // these two are how script.js recognises your own profile on the first
      // frame instead of a second later (see viewerOwnsStudent).
      window.__myStudentKey = hint.studentKey || null;
      window.__myHandle = hint.handle || null;
      window.__authProvisional = true; // cleared by portal.js once Firebase confirms
      paintAccount(hint);
      paintProfileEntry(!!hint.hasProfile);
      paintHomeCta(true, !!hint.hasProfile);
      paintAdminItems(!!hint.isAdmin);
      setAuthMenuState("in");
      document.body.classList.add("auth-ready", "is-authed");
    } else {
      /* No snapshot means the last RESOLVED state was signed out (it is written
         on every sign-in and deleted on sign-out), so offer sign-in straight
         away instead of spinning. body.auth-ready deliberately stays off: it
         also reveals the home page's signed-out line, and a browser whose
         localStorage was cleared while the Firebase session survived would
         flash that line at someone who turns out to be signed in. */
      setAuthMenuState("out");
      // Only ever clears what a snapshot put up; on a genuinely signed-out load
      // boot.js set none of it and these are already the defaults.
      paintHomeCta(false, false);
      paintAdminItems(false);
      paintChipIdentity("", "");
    }
    return hint;
  }

  // portal.js paints through these same functions, so the menu has exactly one
  // implementation and the optimistic version can never drift from the real one.
  window.__authUI = {
    paintAvatar: paintAvatar,
    paintAccount: paintAccount,
    setAuthMenuState: setAuthMenuState,
    paintProfileEntry: paintProfileEntry,
    paintHomeCta: paintHomeCta,
    paintAdminItems: paintAdminItems,
    readHint: readHint,
    writeHint: writeHint,
  };

  applySnapshot();
})();
