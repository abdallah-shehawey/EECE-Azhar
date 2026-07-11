/**
 * One-off Firebase migration: stamp explicit yearbook links onto every project
 * TEAM MEMBER — `key` (their /students card key) and `uid` (their account).
 *
 *   node scripts/backfill-team-links.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/backfill-team-links.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * Why: the profile's "Graduation Project" tab used to find a person's project
 * by matching their NAME against the team list. Names aren't unique, so the
 * front-end now requires an explicit id — the member's account uid in
 * memberUids, or a `key`/`uid` stored on the team entry itself (the project
 * editor stamps these when the admin picks a member). Teams saved before that
 * change carry names only, so without this backfill the project would vanish
 * from unregistered members' profiles.
 *
 * Resolution per member (name matched once, here, under human review):
 *  • /students card with the exact normalized name → key (+ its ownerUid as uid)
 *  • /profiles live record with the exact name    → uid (person with no card)
 * Ambiguous names (several cards) are skipped with a warning.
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
  console.error("Usage: node scripts/backfill-team-links.js <DB_URL> <DB_SECRET> [--commit]");
  process.exit(1);
}
const baseUrl = dbUrl.endsWith("/") ? dbUrl : `${dbUrl}/`;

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
function patchJson(node, data) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${baseUrl}${node}.json?auth=${dbSecret}`);
    const payload = JSON.stringify(data);
    const req = https.request(
      url,
      { method: "PATCH", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(JSON.parse(body || "null"));
          else reject(new Error(`PATCH ${node} → ${res.statusCode}: ${body}`));
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

const nrm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

(async () => {
  const [students, profiles, projects] = await Promise.all([
    fetchJson("students"),
    fetchJson("profiles"),
    fetchJson("projects"),
  ]);
  if (!projects) {
    console.log("No projects found.");
    return;
  }

  const backupDir = path.join(__dirname, "backup");
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(backupDir, `projects-${stamp}.json`), JSON.stringify(projects, null, 2));

  const cards = Object.entries(students || {}).filter(([, s]) => s && s.name);
  const liveProfiles = Object.entries(profiles || {}).filter(([, p]) => p && p.status === "live" && p.name);

  const changes = []; // { path, patch, label }

  for (const [pid, proj] of Object.entries(projects)) {
    if (!proj || !proj.team || Array.isArray(proj.team)) {
      if (proj && Array.isArray(proj.team)) console.warn(`!! projects/${pid} has an ARRAY team — unexpected, skipping.`);
      continue;
    }
    for (const [slot, m] of Object.entries(proj.team)) {
      if (!m || !m.name) continue;
      if (m.key && m.uid) continue; // fully linked already

      const cardHits = cards.filter(([, s]) => nrm(s.name) === nrm(m.name));
      const profHit = liveProfiles.find(([, p]) => nrm(p.name) === nrm(m.name));

      const patch = {};
      if (!m.key && cardHits.length === 1) patch.key = cardHits[0][0];
      if (!m.uid) {
        const uid = (cardHits.length === 1 && cardHits[0][1].ownerUid) || (profHit && profHit[0]) || "";
        if (uid) patch.uid = uid;
      }
      if (cardHits.length > 1) {
        console.warn(`!! AMBIGUOUS: ${cardHits.length} cards named "${m.name}" (projects/${pid}) — skipping key.`);
      }
      if (Object.keys(patch).length) {
        changes.push({ path: `projects/${pid}/team/${slot}`, patch, label: `${m.name} (${pid})` });
      } else if (cardHits.length !== 1 && !profHit) {
        console.log(`   (no card/profile for "${m.name}" in ${pid} — stays name-only until they exist)`);
      }
    }
  }

  if (!changes.length) {
    console.log("Nothing to change — every team member is already linked.");
    return;
  }

  console.log(`\n${COMMIT ? "APPLYING" : "DRY-RUN (pass --commit to write)"} — ${changes.length} member link(s):\n`);
  for (const c of changes) {
    console.log(`  ${c.path}  ←  ${JSON.stringify(c.patch)}`);
    console.log(`      ${c.label}`);
    if (COMMIT) await patchJson(c.path, c.patch);
  }
  console.log(COMMIT ? "\nDone ✓" : "\nNo writes performed.");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
