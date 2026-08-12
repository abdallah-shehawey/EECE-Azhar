/**
 * Seed / upsert the /departments node (Faculty-scope-spec.md §3.2 / §3.3).
 *
 *   node scripts/seed-departments.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/seed-departments.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * What it does:
 *  • Backs up /departments (if it exists) to scripts/backup/ before any write.
 *  • Upserts the 8 official departments from the spec's seed table.
 *  • Idempotent and non-destructive: a department that already exists keeps its
 *    live `active` and `tracks` values (an admin/script may have changed them
 *    since the last seed) — only the descriptive fields (nameEn/nameAr/short/
 *    group/genders/order) are refreshed from the table below. A brand-new
 *    department is written in full, with `tracks: []`.
 *  • There is no delete path here, matching the spec's "no delete, ever" rule —
 *    re-running never removes a department, even one no longer in the table.
 *
 * There is deliberately no admin UI for this yet — departments are edited by
 * re-running this script (with an updated table) until the framework rewrite
 * ships a real admin panel.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");

if (!dbUrl || !dbSecret) {
  console.error("Usage: node scripts/seed-departments.js <DB_URL> <DB_SECRET> [--commit]");
  process.exit(1);
}
const baseUrl = dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`;

// ---- Seed table (Faculty-scope-spec.md §3.3) --------------------------------
const SEED = [
  // "ECE", not "EECE": the extra E belongs to a different name (Electrical,
  // Electronics and Communications). Corrected in production on 2026-08-12 by
  // scripts/rename-dept-short-ece-2026-08-12.ts.
  { id: "ece", nameEn: "Electronics and Communications Engineering", nameAr: "هندسة الإلكترونيات والاتصالات", short: "ECE", group: "electrical", genders: ["male", "female"], order: 10 },
  { id: "epm", nameEn: "Electrical Power and Machines Engineering", nameAr: "هندسة القوى والآلات الكهربية", short: "EPM", group: "electrical", genders: ["male", "female"], order: 20 },
  { id: "cse", nameEn: "Systems and Computers Engineering", nameAr: "هندسة النظم والحاسبات", short: "CSE", genders: ["male", "female"], order: 30 },
  { id: "civil", nameEn: "Civil Engineering", nameAr: "الهندسة المدنية", short: "CE", genders: ["male", "female"], order: 40 },
  { id: "arch", nameEn: "Architectural Engineering", nameAr: "الهندسة المعمارية", short: "ARCH", genders: ["male", "female"], order: 50 },
  { id: "urban", nameEn: "Urban Planning Engineering", nameAr: "هندسة التخطيط العمراني", short: "URP", genders: ["male", "female"], order: 60 },
  { id: "mech", nameEn: "Mechanical Engineering", nameAr: "الهندسة الميكانيكية", short: "ME", genders: ["male"], order: 70 },
  { id: "pme", nameEn: "Petroleum and Mining Engineering", nameAr: "هندسة البترول والتعدين", short: "PME", genders: ["male"], order: 80 },
];

// ---- HTTPS helpers (same pattern as normalize-data.js) -----------------------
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

// ---- Merge the seed table onto whatever already exists ----------------------
function buildNext(existing) {
  const next = { ...(existing || {}) };
  const changes = [];

  SEED.forEach((row) => {
    const cur = next[row.id];
    if (!cur) {
      next[row.id] = { ...row, active: true, tracks: [] };
      changes.push(`  [${row.id}] NEW — ${row.nameEn}`);
      return;
    }
    // Existing department: refresh descriptive fields, preserve active/tracks.
    const merged = {
      ...cur,
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      short: row.short,
      genders: row.genders,
      order: row.order,
      active: cur.active !== undefined ? cur.active : true,
      tracks: Array.isArray(cur.tracks) ? cur.tracks : [],
    };
    if (row.group) merged.group = row.group;
    else delete merged.group;

    if (JSON.stringify(cur) !== JSON.stringify(merged)) {
      changes.push(`  [${row.id}] updated fields (active/tracks preserved: ${JSON.stringify(merged.active)}/${JSON.stringify(merged.tracks)})`);
    }
    next[row.id] = merged;
  });

  return { next, changes };
}

async function main() {
  console.log(`\n${COMMIT ? "\x1b[33m*** COMMIT MODE — will write to Firebase ***\x1b[0m" : "DRY RUN — no writes"}\n`);

  const existing = (await fetchJson("departments")) || {};

  if (Object.keys(existing).length) {
    const backupDir = path.join(__dirname, "backup");
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.writeFileSync(path.join(backupDir, `departments-${stamp}.json`), JSON.stringify(existing, null, 2));
    console.log(`Backup written to scripts/backup/departments-${stamp}.json`);
  } else {
    console.log("No existing /departments node — nothing to back up (first run).");
  }

  const { next, changes } = buildNext(existing);

  console.log(`\n===== departments changes (${changes.length}) =====`);
  console.log(changes.join("\n") || "  (none — already up to date)");

  console.log(`\n===== departments after seed =====`);
  Object.values(next)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .forEach((d) => console.log(`  ${d.id.padEnd(6)} ${d.active ? " " : "(archived)"} ${d.nameEn}  [${(d.genders || []).join(",")}]`));

  if (!COMMIT) {
    console.log(`\nDRY RUN complete. Re-run with --commit to write these changes.`);
    return;
  }

  await putJson("departments", next);
  console.log("\n\x1b[32m✔ departments written\x1b[0m");
}

main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
