// Emails of accounts that signed in but never finished "Create your page" —
// no student card owned, no card waiting for their address, no profile
// pointer. Same rule as doctor.ts finding #4, isolated so it can be piped
// (e.g. into a mail merge) without doctor's other findings mixed in.
//
//   npx tsx scripts/list-no-profile-emails.ts
import { adminAuth, adminDb } from "./lib/firebase-admin";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

async function main() {
  const [studentSnap, profileSnap] = await Promise.all([
    adminDb.collection("students").get(),
    adminDb.collection("profiles").get(),
  ]);

  const studentByOwner = new Set(
    studentSnap.docs.map((d) => (d.data() as { ownerUid?: string }).ownerUid).filter(Boolean)
  );
  const cardEmails = new Set(studentSnap.docs.map((d) => norm((d.data() as { email?: string }).email)));
  const profiles = new Map(profileSnap.docs.map((d) => [d.id, d.data() as { studentId?: string }]));

  const users: { uid: string; email: string; created: string }[] = [];
  let pageToken: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    for (const u of page.users) {
      if (u.email) users.push({ uid: u.uid, email: norm(u.email), created: u.metadata.creationTime });
    }
    pageToken = page.pageToken;
  } while (pageToken);

  const noProfile = users.filter((u) => {
    if (studentByOwner.has(u.uid)) return false; // owns a card
    if (profiles.get(u.uid)?.studentId) return false; // has a profile pointer
    if (cardEmails.has(u.email)) return false; // a card is waiting for this email (§3 in doctor)
    return true;
  });

  if (!noProfile.length) {
    console.log("Everyone who signed in has a card or a pending one. Nothing to list.");
    return;
  }

  for (const u of noProfile) console.log(u.email);
  console.error(`\n${noProfile.length} of ${users.length} accounts have no profile.`);
}

main().catch((err) => {
  console.error("Failed:", err);
  process.exitCode = 1;
});
