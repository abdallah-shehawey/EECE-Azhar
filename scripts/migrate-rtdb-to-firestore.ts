/**
 * RTDB -> Firestore migration. Rewrite-architecture-plan.md phase 1 / §9.1 step 2.
 *
 *   npm run migrate:rtdb-to-firestore              # dry-run (default, safe)
 *   npm run migrate:rtdb-to-firestore -- --commit   # writes, after review
 *
 * Same shape as the existing scripts/migrate-faculty-scope.js convention:
 * dry-run first, full backup before any write, fail loudly on anything that
 * can't be mapped rather than defaulting.
 *
 * What this does, in order:
 *  1. Reads students, projects, profiles, pending, departments, admins and
 *     projectAudit from RTDB and backs every node up to
 *     scripts/backup/<timestamp>/*.json.
 *  2. Validates gender + department on every student/project against the
 *     seeded departments collection — unmapped values fail the run.
 *  3. Mints a NEW opaque Firestore id for every student and every project
 *     (locally, no network round-trip) and builds an old-RTDB-key -> new-id
 *     map. This is the point where the old sort-order-and-name key scheme
 *     dies (Rewrite-architecture-plan.md §4.1) — nothing downstream may key
 *     off it again.
 *  4. Merges each student with its live profile overlay (profiles/{ownerUid})
 *     into ONE canonical students/{id} doc — the read path never reconciles
 *     two sources again (see lib/schema.ts header comment).
 *  5. Rewrites every project's team[] to point at the new student ids, using
 *     each team member's INNER `key` field (not the outer RTDB map key —
 *     those two disagree in real data; see the "team key mismatch" note in
 *     the printed report) to look up the map from step 3.
 *  6. Carries profiles/{uid} forward as the thin claim pointer the new
 *     schema wants, and pending/ + projectAudit/ largely as-is (pending gets
 *     a best-effort legacy-payload normalization pass; projectAudit nests
 *     under projects/{id}/entries/{id}).
 *
 * A "dangling team reference" (a team member whose key doesn't resolve to
 * any student) and a "needs-review pending submission" (a legacy payload
 * this script can't fully normalize) are both REAL findings in the current
 * dataset, not hypothetical error paths. Both print loudly and BLOCK
 * --commit until acknowledged with the matching --allow-* flag, because
 * silently dropping or guessing at either is a real person's data.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { scriptEnv } from "./lib/env";
import { adminDb } from "./lib/firebase-admin";
import type {
  Department,
  Pending,
  Profile,
  Project,
  ProjectAuditEntry,
  ProjectTeamMember,
  Student,
} from "../lib/schema";

const COMMIT = process.argv.includes("--commit");
const ALLOW_DANGLING_TEAM_REFS = process.argv.includes("--allow-dangling-team-refs");
const ALLOW_UNREVIEWED_PENDING = process.argv.includes("--allow-unreviewed-pending");

// ---- RTDB REST fetch --------------------------------------------------

async function rtdbGet<T>(nodePath: string): Promise<T | null> {
  if (!scriptEnv.rtdbUrl || !scriptEnv.rtdbSecret) {
    throw new Error(
      "FIREBASE_DATABASE_URL / FIREBASE_DB_SECRET are not set — see .env.example."
    );
  }
  const base = scriptEnv.rtdbUrl.endsWith("/") ? scriptEnv.rtdbUrl : `${scriptEnv.rtdbUrl}/`;
  const res = await fetch(`${base}${nodePath}.json?auth=${scriptEnv.rtdbSecret}`);
  if (!res.ok) throw new Error(`RTDB read failed for ${nodePath}: ${res.status} ${res.statusText}`);
  return (await res.json()) as T | null;
}

// ---- department fuzzy-match, ported from scripts/migrate-faculty-scope.js ----

const ECE_VARIANTS = new Set([
  "electronics and communication engineering",
  "electronics and communications engineering",
  "electronics and communication",
  "electronics and communications",
  "electronics communication engineering",
  "electronics communications engineering",
  "eece",
  "ece",
]);
function fuzzyMapDepartment(raw: unknown): string | null {
  const t = String(raw ?? "").trim();
  if (!t) return null;
  const k = t
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (ECE_VARIANTS.has(k)) return "ece";
  return null;
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || randomUUID().slice(0, 8)
  );
}

// RTDB student/project keys look like "0007_AhmedAbdulhameed" — the numeric
// prefix IS today's sort order, just encoded where it shouldn't be. §4.1.
function sortOrderFromLegacyKey(key: string, fallbackIndex: number): number {
  const m = /^(\d+)_/.exec(key);
  return m ? parseInt(m[1], 10) : fallbackIndex;
}

type Report = {
  danglingTeamRefs: { projectKey: string; outerKey: string }[];
  unreviewedPending: { pendingKey: string; reason: string }[];
  warnings: string[];
};

// This whole file reads raw, loosely-shaped legacy RTDB JSON (the reason it
// exists at all is to give that data real types on the way into Firestore),
// so `any` shows up wherever a record hasn't been validated/typed yet.
/* eslint-disable @typescript-eslint/no-explicit-any */

