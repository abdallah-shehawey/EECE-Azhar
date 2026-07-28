import type { NextConfig } from "next";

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

  // Baseline security headers. The site had none — every response went out
  // bare, so a stray `.js` served with a guessable content type, a framing
  // attempt, or a plain-HTTP first hit all had nothing standing in the way.
  //
  // Deliberately NOT here: Content-Security-Policy. public/index.html still
  // carries 14 inline `onclick=` attributes and one inline <script>, so any
  // real CSP would need `script-src 'unsafe-inline'` — which permits exactly
  // the injection a CSP exists to stop, i.e. all cost and no protection.
  // Moving those handlers into script.js as addEventListener calls is the
  // prerequisite; the CSP is worth adding the moment that's done.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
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
