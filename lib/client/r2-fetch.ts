// The public read path's ONLY data source (§1.2 invariant #1: no Firestore
// access before a user opens a specific profile/project). Runs in the
// browser — every export here is safe to call from a client component.
import { R2_KEYS } from "../r2-keys";
import type { Manifest, ProjectCard, SearchEntry, StudentCard } from "../manifest";

function r2Base(): string {
  const base = process.env.NEXT_PUBLIC_R2_PUBLIC_BASE;
  if (!base) throw new Error("NEXT_PUBLIC_R2_PUBLIC_BASE is not set");
  return base.replace(/\/$/, "");
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${r2Base()}/${path}`);
  if (!res.ok) throw new Error(`R2 fetch failed for ${path}: ${res.status}`);
  return (await res.json()) as T;
}

// Manifest carries its own short Cache-Control (60s) — no client-side cache
// needed on top, a plain fetch already respects that.
export function fetchManifest(): Promise<Manifest> {
  return getJson<Manifest>(R2_KEYS.manifest);
}

// Shards are rev-versioned and served with `immutable` Cache-Control, so the
// `v=` query string is what actually busts the cache on a change — the same
// URL never needs to be re-fetched otherwise. §5.2.
const shardCache = new Map<string, Promise<unknown>>();

function cachedGetJson<T>(path: string, rev: number): Promise<T> {
  const url = `${path}?v=${rev}`;
  const cached = shardCache.get(url);
  if (cached) return cached as Promise<T>;
  const promise = getJson<T>(url);
  shardCache.set(url, promise);
  return promise;
}

export function fetchStudentShard(
  gender: string,
  classYear: string,
  department: string,
  rev: number
): Promise<StudentCard[]> {
  return cachedGetJson<StudentCard[]>(R2_KEYS.index(gender, classYear, department), rev);
}

export function fetchProjectShard(
  gender: string,
  classYear: string,
  department: string,
  rev: number
): Promise<ProjectCard[]> {
  return cachedGetJson<ProjectCard[]>(R2_KEYS.projects(gender, classYear, department), rev);
}

// Lazy — only ever called on first search keystroke, never on page load (§5.1).
export function fetchSearchIndex(gender: string): Promise<SearchEntry[]> {
  return getJson<SearchEntry[]>(R2_KEYS.search(gender));
}
