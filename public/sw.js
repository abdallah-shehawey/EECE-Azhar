/* ============================================================================
 * EECE Class of 2026 — Service Worker
 *
 * Strategy: ALWAYS-FRESH (network-first).
 *   Every visit fetches the latest files from the network, so any deploy is
 *   seen by everyone the moment they open the site — no stale CSS/JS.
 *   The cache is only an OFFLINE fallback (and a fast first-load shell).
 *
 *   • Same-origin HTML + static (css/js/woff2/img) → network-first,
 *     fall back to cache only when the network is unavailable.
 *   • Cross-origin (Firebase / Cloudflare R2) → bypassed (network only).
 *
 * skipWaiting + clients.claim mean a new version takes over immediately, so
 * one reload is enough to move every visitor onto the newest build.
 *
 * Bump CACHE_VERSION on any deploy you want to wipe the offline cache entirely.
 * ========================================================================== */

// v6: thesis-upload.js joins the shell. index.html loads it unconditionally, so
// leaving it out meant an offline visitor got a page whose script 404s — the
// callers degrade quietly (no book rows at all), which is the worst kind of
// missing: it looks like the feature was never there.
// v7: the documents rows became book + proposal/presentation. A cached v6
// thesis-upload.js next to a fresh style.css draws the old two rows with the
// new chooser's CSS and no way to reach it.
// v8: /api/upload stopped accepting a caller-chosen object key. A cached v7
// script.js/portal.js still sends one and then saves ITS OWN guess onto the
// student record, so the card would point at a key the server never wrote —
// a broken photo that survives until the next save. The old bundles must go.
// v9: image-cropper.js joined the shell, and script.js/portal.js now REQUIRE it
// (every picked photo is cropped to the profile's own aspect before upload).
// A cached v8 pair next to a fresh index.html would keep uploading uncropped
// files into the new 4:1 banner — the exact letterboxing this replaced.
// v10: profiles gained an @handle line (index.html markup + style.css), and
// the student quick card's x moved onto the card corner. A cached v9
// index.html has no #fpHandle for the fresh script.js to write into, so the
// handle silently never appears for anyone still on the old shell.
// v11: the handle became a copy-the-link button (#fpHandleBtn inside
// #fpHandle), so a cached v10 index.html has nothing for the fresh script.js
// to bind — the line renders but tapping it does nothing.
// v12: /profile/<id> that names nobody now renders a 404 panel (#fpMissing).
// A cached v11 index.html has no such element, so the fresh script.js falls
// back to a toast — the one case where the old shell degrades quietly rather
// than breaking, but the whole point of the change is that it must be seen.
// v13: the six mode sections lost their inline `style="display:none"` — they are
// hidden by style.css now, so boot.js can unhide the one the URL asks for before
// script.js has parsed. A fresh index.html next to a cached v12 style.css has
// nothing hiding them at all: home, the yearbook, projects, the submit form, the
// admin panel and a profile shell would all paint at once until script.js ran.
// (The reverse pairing is harmless — a cached v12 index.html still carries the
// inline attribute and simply never gets the early section.)
// v14: auth-boot.js now owns the account-menu paint helpers and the session
// snapshot, and portal.js destructures them off window.__authUI at module
// evaluation. A cached v13 index.html has no <script src="auth-boot.js">, so a
// fresh portal.js would destructure `undefined` and throw before its first
// line — killing sign-in, the account menu and every portal page at once. This
// pairing MUST be wiped, not degraded.
// v15: the signed-in state is now declared in <head> — boot.js stamps
// <html data-auth/data-hasprofile/data-admin> + --chip-photo, and style.css is
// what turns those into the account photo on the chip, the right home CTA label
// (two spans in index.html, one shown) and the admin's menu items (whose inline
// display:none had to go, since nothing can outrank it). All four files have to
// move together: a cached v14 style.css beside a fresh index.html would show
// BOTH CTA labels and every admin item to everyone.
// v16: the account chip gained two labels in index.html (.chip-name and
// .chip-signin) and style.css now HIDES the avatar and chevron when
// <html data-auth> isn't "in". A cached v15 index.html has neither span, so a
// fresh style.css beside it hides the only three things the chip contains and
// leaves a signed-out visitor with an empty pill and no way to sign in. This
// pairing must be wiped, not degraded. (The grids' thumbnail URLs ride along:
// a cached v15 script.js just requests full-size photos, which is slower but
// not broken.)
// v17: the profile banner is now DRAWN by public/default-cover.js, and cover
// uploads are gone (the picker is off index.html, the styles that dressed it
// off style.css). Two pairings force the wipe. A cached v16 index.html has no
// <script src="default-cover.js"> — script.js guards the call, so the banner
// simply never arrives, and the skeleton it left behind shimmers for as long as
// the profile is open. And a cached v16 script.js beside a fresh index.html
// looks for #coverInput, which no longer exists. The new file is precached
// below so the offline shell can draw a banner at all.
// v18: the phone profile banner is a DIFFERENT DRAWING now, not the laptop one
// scaled down — default-cover.js renders a 540 x 180 viewBox below 600px, and
// style.css both sizes that layout's type (.fp-dc-band*) and gives .fp-cover the
// 3:1 box it has to be drawn into. The two files must move together: a cached
// v17 style.css beside a fresh default-cover.js pins the band back to 92px and
// leaves the new text block unstyled, which is a worse banner than either
// version on its own.
// v19: the icon set was redrawn (scripts/make-icons.py). No pairing breaks
// here — a stale icon is only ever wrong, never broken — but the precached
// favicon/PWA icons are exactly the files an installed app keeps showing until
// the cache is dropped, which is the one thing a bump can fix.
const CACHE_VERSION = "eece-v19";
const CACHE_NAME = `eece-cache-${CACHE_VERSION}`;

