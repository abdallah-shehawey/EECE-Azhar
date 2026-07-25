"use client";

import { useEffect, useState } from "react";
import { useCohortScope } from "@/hooks/useCohortScope";
import { fetchStudentShard } from "@/lib/client/r2-fetch";
import { DepartmentYearFilter } from "@/components/filters/DepartmentYearFilter";
import { SearchBox } from "@/components/filters/SearchBox";
import { StudentCard } from "./StudentCard";
import { COPY } from "@/lib/copy";
import type { StudentCard as StudentCardData } from "@/lib/manifest";
import type { Gender } from "@/lib/schema";

export function YearbookClient({ gender }: { gender: Gender }) {
  const scope = useCohortScope(gender);
  const [students, setStudents] = useState<StudentCardData[]>([]);
  // Derived from comparing to the scope that's actually loaded, not a
  // separate setState-in-effect — a synchronous setState at the top of an
  // effect body triggers react-hooks/set-state-in-effect (cascading
  // renders); setting it only inside the .then() below doesn't.
  const scopeKey = JSON.stringify(scope.activeScopes);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loadingShards = loadedKey !== scopeKey;

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      scope.activeScopes.map((s) => fetchStudentShard(gender, s.classYear, s.department, s.rev))
    ).then((shards) => {
      if (cancelled) return;
      setStudents(shards.flat());
      setLoadedKey(scopeKey);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scopeKey is derived from scope.activeScopes
  }, [gender, scope.activeScopes]);

  if (scope.error) {
    return <p className="text-sm text-red-400">{COPY.yearbook.empty.loadFailed}</p>;
  }

  if (scope.loading) {
    return <p className="text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>;
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <DepartmentYearFilter
          availableYears={scope.availableYears}
          selectedYears={scope.selectedYears}
          deptOptions={scope.deptOptions}
          selectedDepts={scope.selectedDepts}
          onChange={scope.setFilter}
        />
        <SearchBox gender={gender} />
      </div>

      {loadingShards && <p className="text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>}

      {!loadingShards && students.length === 0 && (
        <p className="text-sm text-zinc-500">{COPY.yearbook.empty.filtersNoMatch}</p>
      )}

      {!loadingShards && students.length > 0 && (
        <p className="text-xs text-zinc-500">{COPY.yearbook.resultCount(students.length)}</p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {students.map((s) => (
          <StudentCard key={s.id} student={s} />
        ))}
      </div>
    </div>
  );
}
