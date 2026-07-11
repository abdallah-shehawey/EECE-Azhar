/**
 * One-off Firebase migration: stamp `ownerUid` (and a missing `email`) onto the
 * legacy /students card of every LIVE /profiles account that isn't explicitly
 * linked yet.
 *
 *   node scripts/link-profile-cards.js <DB_URL> <DB_SECRET>            # dry-run (no writes)
 *   node scripts/link-profile-cards.js <DB_URL> <DB_SECRET> --commit   # writes the changes
 *
 * Why: the front-end merge used to pair a live profile with its legacy card by
 * NAME. Names aren't unique, so the merge now pairs them only by an explicit
 * link — the profile's claimKey, the card's ownerUid, or the card's assigned
 * email. Profiles that went live before this change (approved from /pending
 * against a card that had no email) have none of those links, so without this
 * backfill the person would show up twice: once as their live profile and once
 * as their orphaned legacy card.
 *
 * How a profile finds its card here (first hit wins):
 *  • profile.claimKey === card key
 *  • card.ownerUid === profile uid            (already linked — skipped)
 *  • card unclaimed + card.email === profile.email
 *  • card unclaimed + card.name === profile.name   ← the one-off name match
 *    this script exists for; safe because a human runs it and reviews the
 *    dry-run output.
 *
 * A dry-run prints exactly what would change, and /students is backed up to
 * scripts/backup/ before any write.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];
const COMMIT = process.argv.includes("--commit");

if (!dbUrl || !dbSecret) {
  console.error("Usage: node scripts/link-profile-cards.js <DB_URL> <DB_SECRET> [--commit]");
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
  const [students, profiles] = await Promise.all([fetchJson("students"), fetchJson("profiles")]);
  if (!students || !profiles) {
    console.error("Could not load /students or /profiles.");
    process.exit(1);
  }

  // Back up /students before any write.
  const backupDir = path.join(__dirname, "backup");
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(backupDir, `students-${stamp}.json`), JSON.stringify(students, null, 2));

  const cards = Object.entries(students).filter(([, s]) => s);
  const changes = []; // { key, patch, reason }

  for (const [uid, p] of Object.entries(profiles)) {
    if (!p || p.status !== "live" || !p.name) continue;

    const linked = cards.find(
      ([k, s]) =>
        (p.claimKey && k === p.claimKey) ||
        s.ownerUid === uid ||
        (!s.ownerUid && p.email && s.email && nrm(s.email) === nrm(p.email))
    );
    if (linked) {
      // Explicitly linked already — but stamp ownerUid if the link was only
      // via claimKey/email and the card still lacks it.
      const [k, s] = linked;
      if (!s.ownerUid) {
        const patch = { ownerUid: uid };
        if (!s.email && p.email) patch.email = p.email;
        changes.push({ key: k, patch, reason: `explicit link (${p.claimKey === k ? "claimKey" : "email"}) — stamping ownerUid for ${p.name}` });
      }
      continue;
    }

    // No explicit link — the one-off, human-reviewed name match.
    const byName = cards.filter(([, s]) => !s.ownerUid && nrm(s.name) === nrm(p.name));
    if (byName.length === 1) {
      const [k, s] = byName[0];
      const patch = { ownerUid: uid };
      if (!s.email && p.email) patch.email = p.email;
      changes.push({ key: k, patch, reason: `name match for live profile "${p.name}" <${p.email || "no email"}>` });
    } else if (byName.length > 1) {
      console.warn(`!! AMBIGUOUS: ${byName.length} unclaimed cards named "${p.name}" — resolve manually, skipping.`);
    } else {
      console.log(`   (no card for live profile "${p.name}" — new person, nothing to link)`);
    }
  }

  if (!changes.length) {
    console.log("Nothing to change — every live profile is already linked.");
    return;
  }

  console.log(`\n${COMMIT ? "APPLYING" : "DRY-RUN (pass --commit to write)"} — ${changes.length} card(s):\n`);
  for (const c of changes) {
    console.log(`  students/${c.key}  ←  ${JSON.stringify(c.patch)}`);
    console.log(`      ${c.reason}`);
    if (COMMIT) await patchJson(`students/${c.key}`, c.patch);
  }
  console.log(COMMIT ? "\nDone ✓" : "\nNo writes performed.");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
