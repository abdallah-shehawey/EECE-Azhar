// Firestore data model — Rewrite-architecture-plan.md §4.
//
// All document ids are opaque auto-ids (§4.1) except `departments`, whose id
// IS its slug (§4.1, Faculty-scope-spec.md §3.4). Nothing about a record's
// identity may be derivable from its id — that is the specific mistake the
// old RTDB key scheme made (`0007_AhmedAbdulhameed`) and the reason this
// rewrite exists.
//
// `students` is the merged, canonical profile: the old site kept a thin
// RTDB `students/{sid}` card and overlaid a richer `profiles/{uid}` record
// at READ time when a profile was "live" (mergeStudentSources() in
// script.js). That merge happens once, at MIGRATION time, into a single
// `students` doc here — the read path must never reconcile two sources.
// `profiles/{uid}` in the new schema is only the claim pointer.

export type Gender = "male" | "female";

export interface SocialLinks {
  github?: string;
  linkedin?: string;
  whatsapp?: string;
  facebook?: string;
  instagram?: string;
}

export interface Department {
  id: string; // immutable, == doc id, == slug
  nameEn: string;
  nameAr: string;
  short: string;
  group?: string; // display-only grouping header, e.g. "electrical"
  genders: Gender[];
  tracks: string[];
  active: boolean;
  order: number;
}

export interface Student {
  name: string;
  gender: Gender;
  classYear: string; // "2026"
  department: string; // Department.id, FK
  tracks: string[];
  sortOrder: number;
  slug: string; // decorative URL segment, ignored on read — §4.2
  // The handle the student picks for themselves, rendered as "@handle" on
  // their profile and resolvable as /profile/{username}. Unique across the
  // faculty, and — like `slug` and `email` — written ONLY by the server
  // (lib/students/username.server.ts): a client that could set it directly
  // would be able to bypass the reservation that makes it unique at all,
  // which is why it is absent from the owner's allowlist in firestore.rules.
  // Optional in the type because records written before it existed have none;
  // every write path assigns one, so in practice a live card always has it.
  username?: string;
  photo?: string; // R2 key (bucket-relative) or a bare filename at bucket root
  // Legacy, and always "" on anything written since 2026-08-12: the profile
  // banner is generated from this record (public/default-cover.js), so there
  // is nothing to upload and nothing to store. Kept on the type because every
  // write path sets it — that is what clears the two records that still had
  // one — and because old documents carry the field.
  cover?: string;
  color?: string; // CSS gradient, avatar-placeholder fallback
  email?: string;
  skills?: string[];
  social?: SocialLinks;
  ownerUid?: string; // set once an account claims this record
  claimed: boolean;
  // Denormalized card-level view of the ONE project this student is on —
  // kept in sync by the team-membership API route (server-side, Admin SDK)
  // whenever a project's team, name or category changes. This is what
  // lets a profile page render its "Graduation project" tab off the SAME
  // Firestore read that fetched the student doc, rather than a second query
  // — the acceptance checklist (Rewrite-architecture-plan.md §10) requires
  // opening a profile cost exactly one read.
  graduationProject?: {
    id: string;
    name: string;
    category: string;
  };
  createdAt: number; // epoch ms
  updatedAt: number;
}

export interface ProjectTeamMember {
  studentId: string; // Student doc id (opaque)
  name: string;
  leader: boolean;
  uid?: string; // set once that member's account is linked
}

// Mirrors the shipped RTDB-era thesis pipeline (api/_lib/zenodo.js,
// api/_lib/archive.js) exactly: "partial" = Zenodo published (DOI live,
// citable) but the Internet Archive mirror hasn't landed yet — never a
// mid-upload state the public site needs to render around.
export type ThesisStatus = "" | "uploading" | "pending" | "publishing" | "published" | "partial" | "failed";

