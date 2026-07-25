import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Reproduces the old root vercel.json SPA rewrite: the site at repo root is
// the legacy vanilla-JS app (public/index.html + script.js + portal.js),
// which does its own client-side routing for /profile/*, /project/*,
// /yearbook, /portal, /admin, etc. Next.js only owns /api/**. Everything
// else that isn't a real static file falls through to index.html.
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/")) return NextResponse.next();
  if (/\.[a-zA-Z0-9]+$/.test(pathname)) return NextResponse.next();

  return NextResponse.rewrite(new URL("/index.html", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
