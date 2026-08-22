// The publish pipeline — Rewrite-architecture-plan.md §5. Firestore is the
// source of truth; this rewrites the derived, static R2 projection the
// public site actually reads. Never call this from a public request path —
// only from an admin action or the debounced publisher (§5.5).
//
// Takes its Firestore + R2 clients as parameters rather than importing them,
// so the exact same logic runs from a Next.js API route (lib/firebase/admin.ts
// + lib/r2.server.ts, both server-only-guarded) and from standalone scripts
// (scripts/lib/firebase-admin.ts + scripts/lib/r2.ts, which can't import
// anything "server-only"-guarded — see scripts/lib/env.ts for why).
import { FieldPath, type Firestore } from "firebase-admin/firestore";
import type { S3Client } from "@aws-sdk/client-s3";
import { R2_KEYS } from "../r2-keys";
import { deleteJson, getJson, putJson } from "./r2-json";
import {
  emptyManifest,
  scopeKey,
  type CohortScope,
  type Manifest,
  type ProjectCard,
  type PublicDocument,
  type SearchEntry,
  type StudentCard,
} from "../manifest";
import type { Department, Gender, Project, ProjectDocument, SocialLinks, Student } from "../schema";
import { COLLECTIONS } from "../schema";

export interface PublishDeps {
  db: Firestore;
  r2: S3Client;
  bucket: string;
}

export interface PublishResult {
  scopesProcessed: CohortScope[];
  scopesSkipped: { scope: CohortScope; reason: string }[];
  manifest: Manifest;
}

/** Keep only the links that actually have a value. The profile editor writes
 * every platform key on every save (blank ones included), and an empty string
 * on a card is just bytes the grid then has to skip — so the shard carries
 * the populated links or no `social` key at all. */
