/**
 * One-off: delete the handle reservations left behind by the old
 * "demote, don't delete" rule.
 *
 * Renaming used to keep the old handle reserved to its previous owner forever
 * (`primary: false`). That rule is gone — a handle is released the moment its
 * owner renames off it (lib/students/username.server.ts) — but the documents
 * written under the old rule are still sitting there holding names nobody owns
 * any more, so those names read as "taken" to the next person who wants one.
 *
 * Dry-run by default; pass --commit to write. Safe to re-run: once the stale
 * documents are gone it finds nothing to do.
 */
import { adminDb } from "./lib/firebase-admin";

const COMMIT = process.argv.includes("--commit");

async function main() {
  const snap = await adminDb.collection("usernames").get();
  const stale = snap.docs.filter((d) => (d.data() as { primary?: boolean }).primary === false);

  console.log(`${snap.size} reservations, ${stale.length} left over from the demote rule\n`);
  if (!stale.length) {
    console.log("Nothing to do.");
    return;
  }

  for (const d of stale) {
    const r = d.data() as { studentId?: string };
    const st = await adminDb.collection("students").doc(String(r.studentId ?? "")).get();
    const s = st.data() as { name?: string; username?: string } | undefined;
    // Never free a handle somebody is actually using — a demoted document
    // whose student has since moved BACK onto that handle would mean deleting
    // a live reservation.
    if (s?.username && s.username === d.id) {
      console.log(`  KEEP    @${d.id} — ${s.name} is using it again`);
      continue;
    }
    console.log(`  RELEASE @${d.id} — was ${s?.name ?? "(deleted student)"}, now @${s?.username ?? "?"}`);
    if (COMMIT) await d.ref.delete();
  }

  console.log(COMMIT ? "\nReleased." : "\nDry run — pass --commit to apply.");
}

main().then(() => process.exit(0));
