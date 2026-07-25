"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/hooks/useAuth";
import { fetchManifest } from "@/lib/client/r2-fetch";
import { MemberPicker, type PickedMember } from "./MemberPicker";
import { GENDER_SLUGS, genderLabel } from "@/lib/site";
import type { Department, Gender, Project } from "@/lib/schema";

interface EditorState {
  name: string;
  category: string;
  icon: string;
  gender: Gender;
  department: string;
  classYear: string;
  tracks: string[];
  description: string;
  repo: string;
  supervisor: string;
  team: PickedMember[];
}

function emptyState(): EditorState {
  return {
    name: "",
    category: "",
    icon: "",
    gender: "male",
    department: "",
    classYear: "",
    tracks: [],
    description: "",
    repo: "",
    supervisor: "",
    team: [],
  };
}

export function ProjectEditor({ mode, projectId }: { mode: "create" | "edit"; projectId?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAdmin, loading: authLoading } = useAuth();
  const [state, setState] = useState<EditorState>(emptyState());
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchManifest()
      .then((m) => setDepartments(m.departments.filter((d) => d.active)))
      .catch(() => setDepartments([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (mode === "edit" && projectId) {
        const snap = await getDoc(doc(db, "projects", projectId));
        if (cancelled) return;
        if (snap.exists()) {
          const p = snap.data() as Project;
          setState({
            name: p.name,
            category: p.category,
            icon: p.icon ?? "",
            gender: p.gender,
            department: p.department,
            classYear: p.classYear,
            tracks: p.tracks ?? [],
            description: p.description ?? "",
            repo: p.repo ?? "",
            supervisor: p.supervisor ?? "",
            team: (p.team ?? []).map((m) => ({ studentId: m.studentId, name: m.name, leader: m.leader })),
          });
        }
        setLoading(false);
        return;
      }

      const memberId = searchParams.get("member");
      if (memberId) {
        const snap = await getDoc(doc(db, "students", memberId));
        if (!cancelled && snap.exists()) {
          const s = snap.data();
          setState((prev) => ({
            ...prev,
            gender: s.gender,
            department: s.department,
            classYear: s.classYear,
            team: [{ studentId: memberId, name: s.name as string, leader: true }],
          }));
        }
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [mode, projectId, searchParams]);

  const deptOptions = departments.filter((d) => d.genders.includes(state.gender));
  const selectedDept = deptOptions.find((d) => d.id === state.department);
  const scopeLocked = mode === "edit" && !isAdmin;

  function set<K extends keyof EditorState>(key: K, v: EditorState[K]) {
    setState((s) => ({ ...s, [key]: v }));
  }

  async function save() {
    if (!user) return;
    if (!state.name.trim()) {
      setError("Add a project name.");
      return;
    }
    if (!state.department) {
      setError("Pick a department.");
      return;
    }
    if (!/^\d{4}$/.test(state.classYear)) {
      setError("Class year should be four digits.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const path = mode === "create" ? "/api/projects/create" : `/api/projects/${projectId}/update`;
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: state.name.trim(),
          category: state.category,
          icon: state.icon || undefined,
          gender: state.gender,
          department: state.department,
          classYear: state.classYear,
          tracks: state.tracks,
          description: state.description,
          repo: state.repo || undefined,
          supervisor: state.supervisor || undefined,
          team: state.team.map((m) => ({ studentId: m.studentId, name: m.name, leader: m.leader })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not save");
      router.push(`/project/${(json.projectId as string | undefined) ?? projectId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || loading) return <p className="p-10 text-sm text-zinc-500">Loading…</p>;
  if (mode === "create" && !isAdmin) return <p className="p-10 text-sm text-zinc-500">Admins only.</p>;
  if (!user) return <p className="p-10 text-sm text-zinc-500">Sign in required.</p>;

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-5 px-6 py-10">
      <h1 className="text-xl font-semibold text-zinc-50">
        {mode === "create" ? "New graduation project" : "Edit project"}
      </h1>

      <Field label="Name">
        <input value={state.name} onChange={(e) => set("name", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Category">
        <input value={state.category} onChange={(e) => set("category", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Icon (emoji)">
        <input value={state.icon} onChange={(e) => set("icon", e.target.value)} maxLength={4} className={inputClass} />
      </Field>

      <Field label="Campus">
        <div className="flex gap-2">
          {GENDER_SLUGS.map((slug) => {
            const g: Gender = slug === "boys" ? "male" : "female";
            const active = state.gender === g;
            return (
              <button
                key={slug}
                type="button"
                disabled={scopeLocked}
                onClick={() => setState((s) => ({ ...s, gender: g, department: "" }))}
                className={`rounded-full border px-3 py-1 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  active ? "border-cyan-500 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-400"
                }`}
              >
                {genderLabel(g)}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label="Department">
        <select
          value={state.department}
          onChange={(e) => set("department", e.target.value)}
          disabled={scopeLocked}
          className={inputClass}
        >
          <option value="">—</option>
          {deptOptions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nameEn}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Class year">
        <input
          value={state.classYear}
          onChange={(e) => set("classYear", e.target.value.trim())}
          disabled={scopeLocked}
          placeholder="2026"
          className={inputClass}
        />
      </Field>

      {selectedDept && selectedDept.tracks.length > 0 && (
        <Field label="Tracks">
          <div className="flex flex-wrap gap-2">
            {selectedDept.tracks.map((t) => {
              const active = state.tracks.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => set("tracks", active ? state.tracks.filter((x) => x !== t) : [...state.tracks, t])}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    active ? "border-cyan-500 bg-cyan-500/10 text-cyan-300" : "border-zinc-800 text-zinc-400"
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </Field>
      )}

      <Field label="Description">
        <textarea
          value={state.description}
          onChange={(e) => set("description", e.target.value)}
          rows={5}
          className={inputClass}
        />
      </Field>
      <Field label="Repository URL">
        <input value={state.repo} onChange={(e) => set("repo", e.target.value)} className={inputClass} />
      </Field>
      <Field label="Supervisor">
        <input value={state.supervisor} onChange={(e) => set("supervisor", e.target.value)} className={inputClass} />
      </Field>

      <Field label="Team">
        {state.department && state.classYear ? (
          <MemberPicker
            gender={state.gender}
            classYear={state.classYear}
            department={state.department}
            team={state.team}
            onChange={(team) => set("team", team)}
            isAdmin={isAdmin}
          />
        ) : (
          <p className="text-xs text-zinc-600">Pick a department and class year first.</p>
        )}
      </Field>

      {error && <p className="text-xs text-red-400">{error}</p>}

      <button
        type="button"
        disabled={saving}
        onClick={() => void save()}
        className="w-fit rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-medium text-zinc-950 hover:bg-cyan-400 disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </main>
  );
}

const inputClass =
  "w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-500 disabled:opacity-50";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