async function main() {
  console.log(COMMIT ? "=== COMMIT RUN ===" : "=== DRY RUN (default — pass --commit to write) ===");

  // 1. Fetch + backup ----------------------------------------------------
  const [rtdbStudents, rtdbProjects, rtdbProfiles, rtdbPending, rtdbDepartments, rtdbAdmins, rtdbAudit] =
    await Promise.all([
      rtdbGet<Record<string, any>>("students"),
      rtdbGet<Record<string, any>>("projects"),
      rtdbGet<Record<string, any>>("profiles"),
      rtdbGet<Record<string, any>>("pending"),
      rtdbGet<Record<string, any>>("departments"),
      rtdbGet<Record<string, boolean>>("admins"),
      rtdbGet<Record<string, Record<string, any>>>("projectAudit"),
    ]);

  const backupDir = path.join(__dirname, "backup", new Date().toISOString().replace(/[:.]/g, "-"));
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = {
    students: rtdbStudents ?? {},
    projects: rtdbProjects ?? {},
    profiles: rtdbProfiles ?? {},
    pending: rtdbPending ?? {},
    departments: rtdbDepartments ?? {},
    admins: rtdbAdmins ?? {},
    projectAudit: rtdbAudit ?? {},
  };
  for (const [name, data] of Object.entries(backup)) {
    fs.writeFileSync(path.join(backupDir, `${name}.json`), JSON.stringify(data, null, 2));
  }
  console.log(`Backed up ${Object.keys(backup).length} RTDB nodes to ${backupDir}`);

  const report: Report = { danglingTeamRefs: [], unreviewedPending: [], warnings: [] };

  // 2. Departments ---------------------------------------------------------
  const departments = new Map<string, Department>();
  for (const [id, d] of Object.entries(rtdbDepartments ?? {})) {
    departments.set(id, {
      id,
      nameEn: d.nameEn,
      nameAr: d.nameAr,
      short: d.short ?? "",
      group: d.group,
      genders: d.genders ?? [],
      tracks: d.tracks ?? [],
      active: d.active !== false,
      order: d.order ?? 0,
    });
  }
  if (departments.size === 0) {
    throw new Error("No departments found in RTDB — refusing to run. Seed departments/ first.");
  }

  // 3. Mint new ids + validate students -------------------------------------
  const studentIdMap = new Map<string, string>(); // old RTDB key -> new Firestore id
  const students: { id: string; doc: Student }[] = [];
  const studentKeys = Object.keys(rtdbStudents ?? {});

  for (const [i, oldKey] of studentKeys.entries()) {
    const s = (rtdbStudents as Record<string, any>)[oldKey];
    const newId = adminDb.collection("students").doc().id;
    studentIdMap.set(oldKey, newId);

    if (s.gender !== "male" && s.gender !== "female") {
      throw new Error(`Student ${oldKey} has an invalid/missing gender: ${JSON.stringify(s.gender)}`);
    }
    if (!departments.has(s.department)) {
      throw new Error(`Student ${oldKey} references unknown department "${s.department}"`);
    }

    // Merge in the live profile overlay, if this record has been claimed.
    const profile = s.ownerUid ? (rtdbProfiles as Record<string, any> | null)?.[s.ownerUid] : null;
    if (s.ownerUid && !profile) {
      report.warnings.push(`Student ${oldKey} has ownerUid ${s.ownerUid} but no matching profiles/ entry — kept unclaimed fields only.`);
    }

    const merged = { ...s, ...(profile ?? {}) };

    students.push({
      id: newId,
      doc: {
        name: merged.name,
        gender: merged.gender,
        classYear: String(merged.classYear),
        department: merged.department,
        tracks: merged.tracks ?? [],
        sortOrder: sortOrderFromLegacyKey(oldKey, i),
        slug: slugify(merged.name ?? oldKey),
        photo: merged.photo || undefined,
        cover: merged.cover || undefined,
        color: merged.color || undefined,
        email: merged.email || undefined,
        skills: merged.skills ?? undefined,
        social: merged.social ?? undefined,
        ownerUid: s.ownerUid || undefined,
        claimed: !!s.ownerUid,
        createdAt: profile?.createdAt ?? Date.now(),
        updatedAt: profile?.updatedAt ?? Date.now(),
      },
    });
  }

  // 4. Projects — rewrite team[] via the INNER key, not the outer map key ---
  const projectIdMap = new Map<string, string>();
  const projects: { id: string; doc: Project }[] = [];
  // Deterministic order since RTDB project keys carry no sequence info.
  const projectKeys = Object.keys(rtdbProjects ?? {}).sort();

  for (const [i, oldKey] of projectKeys.entries()) {
    const p = (rtdbProjects as Record<string, any>)[oldKey];
    const newId = adminDb.collection("projects").doc().id;
    projectIdMap.set(oldKey, newId);

    if (p.gender !== "male" && p.gender !== "female") {
      throw new Error(`Project ${oldKey} has an invalid/missing gender: ${JSON.stringify(p.gender)}`);
    }
    if (!departments.has(p.department)) {
      throw new Error(`Project ${oldKey} references unknown department "${p.department}"`);
    }

    const team: ProjectTeamMember[] = [];
    for (const [outerKey, member] of Object.entries<any>(p.team ?? {})) {
      const innerKey: string | undefined = member.key;
      const studentId = innerKey ? studentIdMap.get(innerKey) : undefined;
      if (!studentId) {
        report.danglingTeamRefs.push({ projectKey: oldKey, outerKey });
        continue; // dropped unless --allow-dangling-team-refs is passed at commit time
      }
      team.push({
        studentId,
        name: member.name,
        leader: !!member.leader,
        uid: member.uid || undefined,
      });
    }

    projects.push({
      id: newId,
      doc: {
        name: p.name,
        slug: slugify(p.name ?? oldKey),
        category: p.category ?? "",
        icon: p.icon || undefined,
        gender: p.gender,
        classYear: String(p.classYear),
        department: p.department,
        tracks: p.tracks ?? [],
        sortOrder: i,
        description: p.description ?? "",
        repo: p.repo || undefined,
        supervisor: p.supervisor || undefined,
        team,
        memberUids: p.memberUids ?? {},
        memberStudentIds: team.map((m) => m.studentId),
        thesis: p.thesis ?? undefined,
        proposal: p.proposal ?? undefined,
        createdAt: p.createdAt ?? Date.now(),
        updatedAt: p.updatedAt ?? Date.now(),
      },
    });
  }

  // 4b. Denormalize each team member's graduationProject (lib/schema.ts) —
  // the field a profile page reads its GP tab from off a single Firestore
  // read. Done here, once, rather than left for the first edit to populate.
  {
    const studentById = new Map(students.map((s) => [s.id, s]));
    for (const p of projects) {
      for (const m of p.doc.team) {
        const entry = studentById.get(m.studentId);
        if (entry) {
          entry.doc.graduationProject = { id: p.id, name: p.doc.name, category: p.doc.category, icon: p.doc.icon };
        }
      }
    }
  }

  // 5. Profiles — thin claim pointer ----------------------------------------
  const profiles: { uid: string; doc: Profile }[] = [];
  for (const [uid, prof] of Object.entries<any>(rtdbProfiles ?? {})) {
    const studentOldKey = studentKeys.find((k) => (rtdbStudents as any)[k].ownerUid === uid);
    if (!studentOldKey) {
      report.warnings.push(`profiles/${uid} has no student pointing back at it via ownerUid — skipped.`);
      continue;
    }
    profiles.push({
      uid,
      doc: {
        uid,
        studentId: studentIdMap.get(studentOldKey)!,
        isAdmin: (rtdbAdmins ?? {})[uid] === true,
        createdAt: prof.createdAt ?? Date.now(),
        updatedAt: prof.updatedAt ?? Date.now(),
      },
    });
  }

  // 6. Pending — best-effort normalize legacy payloads ----------------------
  const pendingDocs: { id: string; doc: Pending }[] = [];
  for (const [oldKey, entry] of Object.entries<any>(rtdbPending ?? {})) {
    const payload = { ...entry.payload };
    let needsReview = false;
    let reviewNote = "";

    if (payload.department && !departments.has(payload.department)) {
      const mapped = fuzzyMapDepartment(payload.department);
      if (mapped) {
        payload.department = mapped;
      } else {
        needsReview = true;
        reviewNote = `Unmapped legacy department string: "${payload.department}"`;
      }
    }
    if (payload.university !== undefined) delete payload.university;
    if (payload.faculty !== undefined) delete payload.faculty;

    if (needsReview) {
      report.unreviewedPending.push({ pendingKey: oldKey, reason: reviewNote });
    }

    pendingDocs.push({
      id: adminDb.collection("pending").doc().id,
      doc: {
        type: entry.type,
        status: entry.status,
        submittedByUid: entry.submittedByUid,
        submittedByEmail: entry.submittedByEmail || undefined,
        submittedByName: entry.submittedByName || undefined,
        payload,
        needsReview: needsReview || undefined,
        reviewNote: needsReview ? reviewNote : undefined,
        createdAt: entry.createdAt ?? Date.now(),
        updatedAt: entry.updatedAt ?? Date.now(),
      },
    });
  }

  // 7. projectAudit — nest under projects/{id}/entries/{id} -----------------
  const auditEntries: { projectId: string; entryId: string; doc: ProjectAuditEntry }[] = [];
  for (const [oldProjectKey, entries] of Object.entries(rtdbAudit ?? {})) {
    const projectId = projectIdMap.get(oldProjectKey);
    if (!projectId) {
      report.warnings.push(`projectAudit/${oldProjectKey} references a project that no longer exists — skipped.`);
      continue;
    }
    for (const [entryId, e] of Object.entries<any>(entries)) {
      auditEntries.push({
        projectId,
        entryId,
        doc: { at: e.at, uid: e.uid, action: e.action, from: e.from, to: e.to },
      });
    }
  }

  // ---- report ----------------------------------------------------------
  console.log("\n--- Plan ---");
  console.log(`departments : ${departments.size}`);
  console.log(`students    : ${students.length}`);
  console.log(`projects    : ${projects.length}`);
  console.log(`profiles    : ${profiles.length}`);
  console.log(`pending     : ${pendingDocs.length}`);
  console.log(`audit entries: ${auditEntries.length}`);

  if (report.warnings.length) {
    console.log("\n--- Warnings (non-blocking) ---");
    for (const w of report.warnings) console.log(`  ! ${w}`);
  }

  let blocked = false;
  if (report.danglingTeamRefs.length) {
    console.log("\n--- DANGLING TEAM REFERENCES (blocks --commit) ---");
    for (const d of report.danglingTeamRefs) {
      console.log(`  x project "${d.projectKey}" team entry "${d.outerKey}" does not resolve to any student.`);
    }
    console.log("  Fix the source data, or re-run with --allow-dangling-team-refs to drop these entries.");
    if (!ALLOW_DANGLING_TEAM_REFS) blocked = true;
  }
  if (report.unreviewedPending.length) {
    console.log("\n--- PENDING SUBMISSIONS NEEDING REVIEW (blocks --commit) ---");
    for (const p of report.unreviewedPending) {
      console.log(`  x pending/${p.pendingKey}: ${p.reason}`);
    }
    console.log("  These migrate with needsReview:true so an admin resolves them by hand,");
    console.log("  or re-run with --allow-unreviewed-pending to proceed anyway.");
    if (!ALLOW_UNREVIEWED_PENDING) blocked = true;
  }

  console.log("\n--- Sample transformed records ---");
  console.log(JSON.stringify(students[0], null, 2));
  console.log(JSON.stringify(projects[0], null, 2));

  if (!COMMIT) {
    console.log("\nDry run complete. Re-run with --commit to write (after resolving anything blocking above).");
    return;
  }
  if (blocked) {
    console.error("\nRefusing to commit — see blocking findings above.");
    process.exitCode = 1;
    return;
  }

  // ---- commit ------------------------------------------------------------
  console.log("\nWriting to Firestore...");
  let batch = adminDb.batch();
  let opsInBatch = 0;
  let totalWrites = 0;
  const flush = async () => {
    if (opsInBatch === 0) return;
    await batch.commit();
    totalWrites += opsInBatch;
    batch = adminDb.batch();
    opsInBatch = 0;
  };
  const set = async (ref: FirebaseFirestore.DocumentReference, data: object) => {
    batch.set(ref, data);
    opsInBatch += 1;
    if (opsInBatch >= 450) await flush(); // stay under Firestore's 500-op batch limit
  };

  for (const d of departments.values()) await set(adminDb.collection("departments").doc(d.id), d);
  for (const s of students) await set(adminDb.collection("students").doc(s.id), s.doc);
  for (const p of projects) await set(adminDb.collection("projects").doc(p.id), p.doc);
  for (const p of profiles) await set(adminDb.collection("profiles").doc(p.uid), p.doc);
  for (const p of pendingDocs) await set(adminDb.collection("pending").doc(p.id), p.doc);
  for (const a of auditEntries) {
    await set(
      adminDb.collection("projectAudit").doc(a.projectId).collection("entries").doc(a.entryId),
      a.doc
    );
  }
  await flush();

  const idMapPath = path.join(backupDir, "id-map.json");
  fs.writeFileSync(
    idMapPath,
    JSON.stringify(
      {
        students: Object.fromEntries(studentIdMap),
        projects: Object.fromEntries(projectIdMap),
      },
      null,
      2
    )
  );

  console.log(`\nDone. ${totalWrites} Firestore writes. Old-key -> new-id map saved to ${idMapPath}`);
}

main().catch((err) => {
  console.error("\nMigration failed:", err);
  process.exitCode = 1;
});
