/**
 * The undo button for admin deletions.
 *
 * Every delete copies its documents into `trash` before removing them
 * (lib/trash.server.ts) and the notification email carries the entry id. This
 * is what turns that id back into a restored record.
 *
 *   npm run trash                    → list what is recoverable
 *   npm run trash -- --show=<id>     → the full contents of one entry
 *   npm run trash -- --restore=<id>  → put it back (only what is still gone)
 *
 * A CLI rather than an admin-panel button on purpose: the trash holds the
 * emails and ownerUids of deleted people, and restoring is a rare, deliberate
 * act performed by whoever holds the service-account key — not a control
 * sitting one stolen session away from the thing it protects.
 */
import { adminDb } from "./lib/firebase-admin";
import { decodeValue } from "../lib/backup/dump";
import { restoreFromTrash, type TrashEntry } from "../lib/trash";

function age(ms: number): string {
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

async function list() {
  const snap = await adminDb.collection("trash").orderBy("deletedAt", "desc").limit(50).get();
  if (snap.empty) {
    console.log("Trash is empty — nothing has been deleted (or everything has aged out).");
    return;
  }

  console.log(`${snap.size} recoverable deletion(s):\n`);
  for (const doc of snap.docs) {
    const e = doc.data() as TrashEntry;
    const state = e.restoredAt ? " [RESTORED]" : "";
    console.log(`  ${doc.id}${state}`);
    console.log(`      ${e.kind.padEnd(8)} ${e.label}`);
    console.log(`      deleted ${age(e.deletedAt)} by ${e.deletedBy?.email || e.deletedBy?.uid || "?"}`);
    console.log(`      ${e.docs.length} document(s): ${e.docs.map((d) => `${d.path}/${d.id}`).join(", ")}`);
    if (e.expiresAt) {
      const daysLeft = Math.ceil((e.expiresAt - Date.now()) / 86_400_000);
      console.log(`      purged in ${daysLeft} day(s)`);
    }
    console.log("");
  }
  console.log("Restore one with:  npm run trash -- --restore=<id>");
}

async function show(id: string) {
  const snap = await adminDb.collection("trash").doc(id).get();
  if (!snap.exists) {
    console.error(`No trash entry ${id}`);
    process.exit(1);
  }
  const e = snap.data() as TrashEntry;
  console.log(`${e.kind}: ${e.label}`);
  console.log(`deleted ${new Date(e.deletedAt).toISOString()} by ${e.deletedBy?.email || "?"}`);
  if (e.notes) console.log(`\n${e.notes}`);
  for (const doc of e.docs) {
    console.log(`\n── ${doc.path}/${doc.id} ──`);
    console.log(JSON.stringify(decodeValue(doc.data, adminDb), null, 2));
  }
}

/**
 * Restores through the same code path the server would use, rather than a
 * second implementation of it — including the rule that a document which
 * exists again is left alone. Overwriting it would discard whatever has
 * happened since the deletion, which is a second incident on top of the first.
 */
async function restore(id: string) {
  const { entry, restored, skipped } = await restoreFromTrash(adminDb, id);
  console.log(`Restoring ${entry.kind}: ${entry.label}`);

  for (const path of restored) console.log(`  restored  ${path}`);
  for (const path of skipped) console.log(`  skipped   ${path} (it exists again — left untouched)`);

  if (entry.notes) console.log(`\nNote: ${entry.notes}`);
  if (restored.length) {
    console.log("\nNow run `npm run publish:all` — the public site reads the R2 projection,");
    console.log("which still reflects the deletion until it is rebuilt.");
  }
}

async function main() {
  const args = process.argv.slice(2);
  const restoreArg = args.find((a) => a.startsWith("--restore="));
  const showArg = args.find((a) => a.startsWith("--show="));

  if (restoreArg) return restore(restoreArg.slice("--restore=".length));
  if (showArg) return show(showArg.slice("--show=".length));
  return list();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
