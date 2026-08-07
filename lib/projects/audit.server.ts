import "server-only";

// The tamper-evident project edit trail — projectAudit/{projectId}/entries.
//
// The rewrite moved this write from the client (portal.js, pre-rewrite) to the
// server, and in the move it lost everything the reader actually renders: the
// editor's name, their email, whether they were an admin, and the field-level
// diff. The pane in script.js still asked for all four, so every entry drew as
// "Unknown · MEMBER · edited" with no changes under it — an audit log that
// records only that *something* happened is not an audit log.
//
// Writing it server-side is the correct place for it (the client can't lie
// about who it is here), so the fix is to rebuild the richer entry from what
// the server already knows, not to move the write back.
import { adminDb } from "@/lib/firebase/admin";
import type { AuthedUser } from "@/lib/auth/require-admin.server";
import type { Project, ProjectAuditAction, ProjectTeamMember } from "@/lib/schema";

/** Long values are clipped so one description rewrite can't push an entry
 * toward Firestore's 1 MiB document ceiling. */
const VALUE_MAX = 180;

function clip(v: unknown): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s.length > VALUE_MAX ? s.slice(0, VALUE_MAX) + "…" : s;
}

export interface AuditChange {
  field: string;
  from: string;
  to: string;
}

export interface AuditActor {
  uid: string;
  email: string;
  name: string;
  role: "admin" | "member";
}

/**
 * Who to show in the history pane. The display name is resolved through the
 * same claim pointer the rest of the site uses (profiles/{uid}.studentId →
 * students/{id}.name) rather than the Firebase Auth display name: it's the
 * name this person is known by *on the site*, and it survives them changing
 * their Google account name later. Email is the fallback, and it is recorded
 * alongside the name regardless so an entry stays attributable even if the
 * student record is renamed or deleted afterwards.
 */
export async function resolveActor(user: AuthedUser, isAdminCaller: boolean): Promise<AuditActor> {
  const email = user.email ?? "";
  let name = "";
  try {
    const profile = await adminDb.collection("profiles").doc(user.uid).get();
    const studentId = profile.exists ? (profile.data()?.studentId as string | undefined) : undefined;
    if (studentId) {
      const student = await adminDb.collection("students").doc(studentId).get();
      if (student.exists) name = (student.data()?.name as string | undefined) ?? "";
    }
  } catch {
    // A lookup failure must never fail the edit it is describing — fall through
    // to the email, which is always present on a verified token.
  }
  return { uid: user.uid, email, name: name || email, role: isAdminCaller ? "admin" : "member" };
}

/** "Name (leader)" per member, sorted — so both a roster change and a leader
 * hand-over surface as a change, and member order alone never does. */
function roster(team: ProjectTeamMember[] | undefined): string[] {
  return (team ?? []).map((m) => `${m.name}${m.leader ? " (leader)" : ""}`).sort();
}

const SCALAR_FIELDS: [keyof Project, string][] = [
  ["name", "Name"],
  ["category", "Category"],
  ["description", "Description"],
  ["department", "Department"],
  ["classYear", "Class year"],
  ["gender", "Campus"],
  ["supervisor", "Supervisor"],
];

/** One code link as the trail spells it: "label: url", or the bare url. */
function repoRow(url: string, label?: string): string {
  return label ? `${label}: ${url}` : url;
}

/** The code links keyed by URL. The URL is what identifies a row, so renaming
 * one reads as a rename rather than as a removal plus an addition. `repo` is
 * only a mirror of the first row, so the trail reads the list and never both. */
function repoRows(p: Partial<Project>): Map<string, string> {
  const list = p.repos?.length ? p.repos : p.repo ? [{ url: p.repo, label: undefined }] : [];
  const rows = new Map<string, string>();
  for (const r of list) if (r?.url) rows.set(r.url, r.label ?? "");
  return rows;
}

