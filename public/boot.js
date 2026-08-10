/**
 * Show the section the URL is asking for, before script.js exists.
 *
 * script.js is ~350KB, and until it has parsed and run its DOMContentLoaded
 * handler, nothing decides which section is visible — so a reload of /yearbook
 * spent its first three quarters of a second (nearly a second on a phone) as a
 * navbar over an empty page, and then the whole view appeared at once. The
 * loading skeletons were sitting in the markup that entire time, hidden.
 *
 * This runs from <head>, before <body> is parsed, so it cannot touch elements —
 * it puts a class on <html> and lets the stylesheet do the rest (see "Route
 * bootstrap" in style.css). script.js then sets `display` inline on every
 * section, which outranks a stylesheet, so it takes over cleanly without this
 * having to be undone.
 *
 * Only the three sections that need nothing but their own markup. /profile/…
 * and /project/… need a record that doesn't exist yet; /admin needs an auth
 * check that hasn't run; and /submit is a portal page, which script.js dresses
 * by putting `portal-active` on <body> — showing it from here would mean a
 * second of the form sitting under the site's normal navigation before the
 * class lands, which is a worse first paint than the blank one it replaces.
 */
(function () {
  var ROUTES = {
    "": "home",
    yearbook: "yearbook",
    projects: "projects",
  };
  try {
    var seg = location.pathname.replace(/^\/+|\/+$/g, "").split("/")[0].toLowerCase();
    var route = ROUTES[seg];
    if (route) document.documentElement.classList.add("route-" + route);
  } catch (_) {
    /* A bad URL just means script.js decides, exactly as before. */
  }
})();

/**
 * ── The session, decided before <body> exists ──
 *
 * auth-boot.js paints the restored session, but it sits at the end of <body>:
 * the parser has to get through the whole document and three other blocking
 * scripts to reach it, and the navbar is at the TOP of that document. Chrome
 * will happily paint a header it has already parsed while it is still fetching
 * a later script — which is why the signed-out flash was INTERMITTENT rather
 * than constant: it depended on whether a paint landed in that window. Twelve
 * fast reloads in a row showed it on six of them.
 *
 * Nothing that runs from <body> can close that gap. So the *visible* part of
 * the session is decided here, in <head>, before a single body element has been
 * parsed — as attributes on <html> that the stylesheet keys on (see "Signed-in
 * bootstrap" in style.css), plus the account photo as a CSS variable. There is
 * no element to touch and no frame in which the wrong thing can be on screen.
 *
 * This only mirrors the snapshot; auth-boot.js and portal.js still own the real
 * paint and the correction. Anything added here must stay CSS-shaped — no
 * getElementById, the elements genuinely do not exist yet.
 */
(function () {
  var hint = null;
  try { hint = JSON.parse(localStorage.getItem("eece-auth-hint") || "null"); } catch (_) {}
  if (!hint || !hint.signedIn) return;
  var root = document.documentElement;
  try {
    root.dataset.auth = "in";
    root.dataset.hasprofile = hint.hasProfile ? "1" : "0";
    if (hint.isAdmin) root.dataset.admin = "1";
    // The identity script.js reads while it renders. Set here rather than in
    // auth-boot.js only because earlier is strictly better; auth-boot.js repeats
    // it, and both run before script.js.
    window.__authHint = hint;
    window.__myUid = hint.uid || null;
    window.__isAdmin = !!hint.isAdmin;
    window.__myProjectId = hint.projectId || null;
    window.__myStudentKey = hint.studentKey || null;
    window.__myHandle = hint.handle || null;
    window.__authProvisional = true;
    /* The chip's photo, as a background — an <img> would need an element that
       does not exist yet, and a background can be declared before the thing it
       paints. Only https and data URLs, and no character that could end the
       url() and start another declaration: this string went through
       localStorage, so it is treated as untrusted input even though we wrote
       it. */
    var photo = String(hint.photo || "");
    var decls = "";
    if (/^(https:\/\/|data:image\/)/.test(photo) && !/["'()\\\s]/.test(photo)) {
      decls += '--chip-photo:url("' + photo + '");';
      root.classList.add("chip-photo");
    }
    /* The name beside the photo on wide screens: the WHOLE Google account name
       (owner's call), not just the first word. A CSS `content` string, for the
       same reason the photo is a background — <head> has no chip element to
       write into. Quotes/backslashes are stripped rather than escaped, since
       this string came back out of localStorage and is treated as untrusted.
       The cap is a sanity bound on a pathological display name; the visible
       width is CSS's job (.chip-name ellipsises). */
    var who = String(hint.name || "").trim().replace(/\s+/g, " ");
    who = who.replace(/["'\\\r\n]/g, "").slice(0, 60);
    if (who) decls += '--chip-name:"' + who + '";';
    if (decls) {
      var style = document.createElement("style");
      style.id = "authChipPhoto";
      style.textContent = ":root{" + decls + "}";
      document.head.appendChild(style);
    }
  } catch (_) {
    /* Storage denied or a malformed snapshot: the page simply resolves the
       session the slow way, exactly as it did before any of this existed. */
  }
})();