// App shell precached on install so the very first offline load still works.
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./style.css",
  "./mobile_perf.css",
  // Blocking <head> script — an offline load without it paints at the wrong
  // root font size on a phone with large system text.
  "./font-guard.js",
  // The other blocking <head> script: it decides which section is on screen for
  // the first second of a load, so an offline visitor without it stares at a
  // navbar over nothing until script.js finishes parsing.
  "./boot.js",
  // Paints the restored session before script.js renders anything, and portal.js
  // reads its helpers off window.__authUI — without it the page loads signed out
  // and the auth module throws on evaluation.
  "./auth-boot.js",
  "./script.js",
  "./portal.js",
  // Draws the profile banner. Not optional decoration: it IS the cover for
  // every student, so without it a profile opens on a shimmering placeholder
  // that never resolves.
  "./default-cover.js",
  "./thesis-upload.js",
  "./image-cropper.js",
  "./vendor/purify.min.js",
  "./manifest.webmanifest",
  "./font/PoetsenOne-Regular.woff2",
  "./icons/logo-faculty.webp",
  "./icons/logo-university.webp",
  "./icons/favicon.ico",
  "./icons/favicon.svg",
  "./icons/websiteicon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

// ── Install: precache the shell, then take over immediately ──
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // add() each URL separately: addAll() is atomic, so one 404 in the list
      // would throw away the whole precache — and the old trailing .catch then
      // swallowed skipWaiting() with it, leaving the previous SW in control.
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: drop old caches, claim open pages ──
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("eece-cache-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only GET is cacheable; everything else goes straight to the network.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cross-origin (Firebase Realtime DB, Cloudflare R2 photos, Google Fonts…)
  // is never intercepted — those must always hit the network for fresh data.
  if (url.origin !== self.location.origin) return;

  // ── Card thumbnails: cache-first, and no revalidation ──
  //
  // `/_next/image?url=…&w=…&q=…` is a pure function of its query string, and
  // every bucket object it can name is immutable (the cropper writes a fresh
  // photo-<uuid> key on every re-crop, it never overwrites one). So a hit here
  // can be answered from the cache without asking the network first — which is
  // the difference between a yearbook that paints its faces instantly on a
  // second visit and one that re-fetches thirty thumbnails over mobile data
  // before it can. The network-first rule below stays exactly as it was for
  // everything else: a deploy is still seen immediately.
  if (url.pathname === "/_next/image") {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response && response.status === 200 && response.type === "basic") {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  const isNavigation =
    request.mode === "navigate" || request.destination === "document";

  // Network-first: always try the live network, fall back to cache offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        // Refresh the cached copy whenever the network succeeds.
        if (response && response.status === 200 && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(isNavigation ? "./index.html" : request, copy);
          });
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request)
          .then((hit) => hit || (isNavigation ? caches.match("./index.html") : undefined))
      )
  );
});
