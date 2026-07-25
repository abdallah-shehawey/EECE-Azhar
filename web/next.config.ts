import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // The sibling old site (repo root) has its own package-lock.json, which
  // makes Next.js misdetect the monorepo root otherwise.
  turbopack: {
    root: path.join(__dirname),
  },
  // firebase-admin is already on Next's built-in external-packages list,
  // but firebase-admin/auth pulls in jwks-rsa -> jose, which is NOT on that
  // list. Turbopack then tries to bundle jose (ESM-only) into a route that
  // requires it via jwks-rsa's CJS `require()`, which fails at runtime on
  // Vercel with ERR_REQUIRE_ESM — even on routes that never call any Auth
  // function, since lib/firebase/admin.ts initializes adminAuth eagerly.
  // Marking these external makes them plain runtime `require()`s instead.
  serverExternalPackages: ["jwks-rsa", "jose"],
};

export default nextConfig;
