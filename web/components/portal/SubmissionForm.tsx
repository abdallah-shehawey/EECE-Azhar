"use client";

import { useEffect, useMemo, useState } from "react";
import { COPY } from "@/lib/copy";
import { fetchManifest } from "@/lib/client/r2-fetch";
import { GENDER_SLUGS, genderLabel } from "@/lib/site";
import type { Department, Gender, SocialLinks } from "@/lib/schema";

export interface SubmissionFormValue {
  name: string;
  gender: Gender;
  department: string;
  classYear: string;
  tracks: string[];
  skills: string;
  social: SocialLinks;
  photoFile: File | null;
}

const SOCIAL_FIELDS: (keyof SocialLinks)[] = ["github", "linkedin", "whatsapp", "facebook", "instagram"];

function isValidUrl(v: string): boolean {
  try {
    new URL(v);
    return true;
  } catch {
    return false;
  }
}

export function validateSubmission(v: SubmissionFormValue): string | null {
  if (!v.name.trim()) return COPY.portal.validation.nameRequired;
  if (!v.department) return COPY.portal.validation.departmentRequired;
  if (!/^\d{4}$/.test(v.classYear)) return COPY.portal.validation.classYearInvalid;
  if (v.social.linkedin && !isValidUrl(v.social.linkedin)) return COPY.portal.validation.linkedinInvalid;
  return null;
}

export function SubmissionForm({
  value,
  onChange,
  lockGender,
  photoPreviewUrl,
}: {
  value: SubmissionFormValue;
  onChange: (next: SubmissionFormValue) => void;
  lockGender: boolean;
  photoPreviewUrl?: string | null;
}) {
  const [departments, setDepartments] = useState<Department[]>([]);

  useEffect(() => {
    fetchManifest()
      .then((m) => setDepartments(m.departments.filter((d) => d.active)))
      .catch(() => setDepartments([]));
  }, []);

  const deptOptions = useMemo(
    () => departments.filter((d) => d.genders.includes(value.gender)),
    [departments, value.gender]
  );
  const selectedDept = deptOptions.find((d) => d.id === value.department);

  function set<K extends keyof SubmissionFormValue>(key: K, v: SubmissionFormValue[K]) {
    onChange({ ...value, [key]: v });
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Name</label>
        <input
          type="text"
          value={value.name}
          onChange={(e) => set("name", e.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
        />
      </div>

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{COPY.portal.campusLabel}</label>
        <div className="mt-1 flex gap-2">
          {GENDER_SLUGS.map((slug) => {
            const gender: Gender = slug === "boys" ? "male" : "female";
            const active = value.gender === gender;
            return (
              <button
                key={slug}
                type="button"
                disabled={lockGender}
                onClick={() => onChange({ ...value, gender, department: "" })}
                className={`rounded-full border px-3 py-1 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  active ? "border-cyan-500 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-400"
                }`}
              >
                {genderLabel(gender)}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{COPY.portal.departmentLabel}</label>
        <select
          value={value.department}
          onChange={(e) => set("department", e.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
        >
          <option value="">—</option>
          {deptOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nameEn}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{COPY.portal.classYearLabel}</label>
        <input
          type="text"
          inputMode="numeric"
          value={value.classYear}
          onChange={(e) => set("classYear", e.target.value.trim())}
          placeholder="2026"
          className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
        />
        <p className="mt-1 text-xs text-zinc-600">{COPY.portal.classYearHelp}</p>
      </div>

      {selectedDept && selectedDept.tracks.length > 0 && (
        <div>
          <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Tracks</label>
          <div className="mt-2 flex flex-wrap gap-2">
            {selectedDept.tracks.map((t) => {
              const active = value.tracks.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => set("tracks", active ? value.tracks.filter((x) => x !== t) : [...value.tracks, t])}
                  className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                    active ? "border-cyan-500 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-400"
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Skills</label>
        <input
          type="text"
          value={value.skills}
          onChange={(e) => set("skills", e.target.value)}
          placeholder="Python, Figma, Verilog…"
          className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
        />
        <p className="mt-1 text-xs text-zinc-600">Comma-separated.</p>
      </div>

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Links</label>
        <div className="mt-1 flex flex-col gap-2">
          {SOCIAL_FIELDS.map((field) => (
            <input
              key={field}
              type="text"
              value={value.social[field] ?? ""}
              onChange={(e) => set("social", { ...value.social, [field]: e.target.value })}
              placeholder={field}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500"
            />
          ))}
        </div>
      </div>

      <div>
        <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Photo</label>
        <div className="mt-2 flex items-center gap-3">
          {photoPreviewUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoPreviewUrl} alt="" className="h-16 w-16 rounded-full object-cover" />
          )}
          <label className="cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300">
            Choose photo
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => set("photoFile", e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <p className="mt-1 text-xs text-zinc-600">{COPY.portal.photoHelp}</p>
      </div>
    </div>
  );
}

export function emptySubmission(gender: Gender): SubmissionFormValue {
  return { name: "", gender, department: "", classYear: "", tracks: [], skills: "", social: {}, photoFile: null };
}
