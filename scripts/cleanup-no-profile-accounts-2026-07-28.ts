/**
 * One-time incident cleanup — 2026-07-28.
 *
 * scripts/list-no-profile-emails.ts turned up 16 accounts that signed in but
 * never finished "Create your page". Reviewed by hand against /pending and
 * /students before acting, because two of the sixteen were NOT what they
 * looked like:
 *   - tasneemmuhammad128@gmail.com has an approved /pending submission with
 *     no /students card ever created for it (approve-flow bug, separate from
 *     this cleanup) — deleting anyway per owner decision.
 *   - shehawey95@gmail.com is the site owner's own duplicate sign-in; their
 *     real, claimed card already lives under shehawey9@gmail.com.
 *
 * This script:
 *   1. Backs up every Auth user + /pending doc it touches to scripts/backup/<ts>/.
 *   2. Links omarelstawy411@gmail.com to students/itd8pIRVZ0WDv3yfftZe
 *      ("Omar Elsettawi", currently emailless/unclaimed) — same fields the
 *      client's self-claim writes in public/portal.js: email, ownerUid,
 *      claimed, updatedAt.
 *   3. Deletes the other 15 Auth accounts, plus their /pending docs (only
 *      tasneemmuhammad128 and shehawey95 have any).
 *
 *   npx tsx scripts/cleanup-no-profile-accounts-2026-07-28.ts            # dry-run
 *   npx tsx scripts/cleanup-no-profile-accounts-2026-07-28.ts --commit
 */
import fs from "node:fs";
import path from "node:path";
import { adminAuth, adminDb } from "./lib/firebase-admin";

const COMMIT = process.argv.includes("--commit");

const LINK_EMAIL = "omarelstawy411@gmail.com";
const LINK_STUDENT_ID = "itd8pIRVZ0WDv3yfftZe"; // Omar Elsettawi

const DELETE_EMAILS = [
  "ahmedredaramadan10@gmail.com",
  "tasneemmuhammad128@gmail.com",
  "mohamedfawzyfarag222@gmail.com",
  "fma2022yma@gmail.com",
  "ezzatmohamedezzat089@gmail.com",
  "shehawey95@gmail.com",
  "mohamed92020k@gmail.com",
  "elshamsy79@gmail.com",
  "hamedsakr311@gmail.com",
  "ahmedelshehawy694@gmail.com",
  "mhr20112000@gmail.com",
  "yosef.ibrahim688@gmail.com",
  "aliibra66000@gmail.com",
  "tasnimalboghdady@gmail.com",
  "egoo1282003@gmail.com",
];

async function main() {
  const backupDir = path.join(
    __dirname,
    "backup",
    `cleanup-no-profile-${new Date().toISOString().replace(/[:.]/g, "-")}`,
  );

  const linkUser = await adminAuth.getUserByEmail(LINK_EMAIL);
  const linkStudentRef = adminDb.collection("students").doc(LINK_STUDENT_ID);
  const linkStudentSnap = await linkStudentRef.get();
  if (!linkStudentSnap.exists) throw new Error(`students/${LINK_STUDENT_ID} not found`);
  const linkStudentBefore = linkStudentSnap.data();
  if (linkStudentBefore?.ownerUid) {
    throw new Error(`students/${LINK_STUDENT_ID} already has ownerUid ${linkStudentBefore.ownerUid} — aborting`);
  }

  const deleteUsers = await Promise.all(
    DELETE_EMAILS.map(async (email) => {
      const u = await adminAuth.getUserByEmail(email);
      return u;
    }),
  );

  const pendingSnap = await adminDb.collection("pending").get();
  const deleteUids = new Set(deleteUsers.map((u) => u.uid));
  const pendingToDelete = pendingSnap.docs.filter((d) => deleteUids.has((d.data() as { submittedByUid?: string }).submittedByUid ?? ""));

  console.log(`Link: ${LINK_EMAIL} (uid ${linkUser.uid}) -> students/${LINK_STUDENT_ID}`);
  console.log(`\nDelete ${deleteUsers.length} Auth accounts:`);
  for (const u of deleteUsers) console.log(`  ${u.email}  (uid ${u.uid}, created ${u.metadata.creationTime})`);
  console.log(`\nDelete ${pendingToDelete.length} orphaned /pending doc(s):`);
  for (const d of pendingToDelete) console.log(`  pending/${d.id}  (${(d.data() as { submittedByEmail?: string }).submittedByEmail})`);

  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(
    path.join(backupDir, "students-omar-before.json"),
    JSON.stringify({ id: LINK_STUDENT_ID, ...linkStudentBefore }, null, 2),
  );
  fs.writeFileSync(
    path.join(backupDir, "auth-users-deleted.json"),
    JSON.stringify(
      deleteUsers.map((u) => ({ uid: u.uid, email: u.email, metadata: u.metadata, providerData: u.providerData })),
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(backupDir, "pending-deleted.json"),
    JSON.stringify(Object.fromEntries(pendingToDelete.map((d) => [d.id, d.data()])), null, 2),
  );
  console.log(`\nBacked up to ${backupDir}`);

  if (!COMMIT) {
    console.log("\nDry run only. Re-run with --commit to apply.");
    return;
  }

  const now = Date.now();
  await linkStudentRef.update({ email: LINK_EMAIL, ownerUid: linkUser.uid, claimed: true, updatedAt: now });
  console.log(`\nLinked students/${LINK_STUDENT_ID} to ${LINK_EMAIL}.`);

  for (const d of pendingToDelete) await d.ref.delete();
  console.log(`Deleted ${pendingToDelete.length} pending doc(s).`);

  for (const u of deleteUsers) await adminAuth.deleteUser(u.uid);
  console.log(`Deleted ${deleteUsers.length} Auth account(s).`);

  console.log("\nCommitted.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