/**
 * The code links, diffed row by row rather than as one joined line.
 * Restating the whole list turned one link's edit into a whole-line rewrite in
 * the history pane — add a second link and drop it again and both entries
 * strike out the untouched first link too, which reads as if it had been
 * replaced. `team` already reports only what moved; this is the same rule for
 * the same reason.
 *
 * Order still counts: `repo` mirrors the first row, so a list that only
 * changed order changed which link the cards call the project's own.
 */
function diffRepos(before: Partial<Project>, after: Partial<Project>): AuditChange[] {
  const from = repoRows(before);
  const to = repoRows(after);
  const out: AuditChange[] = [];

  const added: string[] = [];
  const renamed: [string, string][] = [];
  for (const [url, label] of to) {
    const was = from.get(url);
    if (was === undefined) added.push(repoRow(url, label));
    else if (was !== label) renamed.push([repoRow(url, was), repoRow(url, label)]);
  }
  const removed: string[] = [];
  for (const [url, label] of from) if (!to.has(url)) removed.push(repoRow(url, label));

  if (added.length || removed.length) {
    out.push({
      field: "Repositories",
      from: clip(removed.length ? "removed: " + removed.join(", ") : ""),
      to: clip(added.length ? "added: " + added.join(", ") : ""),
    });
  }
  for (const [was, now] of renamed) out.push({ field: "Link name", from: clip(was), to: clip(now) });

  // The same rows in a different order: nothing was added or removed, but the
  // first row is the link every card shows, so the order itself is the change.
  if (!added.length && !removed.length) {
    const fromOrder = [...from.keys()].join(", ");
    const toOrder = [...to.keys()].join(", ");
    if (fromOrder !== toOrder) out.push({ field: "Link order", from: clip(fromOrder), to: clip(toOrder) });
  }

  return out;
}

/** The field-level diff the history pane renders as `from → to` chips. */
export function diffProject(before: Partial<Project>, after: Partial<Project>): AuditChange[] {
  const out: AuditChange[] = [];

  for (const [field, label] of SCALAR_FIELDS) {
    // A field the request didn't carry is unchanged, not cleared — the update
    // route falls back to the existing value for exactly those, so comparing
    // against `undefined` here would invent a change on every save.
    if (after[field] === undefined) continue;
    const from = String(before[field] ?? "");
    const to = String(after[field] ?? "");
    if (from !== to) out.push({ field: label, from: clip(from), to: clip(to) });
  }

  if (after.repos !== undefined || after.repo !== undefined) {
    out.push(...diffRepos(before, after));
  }

  if (after.tracks !== undefined) {
    const from = (before.tracks ?? []).join(", ");
    const to = (after.tracks ?? []).join(", ");
    if (from !== to) out.push({ field: "Tracks", from: clip(from), to: clip(to) });
  }

  if (after.team !== undefined) {
    const from = roster(before.team);
    const to = roster(after.team);
    if (from.join("|") !== to.join("|")) {
      const added = to.filter((n) => !from.includes(n));
      const removed = from.filter((n) => !to.includes(n));
      out.push({
        field: "Team",
        from: clip(removed.length ? "removed: " + removed.join(", ") : ""),
        to: clip(added.length ? "added: " + added.join(", ") : ""),
      });
    }
  }

  return out;
}

/**
 * Append one entry. Never throws: the edit it describes has already been
 * committed, and losing the site's write path to a failed log line (rules not
 * yet published, say) is strictly worse than losing the line.
 */
export async function appendProjectAudit(params: {
  projectId: string;
  actor: AuditActor;
  action: ProjectAuditAction;
  changes?: AuditChange[];
  via?: string;
}): Promise<void> {
  const { projectId, actor, action, changes, via } = params;
  try {
    await adminDb
      .collection("projectAudit")
      .doc(projectId)
      .collection("entries")
      .add({
        at: Date.now(),
        action,
        uid: actor.uid,
        email: actor.email,
        name: actor.name,
        role: actor.role,
        ...(changes?.length ? { changes } : {}),
        ...(via ? { via } : {}),
      });
  } catch (e) {
    console.warn("[audit] append failed:", e instanceof Error ? e.message : e);
  }
}
