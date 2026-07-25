"use client";

import { useEffect, useState } from "react";
import { useCohortScope } from "@/hooks/useCohortScope";
import { fetchProjectShard } from "@/lib/client/r2-fetch";
import { DepartmentYearFilter } from "@/components/filters/DepartmentYearFilter";
import { ProjectCard } from "./ProjectCard";
import { COPY } from "@/lib/copy";
import type { ProjectCard as ProjectCardData } from "@/lib/manifest";
import type { Gender } from "@/lib/schema";

export function ProjectsClient({ gender }: { gender: Gender }) {
  const scope = useCohortScope(gender);
  const [projects, setProjects] = useState<ProjectCardData[]>([]);
  // See YearbookClient's comment: derived from the loaded scope, not a
  // synchronous setState at the top of the effect (react-hooks/set-state-in-effect).
  const scopeKey = JSON.stringify(scope.activeScopes);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loadingShards = loadedKey !== scopeKey;

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      scope.activeScopes.map((s) => fetchProjectShard(gender, s.classYear, s.department, s.rev))
    ).then((shards) => {
      if (cancelled) return;
      setProjects(shards.flat());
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
      <DepartmentYearFilter
        availableYears={scope.availableYears}
        selectedYears={scope.selectedYears}
        deptOptions={scope.deptOptions}
        selectedDepts={scope.selectedDepts}
        onChange={scope.setFilter}
      />

      {loadingShards && <p className="text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>}

      {!loadingShards && projects.length === 0 && (
        <p className="text-sm text-zinc-500">{COPY.projects.empty}</p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((p) => (
          <ProjectCard key={p.id} project={p} />
        ))}
      </div>
    </div>
  );
}
