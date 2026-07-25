"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { fetchManifest } from "@/lib/client/r2-fetch";
import type { Manifest } from "@/lib/manifest";
import type { Department, Gender } from "@/lib/schema";

export interface DeptOption {
  dept: Department;
  count: number; // summed across the currently selected years
}

/**
 * Owns the filter state (`?dept=`/`?year=`, Rewrite-architecture-plan.md
 * §3) for one gender scope, sourced entirely from manifest.json — no
 * Firestore, ever (§1.2). Default with no query string: the single most
 * recent class year, every department that has data in it — showing every
 * year's shards by default would blow the cold-load budget once a faculty
 * has several years of alumni (§8's 250 KB cap).
 */
export function useCohortScope(gender: Gender) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchManifest()
      .then((m) => {
        if (!cancelled) setManifest(m);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cohortsForGender = useMemo(() => manifest?.cohorts[gender] ?? {}, [manifest, gender]);

  const availableYears = useMemo(
    () => Object.keys(cohortsForGender).sort().reverse(),
    [cohortsForGender]
  );

  const yearParam = searchParams.get("year");
  const deptParam = searchParams.get("dept");

  const selectedYears = useMemo(() => {
    if (!manifest) return [];
    if (yearParam) {
      const requested = yearParam.split(",").filter((y) => availableYears.includes(y));
      if (requested.length) return requested;
    }
    return availableYears.slice(0, 1);
  }, [manifest, yearParam, availableYears]);

  const deptIdsWithData = useMemo(() => {
    const set = new Set<string>();
    for (const y of selectedYears) {
      for (const d of Object.keys(cohortsForGender[y] ?? {})) set.add(d);
    }
    return set;
  }, [selectedYears, cohortsForGender]);

  const deptOptions: DeptOption[] = useMemo(() => {
    if (!manifest) return [];
    return manifest.departments
      .filter((d) => d.active && d.genders.includes(gender))
      .map((dept) => {
        const count = selectedYears.reduce(
          (sum, y) => sum + (cohortsForGender[y]?.[dept.id]?.n ?? 0),
          0
        );
        return { dept, count };
      })
      .sort((a, b) => a.dept.order - b.dept.order);
  }, [manifest, gender, selectedYears, cohortsForGender]);

  const selectedDepts = useMemo(() => {
    if (deptParam) {
      const requested = deptParam.split(",").filter((d) => deptIdsWithData.has(d));
      if (requested.length) return requested;
    }
    return [...deptIdsWithData];
  }, [deptParam, deptIdsWithData]);

  const setFilter = useCallback(
    (years: string[], depts: string[]) => {
      const params = new URLSearchParams(searchParams.toString());
      if (years.length) params.set("year", years.join(","));
      else params.delete("year");
      if (depts.length) params.set("dept", depts.join(","));
      else params.delete("dept");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams]
  );

  // (gender, classYear, department, rev) tuples to actually fetch shards for.
  const activeScopes = useMemo(() => {
    const scopes: { classYear: string; department: string; rev: number }[] = [];
    for (const y of selectedYears) {
      for (const d of selectedDepts) {
        const entry = cohortsForGender[y]?.[d];
        if (entry && entry.n > 0) scopes.push({ classYear: y, department: d, rev: entry.rev });
      }
    }
    return scopes;
  }, [selectedYears, selectedDepts, cohortsForGender]);

  return {
    manifest,
    error,
    loading: !manifest && !error,
    availableYears,
    selectedYears,
    deptOptions,
    selectedDepts,
    setFilter,
    activeScopes,
  };
}
