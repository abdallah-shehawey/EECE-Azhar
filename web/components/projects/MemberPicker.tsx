"use client";

// Faculty-scope-spec.md §5 — the candidate pool is exactly the one static
// shard for (gender, classYear, department) in the default case: ZERO
// database reads. The two "show all" toggles are admin-only, off by
// default, and label each candidate's own department/year once enabled, so
// a wrong pick in the widened pool is obvious rather than silent.
import { useEffect, useMemo, useState } from "react";
import { fetchManifest, fetchStudentShard } from "@/lib/client/r2-fetch";
import type { Manifest, StudentCard } from "@/lib/manifest";
import type { Gender } from "@/lib/schema";

export interface PickedMember {
  studentId: string;
  name: string;
  leader: boolean;
}

interface Candidate extends StudentCard {
  classYear: string;
}

export function MemberPicker({
  gender,
  classYear,
  department,
  team,
  onChange,
  isAdmin,
}: {
  gender: Gender;
  classYear: string;
  department: string;
  team: PickedMember[];
  onChange: (team: PickedMember[]) => void;
  isAdmin: boolean;
}) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [showAllYears, setShowAllYears] = useState(false);
  const [showAllDepts, setShowAllDepts] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetchManifest().then(setManifest).catch(() => setManifest(null));
  }, []);

  useEffect(() => {
    if (!manifest) return;
    const cohorts = manifest.cohorts[gender] ?? {};
    const combos: { classYear: string; department: string; rev: number }[] = [];

    const years = showAllYears ? Object.keys(cohorts) : [classYear];
    for (const y of years) {
      const depts = showAllDepts ? Object.keys(cohorts[y] ?? {}) : [department];
      for (const d of depts) {
        const entry = cohorts[y]?.[d];
        if (entry && entry.n > 0) combos.push({ classYear: y, department: d, rev: entry.rev });
      }
    }

    let cancelled = false;
    Promise.all(combos.map((c) => fetchStudentShard(gender, c.classYear, c.department, c.rev).then((rows) => rows.map((r) => ({ ...r, classYear: c.classYear })))))
      .then((shards) => {
        if (!cancelled) setCandidates(shards.flat());
      })
      .catch(() => {
        if (!cancelled) setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [manifest, gender, classYear, department, showAllYears, showAllDepts]);

  const teamIds = useMemo(() => new Set(team.map((m) => m.studentId)), [team]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((c) => !teamIds.has(c.id) && (!q || c.name.toLowerCase().includes(q))).slice(0, 30);
  }, [candidates, teamIds, query]);

  function add(c: Candidate) {
    onChange([...team, { studentId: c.id, name: c.name, leader: false }]);
  }
  function remove(studentId: string) {
    onChange(team.filter((m) => m.studentId !== studentId));
  }
  function toggleLeader(studentId: string) {
    onChange(team.map((m) => (m.studentId === studentId ? { ...m, leader: !m.leader } : m)));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {team.map((m) => (
          <span
            key={m.studentId}
            className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-sm text-zinc-200"
          >
            {m.name}
            <button
              type="button"
              onClick={() => toggleLeader(m.studentId)}
              className={m.leader ? "text-cyan-400" : "text-zinc-600 hover:text-zinc-400"}
              title="Team lead"
            >
              ★
            </button>
            <button type="button" onClick={() => remove(m.studentId)} className="text-zinc-500 hover:text-red-400">
              ×
            </button>
          </span>
        ))}
        {team.length === 0 && <span className="text-sm text-zinc-600">No members yet.</span>}
      </div>

      {isAdmin && (
        <div className="flex gap-4 text-xs text-zinc-500">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showAllYears} onChange={(e) => setShowAllYears(e.target.checked)} />
            Show all years
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showAllDepts} onChange={(e) => setShowAllDepts(e.target.checked)} />
            Show all departments
          </label>
        </div>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name to add…"
        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
      />
      {query.trim() && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800">
          {results.length === 0 && <p className="px-3 py-2 text-sm text-zinc-500">No matches.</p>}
          {results.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => add(c)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800"
            >
              <span>{c.name}</span>
              {(showAllYears || showAllDepts) && (
                <span className="text-xs text-zinc-500">
                  {c.department} · {c.classYear}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
