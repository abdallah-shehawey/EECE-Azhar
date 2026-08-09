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
