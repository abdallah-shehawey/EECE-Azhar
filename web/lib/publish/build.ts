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
import type { Firestore } from "firebase-admin/firestore";
import type { S3Client } from "@aws-sdk/client-s3";
import { R2_KEYS } from "../r2-keys";
import { getJson, putJson } from "./r2-json";
import {
  emptyManifest,
  scopeKey,
  type CohortScope,
  type Manifest,
  type ProjectCard,
  type SearchEntry,
  type StudentCard,
} from "../manifest";
import type { Department, Gender, Project, Student } from "../schema";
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

function toStudentCard(id: string, s: Student): StudentCard {
  return {
    id,
    name: s.name,
    slug: s.slug,
    photo: s.photo,
    department: s.department,
    tracks: s.tracks ?? [],
    color: s.color,
  };
}

function toProjectCard(id: string, p: Project): ProjectCard {
  return {
    id,
    name: p.name,
    slug: p.slug,
    category: p.category,
    icon: p.icon,
    department: p.department,
    tracks: p.tracks ?? [],
    memberCount: p.team?.length ?? 0,
    hasThesis: p.thesis?.status === "published" || p.thesis?.status === "partial",
  };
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
    const projectCards = projectSnap.docs.map((d) => toProjectCard(d.id, d.data() as Project));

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
        } else {
          manifest.cohorts[gender][classYear][department].n = n;
        }
      }
    }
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