function compactSocial(social: SocialLinks | undefined): SocialLinks | undefined {
  if (!social) return undefined;
  const out: SocialLinks = {};
  for (const [platform, value] of Object.entries(social) as [keyof SocialLinks, unknown][]) {
    const v = typeof value === "string" ? value.trim() : "";
    if (v) out[platform] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function toStudentCard(id: string, s: Student): StudentCard {
  return {
    id,
    name: s.name,
    slug: s.slug,
    // Omitted entirely for a record written before handles existed, rather
    // than mirrored as "" — the profile renders the line only when there is
    // one, and an empty string would draw a bare "@".
    ...(s.username ? { username: s.username } : {}),
    photo: s.photo,
    department: s.department,
    tracks: s.tracks ?? [],
    // Same reason `tracks` is here: the profile paints from this shard, so a
    // list that only arrived with the on-open Firestore top-up appeared a beat
    // after the page had finished — the Skills block dropped in under a
    // profile the reader was already looking at. Omitted when empty so a
    // student with no skills costs the shard nothing.
    ...(s.skills?.length ? { skills: s.skills } : {}),
    color: s.color,
    social: compactSocial(s.social),
  };
}

/** Only the fields a reader needs to open or cite a document — never the
 * server-side bookkeeping (r2Key, uploadedByUid, error). A document that
 * isn't live yet has nothing for the public card to say, so it isn't
 * mirrored at all: the team's editor reads the live Firestore doc for that. */
function toPublicDocument(d: ProjectDocument | undefined): PublicDocument | undefined {
  if (!d) return undefined;
  // A `publishing` claim on a document that already has a DOI is the
  // archive.org leg running, not a change in what the reader can do: the
  // record is minted and citable throughout. Treating it as not-live would
  // take a published book OFF the public card for as long as the claim is
  // held — and a claim outlives its request by design (a killed function
  // leaves one standing until it goes stale, see isPublishClaimStale). It is
  // published-minus-the-mirror, which is exactly what `partial` means.
  const inFlightMirror = d.status === "publishing" && !!d.doi;
  if (d.status !== "published" && d.status !== "partial" && !inFlightMirror) return undefined;
  const out: PublicDocument = { status: inFlightMirror ? "partial" : d.status };
  if (d.doi) out.doi = d.doi;
  if (d.zenodoUrl) out.zenodoUrl = d.zenodoUrl;
  if (d.archiveUrl) out.archiveUrl = d.archiveUrl;
  if (d.archiveDownloadUrl) out.archiveDownloadUrl = d.archiveDownloadUrl;
  if (d.downloadUrl) out.downloadUrl = d.downloadUrl;
  if (d.fileName) out.fileName = d.fileName;
  if (d.sizeBytes) out.sizeBytes = d.sizeBytes;
  return out;
}

function toProjectCard(id: string, p: Project, photoByStudentId: Map<string, string | undefined>): ProjectCard {
  const docs: NonNullable<ProjectCard["docs"]> = {};
  for (const kind of ["thesis", "proposal", "presentation"] as const) {
    const pub = toPublicDocument(p[kind]);
    if (pub) docs[kind] = pub;
  }
  return {
    id,
    name: p.name,
    slug: p.slug,
    category: p.category,
    department: p.department,
    tracks: p.tracks ?? [],
    memberCount: p.team?.length ?? 0,
    team: (p.team ?? []).map((m) => ({
      studentId: m.studentId,
      name: m.name,
      photo: photoByStudentId.get(m.studentId),
      leader: m.leader,
    })),
    // Read off the projection rather than re-testing the status: the badge and
    // the links must agree about whether there is a book, and they only do
    // that if one function decides it.
    hasThesis: !!docs.thesis,
    memberUids: p.memberUids ?? {},
    description: p.description || undefined,
    supervisor: p.supervisor || undefined,
    repo: p.repo || undefined,
    // Normalised here so the front end gets one shape: a project saved before
    // the list existed carries only `repo`, and every card would otherwise need
    // to know that.
    repos: p.repos?.length ? p.repos : p.repo ? [{ url: p.repo }] : undefined,
    docs: Object.keys(docs).length ? docs : undefined,
  };
}

// Firestore 'in' queries cap at 30 values — chunk accordingly.
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Batch-resolve {studentId: photo} for every team member across a set of
 * projects — cheap (a handful of `in` queries per publish run) versus one
 * read per member, and keeps the grid's team-photo pills (script.js) working
 * without the old frontend ever touching Firestore on the read path. */
async function resolveTeamPhotos(
  db: Firestore,
  projects: Project[]
): Promise<Map<string, string | undefined>> {
  const ids = [...new Set(projects.flatMap((p) => (p.team ?? []).map((m) => m.studentId)))];
  const out = new Map<string, string | undefined>();
  for (const group of chunk(ids, 30)) {
    if (!group.length) continue;
    const snap = await db
      .collection(COLLECTIONS.students)
      .where(FieldPath.documentId(), "in", group)
      .get();
    for (const doc of snap.docs) out.set(doc.id, (doc.data() as Student).photo);
  }
  return out;
}

/** Discover every (gender, classYear, department) combo that currently has
 * at least one student or project. Only used for a full ("all") rebuild —
 * the debounced publisher always works off explicit dirty scopes instead,
 * to stay off this O(collection size) path. */
async function discoverAllScopes(db: Firestore): Promise<CohortScope[]> {
  const seen = new Map<string, CohortScope>();
  for (const collection of [COLLECTIONS.students, COLLECTIONS.projects]) {
    const snap = await db.collection(collection).select("gender", "classYear", "department").get();
    for (const doc of snap.docs) {
      const d = doc.data() as { gender: Gender; classYear: string; department: string };
      const scope: CohortScope = { gender: d.gender, classYear: d.classYear, department: d.department };
      seen.set(scopeKey(scope), scope);
    }
  }
  return [...seen.values()];
}

export async function runPublish(
  deps: PublishDeps,
  scopes: CohortScope[] | "all"
): Promise<PublishResult> {
  const { db, r2, bucket } = deps;

  const [deptSnap, existingManifest] = await Promise.all([
    db.collection(COLLECTIONS.departments).get(),
    getJson<Manifest>(r2, bucket, R2_KEYS.manifest),
  ]);
  const departments = deptSnap.docs.map((d) => d.data() as Department);
  const departmentIds = new Set(departments.map((d) => d.id));

  const manifest: Manifest = existingManifest ?? emptyManifest();
  manifest.departments = departments;

  const dirtyScopes = scopes === "all" ? await discoverAllScopes(db) : scopes;

  const scopesProcessed: CohortScope[] = [];
  const scopesSkipped: { scope: CohortScope; reason: string }[] = [];
  // Per-gender patch lists for the search index (§5.1) — replaces just the
  // entries for the scopes touched this run, never a full rebuild.
  const searchPatch = new Map<Gender, { removeDeptYear: Set<string>; add: SearchEntry[] }>();
  // Cohorts the self-heal below finds have gone to zero students. Their search
  // entries always go; their shard files go only when no project is left
  // behind either — see there.
  const emptied: { scope: CohortScope; dropShards: boolean }[] = [];

  for (const scope of dirtyScopes) {
    const dept = departments.find((d) => d.id === scope.department);
    if (!dept) {
      scopesSkipped.push({ scope, reason: `unknown department "${scope.department}"` });
      continue;
    }
    if (!dept.genders.includes(scope.gender)) {
      scopesSkipped.push({ scope, reason: `department "${scope.department}" does not offer gender "${scope.gender}"` });
      continue;
    }

    if (!manifest.classYears.includes(scope.classYear)) {
      manifest.classYears = [...manifest.classYears, scope.classYear].sort();
    }

    const [studentSnap, projectSnap] = await Promise.all([
      db
        .collection(COLLECTIONS.students)
        .where("gender", "==", scope.gender)
        .where("classYear", "==", scope.classYear)
        .where("department", "==", scope.department)
        .orderBy("sortOrder")
        .get(),
      db
        .collection(COLLECTIONS.projects)
        .where("gender", "==", scope.gender)
        .where("classYear", "==", scope.classYear)
        .where("department", "==", scope.department)
        .orderBy("sortOrder")
        .get(),
    ]);

    const studentCards = studentSnap.docs.map((d) => toStudentCard(d.id, d.data() as Student));
    const projects = projectSnap.docs.map((d) => d.data() as Project);
    const photoByStudentId = await resolveTeamPhotos(db, projects);
    const projectCards = projectSnap.docs.map((d) =>
      toProjectCard(d.id, d.data() as Project, photoByStudentId)
    );

    await Promise.all([
      putJson(r2, bucket, R2_KEYS.index(scope.gender, scope.classYear, scope.department), studentCards, {
        cache: "immutable",
      }),
      putJson(r2, bucket, R2_KEYS.projects(scope.gender, scope.classYear, scope.department), projectCards, {
        cache: "immutable",
      }),
    ]);

    manifest.cohorts[scope.gender] ??= {};
    manifest.cohorts[scope.gender][scope.classYear] ??= {};
    const prevEntry = manifest.cohorts[scope.gender][scope.classYear][scope.department];
    manifest.cohorts[scope.gender][scope.classYear][scope.department] = {
      n: studentCards.length,
      rev: (prevEntry?.rev ?? 0) + 1,
    };

    const patch = searchPatch.get(scope.gender) ?? { removeDeptYear: new Set<string>(), add: [] };
    patch.removeDeptYear.add(`${scope.department}|${scope.classYear}`);
    patch.add.push(
      ...studentSnap.docs.map((d) => {
        const s = d.data() as Student;
        return { id: d.id, name: s.name, dept: s.department, year: s.classYear } satisfies SearchEntry;
      })
    );
    searchPatch.set(scope.gender, patch);

    scopesProcessed.push(scope);
  }

  // Self-healing recompute: refresh `n` via count() for every combo the
  // manifest already knows about (not just this run's dirty scopes) — cheap
  // (~one aggregation query per combo) and means two admins racing can't
  // leave a stale count behind (§5.4).
  for (const gender of Object.keys(manifest.cohorts) as Gender[]) {
    for (const classYear of Object.keys(manifest.cohorts[gender])) {
      for (const department of Object.keys(manifest.cohorts[gender][classYear])) {
        if (!departmentIds.has(department)) continue;
        const agg = await db
          .collection(COLLECTIONS.students)
          .where("gender", "==", gender)
          .where("classYear", "==", classYear)
          .where("department", "==", department)
          .count()
          .get();
        const n = agg.data().count;
        if (n === 0) {
          delete manifest.cohorts[gender][classYear][department];
          // Whether the SHARDS may go is a stricter question than whether the
          // manifest entry may — `n` counts students, and a cohort can hold
          // projects with no student cards behind them. Deleting
          // projects/{…}.json on a student count alone would destroy the only
          // published copy of those.
          const projectCount = (
            await db
              .collection(COLLECTIONS.projects)
              .where("gender", "==", gender)
              .where("classYear", "==", classYear)
              .where("department", "==", department)
              .count()
              .get()
          ).data().count;
          emptied.push({
            scope: { gender: gender as Gender, classYear, department },
            dropShards: projectCount === 0,
          });
        } else {
          manifest.cohorts[gender][classYear][department].n = n;
        }
      }
    }
  }

  // Drop class years that no longer hold a single department, and rebuild
  // `classYears` from what is actually left.
  //
  // Both were append-only: a year was added the first time any cohort used it
  // and never removed, so `cohorts.female["2022"] = {}` and a `classYears`
  // entry survived every student in that year being deleted. Nothing reads
  // `classYears` (script.js walks `cohorts[gender]` and derives its filters
  // from the students it loaded), and an empty year contributes nothing to
  // that walk — so this was invisible rather than harmful. It still meant the
  // manifest kept a growing list of years the site has no people for, which is
  // exactly the sort of drift that makes the file untrustworthy later.
  for (const gender of Object.keys(manifest.cohorts) as Gender[]) {
    for (const classYear of Object.keys(manifest.cohorts[gender])) {
      if (!Object.keys(manifest.cohorts[gender][classYear]).length) {
        delete manifest.cohorts[gender][classYear];
      }
    }
  }
  manifest.classYears = [
    ...new Set(
      (Object.keys(manifest.cohorts) as Gender[]).flatMap((g) => Object.keys(manifest.cohorts[g]))
    ),
  ].sort();

  // A cohort that just lost its last student has to be un-published, not
  // merely un-listed.
  //
  // Dropping the manifest entry above is only half of it, and the missing half
  // was visible on the live site: discoverAllScopes() derives its work list
  // from the students and projects that EXIST, so an empty cohort is never a
  // dirty scope, never processed, and therefore never contributes to
  // `removeDeptYear` below — leaving its people in search/{gender}.json
  // through every subsequent publish, `--scope=all` included. They stayed
  // searchable on the public site indefinitely. (Found with an entry that had
  // been sitting in the live search index for thirteen days.) Their
  // index/ and projects/ shards were stranded in the bucket for the same
  // reason.
  //
  // Both are handled here rather than in the loop above because this is the
  // only place that knows a cohort is empty: the count() is the authority, and
  // it is exactly the condition that removes the manifest entry.
  for (const { scope, dropShards } of emptied) {
    if (dropShards) {
      await Promise.all([
        deleteJson(r2, bucket, R2_KEYS.index(scope.gender, scope.classYear, scope.department)),
        deleteJson(r2, bucket, R2_KEYS.projects(scope.gender, scope.classYear, scope.department)),
      ]);
    }
    const patch = searchPatch.get(scope.gender) ?? { removeDeptYear: new Set<string>(), add: [] };
    // No `add` — that is the point. The entries for this dept|year are dropped
    // and nothing replaces them. Unconditional, unlike the shards above: the
    // search index only ever holds students, so zero students means nothing of
    // this cohort belongs in it either way.
    patch.removeDeptYear.add(`${scope.department}|${scope.classYear}`);
    searchPatch.set(scope.gender, patch);
  }

  // Patch (not rebuild) search/{gender}.json for every touched gender.
  for (const [gender, patch] of searchPatch.entries()) {
    const existing = (await getJson<SearchEntry[]>(r2, bucket, R2_KEYS.search(gender))) ?? [];
    const kept = existing.filter((e) => !patch.removeDeptYear.has(`${e.dept}|${e.year}`));
    const next = [...kept, ...patch.add];
    await putJson(r2, bucket, R2_KEYS.search(gender), next, { cache: "short" });
  }

  manifest.generatedAt = Date.now();
  await putJson(r2, bucket, R2_KEYS.manifest, manifest, { cache: "short" });

  return { scopesProcessed, scopesSkipped, manifest };
}
