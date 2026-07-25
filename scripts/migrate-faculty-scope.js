/**
 * Faculty-scope-spec.md §7 migration, steps 3–6 (steps 1 and 2 are separate
 * scripts: audit-gender.js and seed-departments.js — run both, --commit the
 * seed, and review the audit BEFORE this one).
 *
 *   node scripts/migrate-faculty-scope.js <DB_URL> <DB_SECRET>            # dry-run
 *   node scripts/migrate-faculty-scope.js <DB_URL> <DB_SECRET> --commit   # writes
 *
 * What it does:
 *  • Backs up /students, /profiles, /projects and /departments to
 *    scripts/backup/ before any write.
 *  • Requires /departments/ece to already exist (run seed-departments.js
 *    --commit first) — refuses to run otherwise.
 *  • Students AND live profiles (a live profile REPLACES its /students card at
 *    read time — see mergeStudentSources() in script.js — so both must move
 *    together or a claimed profile keeps showing the pre-migration string):
 *      - department: free-text string → department id, via a fuzzy match
 *        against known spellings (all current records are one canonical
 *        string, but pre-normalisation variants are covered too).
 *        Anything that doesn't map FAILS THE RUN — no defaulting.
 *      - university / faculty fields are deleted (SITE.university /
 *        SITE.facultyByGender in the spec's lib/site.ts are the replacement;
 *        the front-end already falls back to the same literal strings when
 *        these fields are absent, so display is unaffected).
 *  • Projects: every record gets gender:"male", department:"ece",
 *    classYear:"2026" stamped (all current projects are boys' EECE 2026 —
 *    same fact migrate-projects.js already relied on), and university/faculty
 *    deleted.
 *  • departments/ece/tracks is set to the de-duped canonical track vocabulary
 *    (via the SAME normalizeTrack() logic as normalize-data.js — copied
 *    verbatim below) found across /students, /profiles and /projects. Every
 *    other department keeps whatever seed-departments.js gave it (empty by
 *    default).
 *
 * A dry-run prints exactly what would change, and lists any unmapped
 * department strings loudly, so it can be reviewed before --commit.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");

if (!dbUrl || !dbSecret) {
  console.error("Usage: node scripts/migrate-faculty-scope.js <DB_URL> <DB_SECRET> [--commit]");
  process.exit(1);
}
const baseUrl = dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`;

// ---- Department mapping (§7 step 3) ------------------------------------------
// Known spellings that resolve to "ece" — the only department any current
// record can belong to. Add more variants here if the run reports an unmapped
// value; do NOT make this silently default.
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
function mapDepartmentToId(raw) {
  const t = String(raw || "").trim();
  if (!t) return null;
  const k = t.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  if (ECE_VARIANTS.has(k)) return "ece";
  return null;
}

// ---- Track canonicalisation (copied verbatim from scripts/normalize-data.js,
// so departments/ece/tracks is seeded by the exact same logic the spec names).
function normalizeTrack(raw) {
  const t = String(raw || "").trim();
  if (!t) return [];
  const k = t.toLowerCase().replace(/\s*&\s*/g, " and ").replace(/\s+/g, " ").trim();

  if (
    k === "digital design and verification" ||
    k === "digital ic design and verification" ||
    k === "digital design verification"
  ) {
    return ["Digital IC Design", "ASIC Verification"];
  }
  if (
    k === "digital design" ||
    k === "digital ic design" ||
    k === "digital" ||
    k === "ic design"
  ) {
    return ["Digital IC Design"];
  }
  if (
    k === "verification" ||
    k === "asic verification" ||
    k === "digital verification" ||
    k === "ic verification"
  ) {
    return ["ASIC Verification"];
  }
  if (k === "embedded linux") return ["Embedded Linux"];
  if (k === "embedded system" || k === "embedded systems" || k === "embedded") {
    return ["Embedded Systems"];
  }
  if (k === "network security") return ["Network Security"];
  if (k === "network engineer" || k === "network engineering") {
    return ["Network Engineering"];
  }

  const KNOWN = {
    ai: "AI",
    "machine learning": "Machine Learning",
    "data science": "Data Science",
    devops: "DevOps",
    "cloud computing": "Cloud Computing",
    "cyber security": "Cyber Security",
    "software testing": "Software Testing",
    qa: "QA",
    "ui/ux": "UI/UX",
    "game development": "Game Development",
    robotics: "Robotics",
    iot: "IoT",
    automotive: "Automotive",
    "mobile communication": "Mobile Communication",
    "mobile development": "Mobile Development",
    "backend development": "Backend Development",
    "frontend development": "Frontend Development",
    "full stack development": "Full Stack Development",
  };
  if (KNOWN[k]) return [KNOWN[k]];
  return [t.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())];
}
function collectCanonicalTracks(recs) {
  const set = new Set();
  Object.values(recs || {}).forEach((rec) => {
    let raw = rec && (rec.tracks !== undefined ? rec.tracks : rec.track);
    if (!Array.isArray(raw)) raw = raw ? [raw] : [];
    raw.forEach((x) => normalizeTrack(x).forEach((c) => set.add(c)));
  });
  return set;
}

