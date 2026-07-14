/**
 * One-off (idempotent) Firebase migration: RENAME each project's key to its name.
 *
 *   node scripts/rename-project-keys.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/rename-project-keys.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * Why: legacy projects are keyed by a placeholder built from track + team leader
 * ("Embedded_AbdallahShehawey"). Since projects are now keyed by their own name,
 * this brings the old records in line so the Firebase console reads cleanly
 * ("V2X-Collision-Avoidance"). The public /project/<slug> URL already comes from
 * the name, so this only touches what an admin sees in the console.
 *
 * Safe because the key is nothing but a node name:
 *  • memberUids lives INSIDE the record and moves with it → edit access is kept.
 *  • The app decides "whose project" by uid (memberUids / team.uid), never by the
 *    key → nobody loses their project.
 *  • /projectAudit/<key> is moved to the new key in the SAME run, so the audit
 *    trail stays attached (the rules read root.child('projects').child($pid)).
 *
 * Idempotent: a project already keyed by its name — or with no name to key on
 * (kept on its placeholder) — is left untouched, so it's safe to re-run after new
 * projects get named. Only a name we can't turn into a key (e.g. Arabic-only) or
 * an empty name keeps the old placeholder key.
 *
 * The one accepted cost: a /project/<old-placeholder-key> link shared BEFORE this
 * runs stops resolving. Named projects already link by slug, so this is moot.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");
const baseUrl = dbUrl && (dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`);

// The /projects key for a project name — MUST match projectKeyFromName() in
// portal.js so a migrated key is byte-for-byte what a fresh save would produce.
function projectKeyFromName(name) {
  return String(name || "")
    .trim()
    .replace(/[\.\$\#\[\]\/]/g, "") // characters Firebase forbids in a key
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

// ---- HTTPS helpers (same pattern as migrate-projects.js) --------------------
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

// ---- Build the rename plan --------------------------------------------------
// Returns a keyMap (oldKey → newKey; identity when a project keeps its key) and
// a human-readable list of the moves. Collisions never overwrite: a taken key is
// suffixed -2, -3, … Reserved-key bookkeeping counts BOTH the keys that stay put
// and the new keys already handed out, so nothing collides silently.
function planRenames(projects) {
  const keyMap = {};
  const moves = [];
  const skipped = [];
  const taken = new Set();

  // Pass 1 — projects that keep their key (no usable name, or already name-keyed)
  // reserve their slot first so a rename can never land on top of them.
  const toRename = [];
  Object.entries(projects || {}).forEach(([key, rec]) => {
    const base = projectKeyFromName(rec.name || rec.title);
    if (!base || base === key) {
      keyMap[key] = key;
      taken.add(key);
      skipped.push(`  [${key}] ${base ? "already name-keyed" : "no name — keeps placeholder key"}`);
    } else {
      toRename.push({ key, rec, base });
    }
  });

  // Pass 2 — assign each rename its name-key, suffixing away any collision.
  toRename.forEach(({ key, base }) => {
    let newKey = base;
    for (let n = 2; taken.has(newKey); n++) newKey = `${base}-${n}`;
    taken.add(newKey);
    keyMap[key] = newKey;
    moves.push(`  [${projects[key].name || projects[key].title || key}]  ${key}  →  ${newKey}`);
  });

  return { keyMap, moves, skipped };
}

// Apply a keyMap to a keyed collection (projects or projectAudit). Entries whose
// key isn't in the map (e.g. an orphan audit node) are carried over untouched.
function remap(obj, keyMap) {
  const out = {};
  Object.entries(obj || {}).forEach(([key, val]) => { out[keyMap[key] || key] = val; });
  return out;
}

async function main() {
  if (!dbUrl || !dbSecret) {
    console.error("Usage: node scripts/rename-project-keys.js <DB_URL> <DB_SECRET> [--commit]");
    process.exit(1);
  }
  console.log(`\n${COMMIT ? "\x1b[33m*** COMMIT MODE — will write to Firebase ***\x1b[0m" : "DRY RUN — no writes"}\n`);

  const projects = (await fetchJson("projects")) || {};
  const audit = (await fetchJson("projectAudit")) || {};

  // Backup both nodes before touching anything.
  const backupDir = path.join(__dirname, "backup");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(backupDir, `projects-${stamp}.json`), JSON.stringify(projects, null, 2));
  fs.writeFileSync(path.join(backupDir, `projectAudit-${stamp}.json`), JSON.stringify(audit, null, 2));
  console.log(`Backup: scripts/backup/projects-${stamp}.json`);
  console.log(`Backup: scripts/backup/projectAudit-${stamp}.json`);

  const { keyMap, moves, skipped } = planRenames(projects);

  console.log(`\n===== renames (${moves.length}) =====`);
  console.log(moves.join("\n") || "  (none — every project is already name-keyed)");
  console.log(`\n===== left as-is (${skipped.length}) =====`);
  console.log(skipped.join("\n") || "  (none)");

  if (!moves.length) {
    console.log("\nNothing to do — keys already match names. (Safe to re-run any time.)");
    return;
  }

  if (!COMMIT) {
    console.log(`\nDRY RUN complete. Re-run with --commit to write these changes.`);
    return;
  }

  // PUT the whole node so the OLD keys are dropped in the same write that adds
  // the new ones (a PUT replaces the node). Audit is remapped with the same map
  // so each trail follows its project to the new key.
  await putJson("projects", remap(projects, keyMap));
  console.log("\n\x1b[32m✔ projects rewritten with name keys\x1b[0m");
  await putJson("projectAudit", remap(audit, keyMap));
  console.log("\x1b[32m✔ projectAudit moved to the new keys\x1b[0m");
  console.log("\n🎉 Rename migration committed.");
}

// Run only when invoked directly; `require` (tests) just gets the pure helpers.
if (require.main === module) {
  main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
}

module.exports = { projectKeyFromName, planRenames, remap };