export interface ProjectDocument {
  status: ThesisStatus;
  doi?: string;
  zenodoRecordId?: string;
  zenodoUrl?: string;
  archiveIdentifier?: string;
  archiveUrl?: string;
  archiveDownloadUrl?: string;
  downloadUrl?: string;
  r2Key?: string;
  fileName?: string;
  sizeBytes?: number;
  license?: string;
  error?: string;
  // archive.org validated the PDF and refused it (400 BadContent — its parser
  // found a syntax error in the file). That is a verdict on these BYTES, not a
  // transient failure: the same file will be refused identically every time.
  // The flag stops the scheduled mirror job from re-uploading it on every run,
  // and tells the editor to offer Replace instead of a retry that cannot work.
  // Cleared by setProjectDoc, since a fresh upload is a different file.
  mirrorRejected?: boolean;
  uploadedAt?: number;
  uploadedByUid?: string;
  uploadedByName?: string;
  approvedAt?: number;
  approvedByUid?: string;
  // When the current `publishing` claim was taken. The status alone is a lock
  // with no key: the publish routes set it, and every path back out of it —
  // success, failure, rollback — runs in the same request. A request that
  // never returns (Vercel kills the function at 60s, and a 100 MB PDF
  // streamed to Zenodo can reach that) therefore leaves the document locked
  // permanently, with upload, retry, reject AND remove all refusing to touch
  // it. Nobody can unstick it, including the admin.
  //
  // Stamping the claim makes it expire instead — see isPublishClaimStale in
  // lib/thesis/constants.ts. 0/absent means "no claim", which is also how
  // every document written before this field existed reads.
  publishingSince?: number;
}

/** One code link on a project.
 *
 * `label` is what the card writes beside the icon — a team that split its work
 * across repositories ("Mobile app", "Backend", "Firmware") needs to say which
 * is which, and a list of three identical "GitHub" rows says nothing. It is
 * optional on purpose: with no label the row reads "GitHub" exactly as the
 * single-repo card always has. */
export interface ProjectRepo {
  url: string;
  label?: string;
}

export interface Project {
  name: string;
  slug: string;
  category: string;
  gender: Gender;
  classYear: string;
  department: string; // Department.id, FK
  tracks: string[];
  sortOrder: number;
  description: string; // markdown
  // The project's code links. `repo` is the ORIGINAL single-link field and is
  // now a mirror of `repos[0].url`, kept in step by the create/update routes:
  // it is what every already-published R2 shard carries, so dropping it would
  // blank the repository row on every card until the next full republish.
  // Read `repos` and fall back to `repo`; write both.
  repo?: string;
  repos?: ProjectRepo[];
  supervisor?: string;
  team: ProjectTeamMember[];
  memberUids: Record<string, true>;
  // Denormalized from team[].studentId, kept in sync on every team edit —
  // Firestore's array-contains needs a scalar to match against, and `team`
  // holds full objects. This is what a profile page queries to find "the
  // graduation project this student is on" (no uid required yet, unlike
  // memberUids, so it works even for an unclaimed student record).
  memberStudentIds: string[];
  // The book, plus the two extras a team can choose to add beside it
  // (lib/thesis/constants.ts KIND_META). All three are optional and are
  // written exclusively by the server — firestore.rules pins them across a
  // client-side project edit.
  thesis?: ProjectDocument;
  proposal?: ProjectDocument;
  presentation?: ProjectDocument;
  createdAt: number;
  updatedAt: number;
}