// ---- HTTPS helpers (same pattern as normalize-data.js / migrate-projects.js) --
function fetchJson(node) {
  return new Promise((resolve, reject) => {
    https.get(`${baseUrl}${node}.json?auth=${dbSecret}`, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(body || "null"));
        else reject(new Error(`GET ${node} → ${res.statusCode}: ${body}`));
      });
    }).on("error", reject);
  });
}
function putJson(node, data) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${baseUrl}${node}.json?auth=${dbSecret}`);
    const payload = JSON.stringify(data);
    const req = https.request(
      { hostname: url.hostname, path: url.pathname + url.search, method: "PUT",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(body || "null"));
          else reject(new Error(`PUT ${node} → ${res.statusCode}: ${body}`));
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

// ---- Transform /students or /profiles (§7 steps 3 + 4) -----------------------
function transformPeople(obj, label) {
  const next = {};
  const changes = [];
  const unmapped = [];
  Object.entries(obj || {}).forEach(([key, rec]) => {
    const out = { ...rec };
    const who = rec.name || key;

    const depId = mapDepartmentToId(rec.department);
    if (!depId) {
      unmapped.push(`  [${label}/${key}] "${who}" — unmapped department: ${JSON.stringify(rec.department)}`);
    } else {
      if (rec.department !== depId) {
        changes.push(`  [${label}/${who}] department: ${JSON.stringify(rec.department)} → "${depId}"`);
      }
      out.department = depId;
    }

    if (out.university !== undefined) {
      changes.push(`  [${label}/${who}] university: ${JSON.stringify(out.university)} → (deleted)`);
      delete out.university;
    }
    if (out.faculty !== undefined) {
      changes.push(`  [${label}/${who}] faculty: ${JSON.stringify(out.faculty)} → (deleted)`);
      delete out.faculty;
    }

    next[key] = out;
  });
  return { next, changes, unmapped };
}

// ---- Transform /projects (§7 step 5) ------------------------------------------
const CANON_GENDER = "male";
const CANON_DEPARTMENT_ID = "ece";
const CANON_CLASS_YEAR = "2026";
function transformProjects(obj) {
  const next = {};
  const changes = [];
  Object.entries(obj || {}).forEach(([key, rec]) => {
    const out = { ...rec };
    const who = rec.name || rec.title || key;

    if (rec.gender !== CANON_GENDER) {
      changes.push(`  [${who}] gender: ${JSON.stringify(rec.gender)} → "${CANON_GENDER}"`);
      out.gender = CANON_GENDER;
    }
    if (rec.department !== CANON_DEPARTMENT_ID) {
      changes.push(`  [${who}] department: ${JSON.stringify(rec.department)} → "${CANON_DEPARTMENT_ID}"`);
      out.department = CANON_DEPARTMENT_ID;
    }
    if (String(rec.classYear || "") !== CANON_CLASS_YEAR) {
      changes.push(`  [${who}] classYear: ${JSON.stringify(rec.classYear)} → "${CANON_CLASS_YEAR}"`);
      out.classYear = CANON_CLASS_YEAR;
    }
    if (out.university !== undefined) {
      changes.push(`  [${who}] university: ${JSON.stringify(out.university)} → (deleted)`);
      delete out.university;
    }
    if (out.faculty !== undefined) {
      changes.push(`  [${who}] faculty: ${JSON.stringify(out.faculty)} → (deleted)`);
      delete out.faculty;
    }

    next[key] = out;
  });
  return { next, changes };
}

async function main() {
  console.log(`\n${COMMIT ? "\x1b[33m*** COMMIT MODE — will write to Firebase ***\x1b[0m" : "DRY RUN — no writes"}\n`);

  const departments = await fetchJson("departments");
  if (!departments || !departments.ece) {
    console.error("\x1b[31m✖ /departments/ece doesn't exist yet.\x1b[0m Run scripts/seed-departments.js --commit first.");
    process.exit(1);
  }

  const students = (await fetchJson("students")) || {};
  const profiles = (await fetchJson("profiles")) || {};
  const projects = (await fetchJson("projects")) || {};

  const backupDir = path.join(__dirname, "backup");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(backupDir, `students-${stamp}.json`), JSON.stringify(students, null, 2));
  fs.writeFileSync(path.join(backupDir, `profiles-${stamp}.json`), JSON.stringify(profiles, null, 2));
  fs.writeFileSync(path.join(backupDir, `projects-${stamp}.json`), JSON.stringify(projects, null, 2));
  fs.writeFileSync(path.join(backupDir, `departments-${stamp}.json`), JSON.stringify(departments, null, 2));
  console.log(`Backup written to scripts/backup/ (stamp ${stamp})`);

  const s = transformPeople(students, "students");
  const p = transformPeople(profiles, "profiles");
  const pr = transformProjects(projects);

  const allUnmapped = [...s.unmapped, ...p.unmapped];
  console.log(`\n===== students changes (${s.changes.length}) =====`);
  console.log(s.changes.join("\n") || "  (none)");
  console.log(`\n===== profiles changes (${p.changes.length}) =====`);
  console.log(p.changes.join("\n") || "  (none)");
  console.log(`\n===== projects changes (${pr.changes.length}) =====`);
  console.log(pr.changes.join("\n") || "  (none)");

  if (allUnmapped.length) {
    console.log(`\n\x1b[31m✖ ${allUnmapped.length} record(s) with an unmapped department — FAILING, no writes will happen:\x1b[0m`);
    console.log(allUnmapped.join("\n"));
    console.log(`\nAdd the missing spelling(s) to ECE_VARIANTS (or a new department id's variant`);
    console.log(`set) in this script and re-run.`);
    process.exitCode = 1;
    if (COMMIT) return; // never write partial/inconsistent data
  }

  const tracks = [...collectCanonicalTracks(students), ...collectCanonicalTracks(profiles), ...collectCanonicalTracks(projects)];
  const dedupedTracks = [...new Set(tracks)].sort();
  const nextDepartments = { ...departments, ece: { ...departments.ece, tracks: dedupedTracks } };
  const tracksChanged = JSON.stringify(departments.ece.tracks || []) !== JSON.stringify(dedupedTracks);
  console.log(`\n===== departments/ece/tracks (${tracksChanged ? "changed" : "unchanged"}) =====`);
  console.log(`  before: ${JSON.stringify(departments.ece.tracks || [])}`);
  console.log(`  after:  ${JSON.stringify(dedupedTracks)}`);

  if (!COMMIT) {
    console.log(`\nDRY RUN complete. Re-run with --commit to write these changes.`);
    return;
  }
  if (allUnmapped.length) return; // guarded above, kept for clarity

  await putJson("students", s.next);
  console.log("\n\x1b[32m✔ students written\x1b[0m");
  await putJson("profiles", p.next);
  console.log("\x1b[32m✔ profiles written\x1b[0m");
  await putJson("projects", pr.next);
  console.log("\x1b[32m✔ projects written\x1b[0m");
  if (tracksChanged) {
    await putJson("departments/ece/tracks", dedupedTracks);
    console.log("\x1b[32m✔ departments/ece/tracks written\x1b[0m");
  }
  console.log("\n🎉 Faculty-scope migration committed.");
}

main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
