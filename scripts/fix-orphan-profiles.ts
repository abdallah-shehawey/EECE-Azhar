/**
 * Repair profiles/{uid} pointers that reference a student card which no
 * longer exists — the "points at student …, which no longer exists" finding
 * from `npm run doctor`.
 *
 * How they happen: deleting a student used to remove students/{id} without
 * removing profiles/{ownerUid}, because the record the admin grid holds is the
 * published R2 shard card and that carries no ownerUid to delete by. The
 * delete path now reads the live doc first (public/portal.js
 * adminDeleteStudent), so this is a cleanup for the pointers already stranded,
 * not an ongoing need.
 *
 * A stranded pointer is not fatal — sign-in ignores a pointer whose student is
 * missing, and an approval repoints it — but it makes `doctor` noisy, which is
 * worse than it sounds: a health check nobody trusts is a health check nobody
 * reads.
 *
 *   npx tsx scripts/fix-orphan-profiles.ts            # report only
 *   npx tsx scripts/fix-orphan-profiles.ts --apply    # repoint or delete
 *
 * With --apply, a pointer is REPOINTED when that account owns some other card
 * (ownerUid match), and only DELETED when it owns none. The full contents of
 * every doc touched are printed first, so any removal can be reconstructed.
 */
import { adminDb } from "./lib/firebase-admin";

const APPLY = process.argv.includes("--apply");

async function main() {
  const [profileSnap, studentSnap] = await Promise.all([
    adminDb.collection("profiles").get(),
    adminDb.collection("students").get(),
  ]);

  const studentIds = new Set(studentSnap.docs.map((d) => d.id));
  const cardByOwner = new Map<string, string>();
  for (const d of studentSnap.docs) {
    const owner = (d.data() as { ownerUid?: string }).ownerUid;
    if (owner) cardByOwner.set(owner, d.id);
  }

  const orphans = profileSnap.docs.filter((d) => {
    const studentId = (d.data() as { studentId?: string }).studentId;
    return !!studentId && !studentIds.has(studentId);
  });

  if (!orphans.length) {
    console.log("No orphaned profile pointers. Nothing to do.");
    return;
  }

  console.log(`${orphans.length} orphaned pointer(s):\n`);
  const repoint: { uid: string; to: string }[] = [];
  const remove: string[] = [];

  for (const d of orphans) {
    const data = d.data();
    console.log(`  profiles/${d.id}`);
    console.log(`    was: ${JSON.stringify(data)}`);
    const owned = cardByOwner.get(d.id);
    if (owned) {
      console.log(`    fix: repoint studentId -> ${owned} (this account owns that card)`);
      repoint.push({ uid: d.id, to: owned });
    } else {
      console.log(`    fix: delete (this account owns no card at all)`);
      remove.push(d.id);
    }
  }

  if (!APPLY) {
    console.log("\nReport only. Re-run with --apply to make these changes.");
    return;
  }

  const batch = adminDb.batch();
  const now = Date.now();
  for (const r of repoint) {
    batch.set(adminDb.collection("profiles").doc(r.uid), { studentId: r.to, updatedAt: now }, { merge: true });
  }
  for (const uid of remove) batch.delete(adminDb.collection("profiles").doc(uid));
  await batch.commit();

  console.log(`\nApplied: ${repoint.length} repointed, ${remove.length} deleted.`);
  console.log("Run `npm run doctor` to confirm.");
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exitCode = 1;
});
