/**
 * Gender audit for /students (Faculty-scope-spec.md §7 step 1).
 *
 *   node scripts/audit-gender.js <DB_URL> <DB_SECRET>
 *
 * READ-ONLY. Never writes anything. This is deliberately a separate script
 * from the migration: `gender` is about to become the partition key for the
 * whole site (Faculty-scope-spec.md §2) — a student record with a missing or
 * unrecognised gender doesn't fail loudly once that lands, it just silently
 * disappears from both faculties. This audit exists so a human reviews and
 * fixes every such record BEFORE the migration (or anything gender-scoped)
 * ever runs.
 *
 * A gender is "recognised" iff it is exactly "male" or "female" (the two
 * values the site's own sign-up form has always written — see the
 * inputGender <select> in index.html).
 */

const https = require("https");

const dbUrl = process.argv[2];
const dbSecret = process.argv[3];

if (!dbUrl || !dbSecret) {
  console.error("Usage: node scripts/audit-gender.js <DB_URL> <DB_SECRET>");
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

const VALID = new Set(["male", "female"]);

async function main() {
  const students = (await fetchJson("students")) || {};
  const entries = Object.entries(students);

  const bad = [];
  const counts = { male: 0, female: 0 };

  entries.forEach(([key, rec]) => {
    const g = rec && rec.gender;
    if (VALID.has(g)) {
      counts[g]++;
    } else {
      bad.push({ key, name: (rec && rec.name) || "(no name)", gender: g === undefined ? "(missing)" : JSON.stringify(g) });
    }
  });

  console.log(`\n===== gender audit — /students (${entries.length} records) =====`);
  console.log(`  male:   ${counts.male}`);
  console.log(`  female: ${counts.female}`);
  console.log(`  bad:    ${bad.length}`);

  if (bad.length) {
    console.log(`\n\x1b[31m✖ ${bad.length} record(s) with a missing or unrecognised gender:\x1b[0m`);
    bad.forEach((b) => console.log(`  [${b.key}] "${b.name}" — gender: ${b.gender}`));
    console.log(`\nFix these by hand in the Firebase console before running anything gender-scoped`);
    console.log(`(the migration, or any future gender-partitioned read). This is the highest-risk`);
    console.log(`step in the whole addendum — a bad record here doesn't error later, it just`);
    console.log(`silently vanishes from both faculties.`);
    process.exitCode = 1;
  } else {
    console.log(`\n\x1b[32m✔ Every student record has a recognised gender ("male" or "female").\x1b[0m`);
  }
}

main().catch((e) => { console.error("\x1b[31mFailed:\x1b[0m", e.message); process.exit(1); });
