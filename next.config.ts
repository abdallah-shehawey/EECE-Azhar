import type { NextConfig } from "next";

/* ── Content-Security-Policy ───────────────────────────────────────────────
 *
 * This header was previously left out on purpose: index.html carried fourteen
 * inline `onclick=` attributes and one inline <script>, so any policy that let
 * the site work would have needed `script-src 'unsafe-inline'` — which permits
 * exactly the injected script a CSP exists to stop. Those handlers are now
 * `data-action` attributes wired from script.js, and the inline block is
 * public/font-guard.js, so a real policy is finally worth having.
 *
 * Every allowance below is something the running site actually needs:
 *   gstatic.com      — portal.js imports the Firebase SDK from it as an ESM module
 *   apis.google.com  — @firebase/auth injects <script src="apis.google.com/js/api.js">
 *                      (the gapi loader) the first time signInWithPopup or
 *                      signInWithRedirect runs; gapi.iframes is what carries the
 *                      cross-origin handshake with the auth domain's iframe.
 *                      Leaving it out did not degrade sign-in, it broke it: the
 *                      blocked <script> fires onerror, and @firebase/auth's
 *                      loadJS() turns any onerror into `auth/internal-error`
 *                      (dist/esm/index-*.js, _setExternalJSProvider). Both the
 *                      popup and the redirect fallback need it, so every route
 *                      into the account failed with the same opaque code.
 *   *.googleapis.com — Firestore, Identity Toolkit, and the token endpoint
 *   *.firebaseio.com — the legacy RTDB, still read during migration (+ its wss)
 *   *.r2.dev         — the public bucket: every photo, and the JSON shards the
 *                      grid renders itself from
 *   *.r2.cloudflarestorage.com
 *                    — the S3 API host, which is NOT the same host as *.r2.dev.
 *                      The book/proposal/presentation upload PUTs the PDF from
 *                      the browser straight to a presigned URL there (a fetch
 *                      through a serverless function dies at 4.5 MB, and books
 *                      are 10-60 MB). Leaving it out blocked the XHR before it
 *                      left the machine, and thesis-upload.js reports a blocked
 *                      XHR as "Network error during upload" — which sounds like
 *                      the student's wifi and is not.
 *   lh3.googleusercontent.com — the signed-in user's Google avatar
 *   firebaseapp.com  — the auth domain's iframe, used by the sign-in flow
 *   data:/blob:      — canvas compression and FileReader previews of a photo
 *                      the user just picked, before it is uploaded
 *
 * `style-src` keeps 'unsafe-inline': the markup has ~46 inline `style=`
 * attributes. That is a real weakening, but a style-only one, and it does not
 * undermine what `script-src` is doing here.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' https://www.gstatic.com https://apis.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.r2.dev https://lh3.googleusercontent.com",
  "font-src 'self'",
  [
    "connect-src 'self'",
    "https://*.googleapis.com",
    "https://*.firebaseio.com",
    "wss://*.firebaseio.com",
    "https://*.r2.dev",
    "https://*.r2.cloudflarestorage.com",
    "https://www.gstatic.com",
  ].join(" "),
  // The auth-domain iframe is the one that actually completes sign-in; gapi
  // hosts its RPC relay frame on apis.google.com, so both origins are framed.
  "frame-src https://eece-azhar-6f18d.firebaseapp.com https://accounts.google.com https://apis.google.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

// `next dev` compiles with eval-based source maps and a websocket for HMR, so
// the production policy would break the dev server rather than the site. The
// deployed policy is the one above; this is only what makes local work.
const DEV_CSP = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'").replace(
  "connect-src 'self'",
  "connect-src 'self' ws://localhost:* http://localhost:* http://127.0.0.1:*"
);

const nextConfig: NextConfig = {
  // firebase-admin is already on Next's built-in external-packages list,
  // but firebase-admin/auth pulls in jwks-rsa -> jose, which is NOT on that
  // list. Turbopack then tries to bundle jose (ESM-only) into a route that
  // requires it via jwks-rsa's CJS `require()`, which fails at runtime on
  // Vercel with ERR_REQUIRE_ESM — even on routes that never call any Auth
  // function, since lib/firebase/admin.ts initializes adminAuth eagerly.
  // Marking these external makes them plain runtime `require()`s instead.
  serverExternalPackages: ["jwks-rsa", "jose"],

  // Don't advertise the framework/version to scanners.
  poweredByHeader: false,

  /* ── Thumbnails for the grids ──────────────────────────────────────────────
   *
   * Every student photo in the bucket is a square 640–1600px original, because
   * that is what the cropper uploads and what the full-screen photo modal and
   * the profile header need. The yearbook card shows that same file at **70
   * CSS px on a phone** and ~110 on a laptop — 800x800 is 14x the pixels the
   * card can display, and one legacy record is 1600x1600, which is 58x.
   *
   * A phone pays for that twice: the bytes, and then the decode — a 1600x1600
   * frame is 10 MB of RGBA the moment it is decoded, and 29 of those scrolling
   * past is what made the grid feel like it was catching. Measured on an
   * emulated Pixel 5, one scroll pass through the yearbook: ImageDecodeTask was
   * the single largest main-thread item in the trace.
   *
   * `next/image`'s optimizer is already sitting in this app (proxy.ts's matcher
   * exempts `/_next/image` precisely so it stays reachable), so the grids ask
   * it for a card-sized derivative instead: `/_next/image?url=…&w=256&q=…`.
   * Vercel caches each (source, width, quality) pair at the edge, and the site
   * has ~40 photos, so the transformation count is bounded and tiny.
   *
   * `imageSizes` is the list the `w=` parameter must come from — anything else
   * is rejected with 400. These are the ones the site actually asks for:
   * 96 (team pills, home faces), 160 (member strips), 384 (a student's own
   * face — ONE width for the yearbook card, the quick card's portrait and the
   * profile avatar alike, because three widths meant the same photo downloaded
   * three times; see PHOTO_W_FACE in script.js). 256 stays in the list as
   * sizedPhotoUrl's fallback for an unrecognised width.
   */
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**.r2.dev" }],
    imageSizes: [96, 160, 256, 384],
    deviceSizes: [640, 828, 1200, 1920],
    // `q` is validated against this list and anything else is a 400, not a
    // rounded-down request — worth knowing, because the failure is a broken
    // photo rather than a warning. One value, because one caller.
    qualities: [70],
    // The bucket's objects are immutable — a re-crop uploads a new key — so the
    // derivative can be cached for as long as the platform will hold it.
    minimumCacheTTL: 31536000,
  },

  // Baseline security headers. The site had none — every response went out
  // bare, so a stray `.js` served with a guessable content type, a framing
  // attempt, or a plain-HTTP first hit all had nothing standing in the way.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: process.env.NODE_ENV === "development" ? DEV_CSP : CSP,
          },
          // Stop MIME sniffing — the one that turns an uploaded file served
          // with the wrong type into script execution.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // No framing: the admin panel and portal are same-origin only, so
          // there is no legitimate embedder to allow.
          { key: "X-Frame-Options", value: "DENY" },
          // Send the origin cross-site, never the full path. Profile and
          // project URLs identify a specific student — they shouldn't leak
          // into a third party's referer logs.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The site asks for none of these; denying by default means a
          // future dependency can't quietly start asking either.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          // Two years + preload is what hstspreload.org requires for
          // submission. Vercel already terminates TLS and redirects to
          // HTTPS; this closes the plain-HTTP first hit before the redirect.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