export interface Profile {
  uid: string; // == doc id
  studentId: string; // Student doc id this account has claimed
  isAdmin?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type PendingType = "student" | "project-edit" | "member-request";
export type PendingStatus = "pending" | "approved" | "rejected";

export interface Pending {
  type: PendingType;
  status: PendingStatus;
  submittedByUid: string;
  submittedByEmail?: string;
  submittedByName?: string;
  payload: Record<string, unknown>;
  needsReview?: boolean; // set by the migration when a legacy payload couldn't be fully normalized
  reviewNote?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * settings/site — the one document that decides how a student's own
 * submission is handled. Server-written only (Admin SDK, /api/settings);
 * firestore.rules denies clients both read and write, so the public copy
 * travels over the cached GET on that route instead.
 *
 * `autoApprove: false` is the shipped behaviour and the default EVERY read
 * falls back to, including a failed one: a submission that sits in the review
 * queue when it didn't have to is an inconvenience, whereas an unreviewed
 * profile published because a Firestore read blipped is not recoverable by
 * the admin noticing later.
 */
export interface SiteSettings {
  // ON  — a student's own profile goes live the moment they save it, and they
  //       may create their own graduation project or join one in their cohort.
  // OFF — every profile waits in `pending` for the admin, and projects are
  //       created by the admin alone (the behaviour this site shipped with).
  autoApprove: boolean;
  updatedAt: number;
  updatedByUid?: string;
}

export type ProjectAuditAction =
  | "create"
  | "edit"
  // The project document is gone; this entry is not. /projectAudit is
  // append-only and lives OUTSIDE projects/{id}, so the trail survives the
  // thing it describes — which is the only reason a deletion can be
  // attributed after the fact.
  | "delete"
  | "approve"
  | "member-add"
  | "member-remove"
  | "thesis-upload"
  | "thesis-publish"
  | "thesis-reject"
  | "thesis-remove"
  | "proposal-upload"
  | "proposal-publish"
  | "proposal-reject"
  | "proposal-remove"
  | "presentation-upload"
  | "presentation-publish"
  | "presentation-reject"
  | "presentation-remove";

// One row of the tamper-evident trail (projectAudit/{projectId}/entries).
// Identity is recorded three ways on purpose — uid is the tamper-evident one
// (the server takes it from the verified token, never the request body), name
// is what the history pane shows, and email keeps the entry attributable if
// the student record is later renamed or deleted. `changes` carries the
// values, not just which fields moved, so the admin sees WHAT was rewritten.
export interface ProjectAuditEntry {
  at: number;
  uid: string;
  email?: string;
  name?: string;
  role?: "admin" | "member";
  action: ProjectAuditAction;
  changes?: { field: string; from: string; to: string }[];
  via?: string;
  // Pre-2026-07 entries used opaque from/to maps and carried no identity
  // beyond uid; the reader still renders them, just without a diff.
  from?: Record<string, unknown>;
  to?: Record<string, unknown>;
}

/**
 * usernames/{handle} — the reservation that makes Student.username unique.
 *
 * A uniqueness constraint Firestore does not have, built the way Firestore
 * builds one: the value itself is the document id, so claiming it is a
 * create-if-absent inside a transaction rather than a query whose result is
 * stale the instant it returns. Two students saving the same handle in the
 * same second cannot both win.
 *
 * A handle a student moves OFF is released, not kept — the same rule GitHub
 * applies to its own usernames. Renaming is deliberate, so the name goes back
 * in the pool and the next person may take it; nobody is squatting a name they
 * abandoned, and the person who left it can have it back if it is still there.
 *
 * The price is real and is the owner's decision: a link shared under the old
 * handle stops being a promise. Until someone else claims the name it still
 * lands on its old owner (their `slug`, which does not move, resolves it), and
 * once someone does claim it, it lands on THEM instead. Anyone handing out a
 * profile link after a rename should hand out the new one.
 */
export interface UsernameReservation {
  handle: string; // == doc id, already normalized (lower-case)
  studentId: string; // Student doc id (or, before approval, the pending id that becomes it)
  uid?: string; // the account that claimed it, when there is one
  createdAt: number;
  updatedAt: number;
}

export const COLLECTIONS = {
  students: "students",
  usernames: "usernames",
  departments: "departments",
  projects: "projects",
  profiles: "profiles",
  pending: "pending",
  projectAudit: "projectAudit",
  settings: "settings",
} as const;
