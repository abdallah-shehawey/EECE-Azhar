/**
 * One-off (idempotent) Firebase migration: retire the legacy `track` spelling
 * and the last stray student key.
 *
 *   node scripts/migrate-tracks-and-keys.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/migrate-tracks-and-keys.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * What it does, per node:
 *  • /projects   — every record gets `tracks` (copied from `track` when only the
 *                  old spelling exists) and `track` is deleted. Where both exist
 *                  they were written identically by older code; `tracks` wins.
 *  • /students   — same track→tracks sweep, PLUS: any key that doesn't follow
 *                  the NNNN_Name scheme is renumbered into the smallest unused
 *                  slot (e.g. the hand-added "AbdallahSaleh" → "0002_AbdallahSaleh").
 *                  Every reference follows in the same run: project team entries'
 *                  `key` fields and profile `claimKey`s.
 *  • /profiles   — track→tracks sweep.
 *  • /pending    — track→tracks sweep inside each submission's payload.
 *
 * Why: the app used to read BOTH spellings defensively everywhere. After this
 * runs once, the client code reads only `tracks` (and the offline-cache key was
 * bumped so stale cached payloads with `track` are discarded, not replayed).
 *
 * Idempotent: records already normalised are untouched; re-running reports
 * "nothing to do".
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");
const baseUrl = dbUrl && (dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`);

// ---- HTTPS helpers (same pattern as rename-project-keys.js) -----------------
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

// ---- track → tracks on one record; returns true when it changed something ---
function normalizeTracks(rec, log, label) {
  if (!rec || typeof rec !== "object") return false;
  if (rec.track === undefined) return false;
  if (rec.tracks === undefined) rec.tracks = rec.track;
  delete rec.track;
  log.push(`  [${label}] track → tracks`);
  return true;
}

// ---- plan stray-student-key renames (non NNNN_… keys → smallest free slot) --
function planKeyRenames(students) {
  const keyMap = {};
  const moves = [];
  const used = new Set();
  Object.keys(students || {}).forEach((k) => {
    const m = /^(\d{4})_/.exec(k);
    if (m) used.add(Number(m[1]));
  });
  let next = 0;
  const nextFree = () => { while (used.has(next)) next++; used.add(next); return next; };
  Object.keys(students || {}).forEach((k) => {
    if (/^\d{4}_/.test(k)) return;
    const newKey = `${String(nextFree()).padStart(4, "0")}_${k.replace(/[^A-Za-z0-9_]/g, "")}`;
    keyMap[k] = newKey;
    moves.push(`  [${students[k].name || k}]  ${k}  →  ${newKey}`);
  });
  return { keyMap, moves };
}

async function main() {
  if (!dbUrl || !dbSecret) {
    console.error("Usage: node scripts/migrate-tracks-and-keys.js <DB_URL> <DB_SECRET> [--commit]");
    process.exit(1);
  }
  console.log(`\n${COMMIT ? "\x1b[33m*** COMMIT MODE — will write to Firebase ***\x1b[0m" : "DRY RUN — no writes"}\n`);

  const [students, profiles, projects, pending] = await Promise.all([
    fetchJson("students"), fetchJson("profiles"), fetchJson("projects"), fetchJson("pending"),
  ]);

  // Backup everything this run may touch.
  const backupDir = path.join(__dirname, "backup");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  for (const [name, data] of [["students", students], ["profiles", profiles], ["projects", projects], ["pending", pending]]) {
    fs.writeFileSync(path.join(backupDir, `${name}-${stamp}.json`), JSON.stringify(data || {}, null, 2));
  }
  console.log(`Backups: scripts/backup/{students,profiles,projects,pending}-${stamp}.json`);

  const log = [];
  const touched = { students: false, profiles: false, projects: false, pending: false };

  // 1) track → tracks sweeps
  Object.entries(projects || {}).forEach(([k, p]) => { if (normalizeTracks(p, log, `projects/${k}`)) touched.projects = true; });
  Object.entries(students || {}).forEach(([k, s]) => { if (normalizeTracks(s, log, `students/${k}`)) touched.students = true; });
  Object.entries(profiles || {}).forEach(([k, p]) => { if (normalizeTracks(p, log, `profiles/${k}`)) touched.profiles = true; });
  Object.entries(pending || {}).forEach(([k, e]) => {
    if (e && normalizeTracks(e.payload, log, `pending/${k}/payload`)) touched.pending = true;
  });

  // 2) stray student keys → numbered scheme, with references following
  const { keyMap, moves } = planKeyRenames(students);
  if (moves.length) {
    touched.students = true;
    Object.entries(keyMap).forEach(([oldKey, newKey]) => {
      students[newKey] = students[oldKey];
      delete students[oldKey];
    });
    Object.entries(projects || {}).forEach(([pk, p]) => {
      Object.entries((p && p.team) || {}).forEach(([ek, m]) => {
        if (m && keyMap[m.key]) {
          log.push(`  [projects/${pk}/team/${ek}] key ${m.key} → ${keyMap[m.key]}`);
          m.key = keyMap[m.key];
          touched.projects = true;
        }
      });
    });
    Object.entries(profiles || {}).forEach(([uid, p]) => {
      if (p && keyMap[p.claimKey]) {
        log.push(`  [profiles/${uid}] claimKey ${p.claimKey} → ${keyMap[p.claimKey]}`);
        p.claimKey = keyMap[p.claimKey];
        touched.profiles = true;
      }
    });
  }

  console.log(`\n===== key renames (${moves.length}) =====`);
  console.log(moves.join("\n") || "  (none — every student key already numbered)");
  console.log(`\n===== field changes (${log.length}) =====`);
  console.log(log.join("\n") || "  (none — everything already normalised)");

  if (!log.length && !moves.length) {
    console.log("\nNothing to do. (Safe to re-run any time.)");
    return;
  }
  if (!COMMIT) {
    console.log(`\nDRY RUN complete. Re-run with --commit to write these changes.`);
    return;
  }

  for (const [node, data] of [["students", students], ["profiles", profiles], ["projects", projects], ["pending", pending]]) {
    if (!touched[node]) continue;
    await putJson(node, data || {});
    console.log(`\x1b[32m✔ ${node} rewritten\x1b[0m`);
  }
  console.log("\n🎉 Migration committed.");
}

// Run only when invoked directly; `require` (tests) just gets the pure helpers.
if (require.main === module) {
  main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
}

module.exports = { normalizeTracks, planKeyRenames };
