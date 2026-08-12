/**
 * departments/ece.short: "EECE" -> "ECE" — once.
 *
 * The record said two different things. The department's full name is
 * "Electronics and Communications Engineering", and the abbreviation printed
 * beside it everywhere was "EECE" — which is the abbreviation of a DIFFERENT
 * name (Electrical, Electronics and Communications Engineering). Every meta
 * line on the site carries the short form, so the site was expanding one name
 * into another one all over. The owner's call (2026-08-12) was to keep the full
 * name and correct the abbreviation, which also matches the department id.
 *
 *   npx tsx scripts/rename-dept-short-ece-2026-08-12.ts             # dry-run (default)
 *   npx tsx scripts/rename-dept-short-ece-2026-08-12.ts --commit    # write
 *
 * `short` is read by deptShortName() on the client, and it reaches the client
 * through manifest.departments — so this needs `npm run publish:all` after it,
 * or the site keeps serving the old abbreviation from the R2 manifest.
 */
import { adminDb } from "./lib/firebase-admin";

const COMMIT = process.argv.includes("--commit");

const DEPT_ID = "ece";
const FROM = "EECE";
const TO = "ECE";

async function main() {
  const ref = adminDb.collection("departments").doc(DEPT_ID);
  const snap = await ref.get();
  if (!snap.exists) throw new Error(`departments/${DEPT_ID} does not exist`);

  const data = snap.data() as { nameEn?: string; short?: string };
  console.log(`departments/${DEPT_ID}`);
  console.log(`  nameEn: ${data.nameEn}`);
  console.log(`  short : ${data.short}  ->  ${TO}`);

  if (data.short === TO) {
    console.log("\nAlready renamed — nothing to do.");
    return;
  }
  if (data.short !== FROM) {
    // Not a hard failure: the point is to land on TO. But say so, because a
    // third value means someone edited this outside the script.
    console.log(`\nNote: expected "${FROM}", found "${data.short}".`);
  }

  if (!COMMIT) {
    console.log("\nDry run. Re-run with --commit to write it.");
    return;
  }

  await ref.update({ short: TO });
  console.log(`\nWritten. Run \`npm run publish:all\` to push it into the R2 manifest.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
