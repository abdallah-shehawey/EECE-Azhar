"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { fetchSearchIndex } from "@/lib/client/r2-fetch";
import { COPY } from "@/lib/copy";
import type { SearchEntry } from "@/lib/manifest";
import type { Gender } from "@/lib/schema";

// Global name search across every cohort for this gender — deliberately
// separate from the department/year filter above, which only ever looks at
// the currently selected shards. search/{gender}.json is lazy-loaded on the
// first keystroke, never on page load (§5.1).
export function SearchBox({ gender }: { gender: Gender }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const hasQuery = query.trim().length > 0;
  // Derived, not a separate setState-in-effect: "loading" just means "the
  // user typed something and the index hasn't landed yet."
  const loading = hasQuery && index === null;

  useEffect(() => {
    if (!hasQuery || index) return;
    let cancelled = false;
    fetchSearchIndex(gender)
      .then((data) => {
        if (!cancelled) setIndex(data);
      })
      .catch(() => {
        if (!cancelled) setIndex([]);
      });
    return () => {
      cancelled = true;
    };
  }, [hasQuery, gender, index]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !index) return [];
    return index.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 8);
  }, [query, index]);

  return (
    <div className="relative w-full max-w-sm">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={COPY.yearbook.searchPlaceholder}
        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-cyan-500"
      />
      {hasQuery && (
        <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 shadow-xl">
          {loading && <p className="px-3 py-2 text-sm text-zinc-500">Loading…</p>}
          {!loading && results.length === 0 && (
            <p className="px-3 py-2 text-sm text-zinc-500">No matches.</p>
          )}
          {results.map((r) => (
            <Link
              key={r.id}
              href={`/profile/${r.id}`}
              prefetch={false}
              className="block px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
            >
              {r.name}
              <span className="ml-2 text-xs text-zinc-500">
                {r.dept} · {r.year}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
