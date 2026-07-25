"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { SITE_NAME } from "@/lib/site";

export function Header() {
  const { user, isAdmin, loading, signIn, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-20 border-b border-zinc-900 bg-zinc-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3">
        <Link href="/" className="text-sm font-semibold tracking-wide text-zinc-100">
          {SITE_NAME}
        </Link>

        <div className="flex items-center gap-3">
          {loading ? null : user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-full border border-zinc-800 py-1 pr-3 pl-1 text-sm text-zinc-200 hover:border-zinc-700"
              >
                {user.photoURL ? (
                  // eslint-disable-next-line @next/next/no-img-element -- external Google avatar, not R2
                  <img src={user.photoURL} alt="" className="h-6 w-6 rounded-full" />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-xs">
                    {(user.displayName ?? user.email ?? "?")[0]?.toUpperCase()}
                  </span>
                )}
                <span className="max-w-[10rem] truncate">{user.displayName ?? user.email}</span>
              </button>
              {menuOpen && (
                <div
                  className="absolute right-0 mt-2 w-44 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 py-1 shadow-xl"
                  onMouseLeave={() => setMenuOpen(false)}
                >
                  <Link
                    href="/portal"
                    onClick={() => setMenuOpen(false)}
                    className="block px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
                  >
                    Your page
                  </Link>
                  {isAdmin && (
                    <Link
                      href="/admin"
                      onClick={() => setMenuOpen(false)}
                      className="block px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
                    >
                      Admin
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void signOut();
                    }}
                    className="block w-full px-3 py-2 text-left text-sm text-zinc-400 hover:bg-zinc-800"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-cyan-500 hover:text-cyan-300"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
