import Link from "next/link";
import { SITE_NAME } from "@/lib/site";

// Used on the public read-path pages (home, yearbook, projects) — the ones
// Rewrite-architecture-plan.md §1.2 requires to ship ZERO Firestore/Firebase
// client code, because they're the 95%-of-traffic tier the whole budget in
// §1 is built around. A "Sign in" link to /portal is enough here; the
// account-aware Header (hooks/useAuth, the full Firebase Auth SDK) only
// loads on /portal, /admin, /profile/[id] and /project/[id] — see their
// layout.tsx files. Confirmed by hand: putting the auth-aware Header in the
// root layout pulled a 672 KB Firebase chunk into the yearbook page alone,
// blowing the 250 KB cold-load budget by 5x (`npm run budget`).
export function PublicHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-zinc-900 bg-zinc-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
        <Link href="/" prefetch={false} className="text-sm font-semibold tracking-wide text-zinc-100">
          {SITE_NAME}
        </Link>
        <Link
          href="/portal"
          prefetch={false}
          className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-cyan-500 hover:text-cyan-300"
        >
          Sign in
        </Link>
      </div>
    </header>
  );
}
