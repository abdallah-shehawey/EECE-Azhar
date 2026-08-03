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
export const PROJECT_LIMITS = {
  name: 200,
  category: 80,
  description: 20_000,
  supervisor: 160,
  repo: 500,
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
