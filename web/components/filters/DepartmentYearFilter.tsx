"use client";

import type { DeptOption } from "@/hooks/useCohortScope";

interface Props {
  availableYears: string[];
  selectedYears: string[];
  deptOptions: DeptOption[];
  selectedDepts: string[];
  onChange: (years: string[], depts: string[]) => void;
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export function DepartmentYearFilter({
  availableYears,
  selectedYears,
  deptOptions,
  selectedDepts,
  onChange,
}: Props) {
  const groups = new Map<string, DeptOption[]>();
  for (const opt of deptOptions) {
    const key = opt.dept.group ?? "";
    groups.set(key, [...(groups.get(key) ?? []), opt]);
  }

  return (
    <div className="flex flex-col gap-4">
      {availableYears.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Class</span>
          {availableYears.map((year) => {
            const active = selectedYears.includes(year);
            return (
              <button
                key={year}
                type="button"
                onClick={() => onChange(toggle(selectedYears, year), selectedDepts)}
                aria-pressed={active}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                  active
                    ? "border-cyan-500 bg-cyan-500/10 text-cyan-300"
                    : "border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                }`}
              >
                {year}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        {[...groups.entries()].map(([group, opts]) => (
          <div key={group || "_"} className="flex flex-wrap items-center gap-2">
            {group && <span className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{group}</span>}
            {opts.map(({ dept, count }) => {
              const active = selectedDepts.includes(dept.id);
              return (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => onChange(selectedYears, toggle(selectedDepts, dept.id))}
                  aria-pressed={active}
                  disabled={count === 0 && !active}
                  className={`rounded-full border px-3 py-1 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-cyan-500 bg-cyan-500/10 text-cyan-300"
                      : "border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                  }`}
                >
                  {dept.short || dept.nameEn}
                  <span className="ml-1.5 text-xs text-zinc-500">{count}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
