/**
 * Size bounds for the free-text a project carries.
 *
 * Not an authorization question — an admin is bounded by these too. Every one
 * of these fields is copied verbatim into the cohort's `projects/*.json` shard
 * (lib/publish/build.ts::toProjectCard), which is a static file EVERY visitor
 * to that campus downloads before the grid can paint. A Firestore document may
 * hold ~1 MB, so without a bound one member pasting a book into `description`
 * makes the whole cohort's grid a megabyte heavier for everyone, permanently
 * and silently. /api/students/self-submit has bounded its own fields since it
 * was written; the project routes did not.
 *
 * Generous on purpose: these are ceilings that stop an accident or an abuse,
 * not editorial limits. A real description is a few hundred characters.
 *
 * Pure functions, no server-only guard — the unit tests import them directly.
 */
import type { ProjectRepo } from "@/lib/schema";

export const PROJECT_LIMITS = {
  name: 200,
  category: 80,
  description: 20_000,
  supervisor: 160,
  repo: 500,
  repoLabel: 60,
  repos: 6,
  track: 80,
  tracks: 20,
} as const;

/** Single-line fields: collapse any run of whitespace, trim, cap. */
export function cleanLine(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** The description is Markdown — newlines and blank lines are meaningful, so
 * this trims and caps but must NOT collapse whitespace the way cleanLine does.
 * Carriage returns are dropped so a Windows paste doesn't spend two bytes a
 * line and render an extra gap. */
export function cleanBody(v: unknown, max: number): string {
  return String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

/** Deduplicated, case-insensitively, keeping the first spelling — the track
 * picker offers a fixed list but allows an "other" write-in. */
export function cleanTracks(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    const item = cleanLine(raw, PROJECT_LIMITS.track);
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= PROJECT_LIMITS.tracks) break;
  }
  return out;
}

/**
 * A link whose scheme can't execute anything.
 *
 * A repository is pasted in every shape there is — a full https URL, a bare
 * `github.com/owner/repo`, an SSH remote — and the card normalises all three
 * for display (public/script.js repoHref). The bare form is the reason this
 * can't just require `https://`, and the reason it has to reject a scheme it
 * doesn't know: `javascript:` reaching an href is the one paste that turns a
 * project card into someone else's script.
 */
function cleanRepoUrl(v: unknown): string {
  const u = cleanLine(v, PROJECT_LIMITS.repo);
  if (!u) return "";
  if (/^(https?:\/\/|git@)/i.test(u)) return u;
  return /^[a-z][a-z0-9+.-]*:/i.test(u) ? "" : u; // a scheme we don't know → drop it
}

/**
 * The project's code links: `{url, label}` rows, deduplicated by URL and
 * capped. Accepts a plain string per row too, which is what a caller that
 * still speaks the old single-`repo` shape sends.
 *
 * An empty URL drops the row whatever its label says — a name with nothing to
 * open is a row the card would render as a dead link.
 */
export function cleanRepos(v: unknown): ProjectRepo[] {
  const list = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
  const seen = new Set<string>();
  const out: ProjectRepo[] = [];
  for (const raw of list) {
    const row = (typeof raw === "object" && raw !== null ? raw : { url: raw }) as { url?: unknown; label?: unknown };
    const url = cleanRepoUrl(row.url);
    if (!url) continue;
    const key = url.toLowerCase().replace(/\/+$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    const label = cleanLine(row.label, PROJECT_LIMITS.repoLabel);
    out.push(label ? { url, label } : { url });
    if (out.length >= PROJECT_LIMITS.repos) break;
  }
  return out;
}
