/**
 * One-off Firebase migration: stamp `memberUids` onto every GRADUATION PROJECT.
 *
 *   node scripts/backfill-project-members.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/backfill-project-members.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * Why: /projects used to be admin-write-only, so a student editing their own
 * project (e.g. adding a description) was rejected with PERMISSION_DENIED and the
 * edit silently never landed. The rules now let a project be edited by its OWN
 * team, which they identify via a `memberUids` map on the record:
 *
 *     memberUids: { "<firebase-uid>": true, ... }
 *
 * Existing projects predate that field, so without this backfill they'd stay
 * admin-only. This resolves each project's team names to account uids and writes
 * the map.
 *
 * How a name resolves to a uid:
 *  • /profiles/{uid}          → uid, matched on the profile's `name`
 *  • /students/{key}.ownerUid → the account that claimed that yearbook card
 * Names are matched case-insensitively with whitespace collapsed. A member who
 * has never signed in resolves to nothing and is skipped — they gain access
 * automatically the first time a teammate (or the admin) re-saves the project
 * after they create their account.
 *
 * A dry-run prints exactly what would change, and /projects is backed up to
 * scripts/backup/ before any write.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");

if (!dbUrl || !dbSecret) {
  console.error("Usage: node scripts/backfill-project-members.js <DB_URL> <DB_SECRET> [--commit]");
  process.exit(1);
}
const baseUrl = dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`;

// ---- HTTPS helpers ----------------------------------------------------------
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

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

// ---- name → uid index, built from /profiles and /students -------------------
function buildUidIndex(profiles, students) {
  const index = new Map(); // normalised name → uid

  Object.entries(students || {}).forEach(([, rec]) => {
    if (rec && rec.name && rec.ownerUid) index.set(norm(rec.name), rec.ownerUid);
  });
  // Profiles win: a live profile is the source of truth for who owns a name.
  Object.entries(profiles || {}).forEach(([uid, p]) => {
    if (p && p.name) index.set(norm(p.name), uid);
  });

  return index;
}

function teamOf(rec) {
  const t = rec.team;
  if (Array.isArray(t)) return t.filter(Boolean);
  return Object.values(t || {}).filter(Boolean);
}

// ---- Transform --------------------------------------------------------------
function transformProjects(projects, uidIndex) {
  const next = {};
  const changes = [];
  const unresolved = new Set();

  Object.entries(projects || {}).forEach(([key, rec]) => {
    const out = { ...rec };
    const who = rec.name || key;
    const team = teamOf(rec);

    const memberUids = {};
    team.forEach((m) => {
      const uid = uidIndex.get(norm(m.name));
      if (uid) memberUids[uid] = true;
      else unresolved.add(`${m.name}  (project: ${who})`);
    });

    const before = Object.keys(rec.memberUids || {}).sort();
    const after = Object.keys(memberUids).sort();
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      changes.push(
        `  [${who}] memberUids: ${before.length} → ${after.length} ` +
        `(${team.length} member${team.length === 1 ? "" : "s"} on the team)`
      );
    }

    out.memberUids = memberUids;
    next[key] = out;
  });

  return { next, changes, unresolved };
}

async function main() {
  console.log(`\n${COMMIT ? "\x1b[33m*** COMMIT MODE — will write to Firebase ***\x1b[0m" : "DRY RUN — no writes"}\n`);

  const [projects, profiles, students] = await Promise.all([
    fetchJson("projects"),
    fetchJson("profiles"),
    fetchJson("students"),
  ]);

  // Backup before anything.
  const backupDir = path.join(__dirname, "backup");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(backupDir, `projects-${stamp}.json`), JSON.stringify(projects || {}, null, 2));
  console.log(`Backup written to scripts/backup/projects-${stamp}.json`);

  const uidIndex = buildUidIndex(profiles, students);
  console.log(`Resolved ${uidIndex.size} name → uid mappings from /profiles + /students.`);

  const { next, changes, unresolved } = transformProjects(projects, uidIndex);

  console.log(`\n===== projects changes (${changes.length}) =====`);
  console.log(changes.join("\n") || "  (none)");

  if (unresolved.size) {
    console.log(`\n===== members with no account yet (${unresolved.size}) =====`);
    console.log("  These get no edit access until they sign in and the project is re-saved:");
    console.log([...unresolved].sort().map((u) => `  • ${u}`).join("\n"));
  }

  const locked = Object.entries(next).filter(([, r]) => !Object.keys(r.memberUids || {}).length);
  if (locked.length) {
    console.log(`\n\x1b[33m⚠ ${locked.length} project(s) end up with NO editors (admin-only):\x1b[0m`);
    console.log(locked.map(([k, r]) => `  • ${r.name || k}`).join("\n"));
  }

  if (!COMMIT) {
    console.log(`\nDRY RUN complete. Re-run with --commit to write these changes.`);
    return;
  }

  await putJson("projects", next);
  console.log("\n\x1b[32m✔ projects written\x1b[0m");
  console.log("\n🎉 memberUids backfill committed.");
}

main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
