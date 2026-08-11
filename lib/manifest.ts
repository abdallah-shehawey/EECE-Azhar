// The R2 read-path shapes — Rewrite-architecture-plan.md §5.1/§5.2. These are
// NOT the Firestore schema (lib/schema.ts): they're the derived, static
// projection the public site actually reads. Nothing on the read path may
// import lib/schema.ts or touch Firestore.
import type { Department, Gender, ProjectRepo, SocialLinks } from "./schema";

export interface ManifestCohortEntry {
  n: number; // live count, recomputed every publish run — self-healing
  rev: number; // monotonic per-shard cache-buster, incremented only when that shard is rewritten
}

export interface Manifest {
  generatedAt: number;
  departments: Department[]; // active AND inactive — old records still need a display name
  // Every classYear this faculty has ever seen. Grows by ~1/year; bounds the
  // (gender x classYear x department) universe the publisher recomputes
  // counts over, so that stays cheap instead of a full collection scan.
  classYears: string[];
  cohorts: Record<Gender, Record<string, Record<string, ManifestCohortEntry>>>;
}

export function emptyManifest(): Manifest {
  return { generatedAt: 0, departments: [], classYears: [], cohorts: { male: {}, female: {} } };
}

// index/{gender}/{classYear}/{deptId}.json — card-level only.
export interface StudentCard {
  id: string;
  name: string;
  slug: string;
  // The student's own handle, rendered as "@handle" under their name. On the
  // card rather than left to the profile's on-open Firestore top-up for the
  // same reason `social` is: the profile paints from this shard first, so a
  // handle that only arrived with the top-up would pop in a beat later under
  // a name that was already on screen. It is also what lets findStudentById
  // resolve /profile/{username} without a round trip.
  username?: string;
  photo?: string;
  // The banner, on the card for the same reason the photo is. Left to the
  // on-open Firestore top-up, it arrived a round trip after the avatar beside
  // it: the profile opened on a placeholder banner under a face that had
  // already loaded, and an uploaded cover took visibly longer than the picture
  // it sits behind. It also tells the profile, at first paint, whether this
  // student HAS a cover — which is what stops the generated default banner
  // from painting and then being replaced a moment later.
  cover?: string;
  department: string;
  tracks: string[];
  // On the card for the same reason `tracks` is: the profile's About tab paints
  // from this shard first, and skills left to the on-open Firestore top-up
  // arrived a beat later — a whole block dropping in under a profile that had
  // already finished rendering. Absent when the student listed none.
  skills?: string[];
  color?: string;
  // Contact buttons are part of the CARD, not the profile: the yearbook grid
  // and the quick card both render them, and both run long before anything is
  // opened. Leaving them to the on-open Firestore top-up meant a person's
  // links only ever appeared after someone had visited their profile in that
  // same tab — i.e. never, for the visitors who most need them. Same data the
  // (world-readable) student doc already exposes, so this widens no access.
  // Empty/absent values are dropped at publish time, and the whole key is
  // omitted when a student has no links at all.
  social?: SocialLinks;
}

// Lightweight team entry for the project GRID's member-photo pills — not the
// full ProjectTeamMember (no uid/edit-permission data belongs in a public,
// unauthenticated shard).
export interface ProjectCardMember {
  studentId: string;
  name: string;
  photo?: string;
  leader: boolean;
}

// projects/{gender}/{classYear}/{deptId}.json
export interface ProjectCard {
  id: string;
  name: string;
  slug: string;
  category: string;
  department: string;
  tracks: string[];
  memberCount: number;
  team: ProjectCardMember[];
  // content-plan.md §4.6 — render the 📄 badge only when a book is actually
  // live (published or partial — Zenodo's DOI already resolves either way).
  // Never render a "no thesis" placeholder: no badge, no gap, no shaming.
  hasThesis: boolean;
  // Which accounts may edit this project — the same map firestore.rules checks
  // on a project write. Carried on the card because the UI has to decide
  // whether to render "✎ Edit project" while rendering a grid/profile view,
  // i.e. before anything has been opened and enriched. It is not privileged
  // data: `projects` is world-readable in Firestore, uids and all.
  memberUids: Record<string, true>;
  // Full write-up (markdown), same text the detail modal shows. Carried on
  // the card itself — not just fetched when a project is opened — so the
  // grid renders it on first paint instead of showing an empty card body until
  // someone opens the card once (which only ever primed one in-memory
  // object, not the shard everyone else's first load reads).
  description?: string;
  // The rest of what the detail card renders. These used to be left to an
  // on-open client Firestore read, which meant every card opened showing
  // "Not assigned yet" / "Not linked yet" / "Add the project book" and then
  // rewrote itself a beat later once the read landed — indistinguishable, to
  // the person looking at it, from a project whose data had been lost. The
  // detail card is the whole point of the grid; its contents belong in the
  // shard that the grid already fetched.
  supervisor?: string;
  // `repos` is the list the card renders; `repo` is its first row, still
  // emitted because a shard published before the list existed is what a
  // visitor's cache may hand the front end for the next minute, and because
  // the front end falls back to it (public/script.js projectRepoList).
  repo?: string;
  repos?: ProjectRepo[];
  // Public projection of Project.thesis/proposal/presentation — only the
  // fields a reader needs to open or cite the document. Server-only bookkeeping
  // (r2Key, uploadedByUid, approvedByUid, error) is deliberately not mirrored
  // here: it is what the team's editor fetches the live doc for.
  docs?: Partial<Record<"thesis" | "proposal" | "presentation", PublicDocument>>;
}

export interface PublicDocument {
  status: string;
  doi?: string;
  zenodoUrl?: string;
  archiveUrl?: string;
  archiveDownloadUrl?: string;
  downloadUrl?: string;
  fileName?: string;
  sizeBytes?: number;
}

// search/{gender}.json — lazy-loaded on first search keystroke, never on page load.
export interface SearchEntry {
  id: string;
  name: string;
  dept: string;
  year: string;
}

export interface CohortScope {
  gender: Gender;
  classYear: string;
  department: string;
}

export function scopeKey(s: CohortScope): string {
  return `${s.gender}_${s.classYear}_${s.department}`;
}
