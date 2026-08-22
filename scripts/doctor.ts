// Read-only health check across accounts, student cards and projects.
//
// Exists because the failures this catches are all SILENT: a person signs in
// and their card never links, or their card's email is a typo, or they're on a
// project team but can't edit it — and none of that shows up anywhere until
// someone complains. Run it whenever "so-and-so says the site is broken".
//
//   npm run doctor
//
// Writes nothing. Every finding names the exact fix.
import { adminAuth, adminDb } from "./lib/firebase-admin";
import type { Project, Student } from "../lib/schema";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

interface Finding {
  severity: "BROKEN" | "WARN" | "INFO";
  what: string;
  fix: string;
}

async function main() {
  const findings: Finding[] = [];

  // ── load everything once ────────────────────────────────────────────────
  const [studentSnap, projectSnap, profileSnap] = await Promise.all([
    adminDb.collection("students").get(),
    adminDb.collection("projects").get(),
    adminDb.collection("profiles").get(),
  ]);

  const students = studentSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Student) }));
  const projects = projectSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Project) }));
  const profiles = new Map(profileSnap.docs.map((d) => [d.id, d.data() as { studentId?: string; isAdmin?: boolean }]));

  // Firebase Auth lists in pages of 1000; this faculty is nowhere near that,
  // but page anyway rather than silently truncating in a few years.
  const users: { uid: string; email: string; created: string; lastSignIn: string }[] = [];
  let pageToken: string | undefined;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    for (const u of page.users) {
      users.push({
        uid: u.uid,
        email: norm(u.email),
        created: u.metadata.creationTime,
        lastSignIn: u.metadata.lastSignInTime,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);

  const userByEmail = new Map(users.filter((u) => u.email).map((u) => [u.email, u]));
  const userByUid = new Map(users.map((u) => [u.uid, u]));
  const studentByOwner = new Map(students.filter((s) => s.ownerUid).map((s) => [s.ownerUid!, s]));

  console.log(
    `Loaded ${users.length} accounts, ${students.length} student cards, ` +
      `${projects.length} projects, ${profiles.size} profiles.\n`
  );

  // ── 1. duplicate emails on cards ────────────────────────────────────────
  const byEmail = new Map<string, typeof students>();
  for (const s of students) {
    const e = norm(s.email);
    if (!e) continue;
    byEmail.set(e, [...(byEmail.get(e) ?? []), s]);
  }
  for (const [email, list] of byEmail) {
    if (list.length > 1) {
      findings.push({
        severity: "BROKEN",
        what: `${list.length} student cards share the email ${email}: ${list.map((s) => `${s.name} (${s.id})`).join(", ")}`,
        fix: "Only one card may carry an address — the claim picks whichever it finds first. Clear the email on the duplicates or merge them.",
      });
    }
  }

  // ── 2. cards whose email has no account yet ─────────────────────────────
  const waiting = students.filter((s) => norm(s.email) && !s.ownerUid && !userByEmail.has(norm(s.email)));
  for (const s of waiting) {
    findings.push({
      severity: "INFO",
      what: `${s.name} — card is waiting for ${s.email}, but no one has ever signed in with that address`,
      fix: "Nothing is wrong server-side. They must sign in with EXACTLY that Google account; the card then claims itself.",
    });
  }

  // ── 3. cards whose email HAS an account, but never linked ───────────────
  // This is the real breakage: the person can sign in, the card is sitting
  // there with their address, and the auto-claim has not run or was denied.
  for (const s of students) {
    const e = norm(s.email);
    if (!e || s.ownerUid) continue;
    const u = userByEmail.get(e);
    if (!u) continue;

    // The claim runs at SIGN-IN, so a card added after this person's last
    // session cannot possibly have been claimed yet — that is the flow working,
    // not failing. Reporting it as BROKEN sent us hunting an unpublished-rules
    // bug that did not exist, which is the specific way a noisy health check
    // costs more than it saves.
    const lastSignIn = Date.parse(u.lastSignIn || "");
    const cardAdded = Number(s.createdAt) || 0;
    if (cardAdded && lastSignIn && cardAdded > lastSignIn) {
      findings.push({
        severity: "INFO",
        what: `${s.name} — their card was added after ${e} last signed in, so it is not claimed yet`,
        fix: "Nothing is wrong. It claims itself the next time they open the site signed in.",
      });
      continue;
    }

    findings.push({
      severity: "BROKEN",
      what: `${s.name} — account ${e} exists (last signed in ${u.lastSignIn}) but the card ${s.id} is still unclaimed`,
      fix: "Have them load the site once while signed in — the claim runs on sign-in. If it stays unclaimed, firestore.rules is likely not published: npm run rules:publish",
    });
  }

  // ── 4. accounts with no card at all ─────────────────────────────────────
  for (const u of users) {
    if (!u.email) continue;
    if (studentByOwner.has(u.uid)) continue;
    const pointer = profiles.get(u.uid);
    if (pointer?.studentId) continue;
    if (byEmail.has(u.email)) continue; // covered by #3
    findings.push({
      severity: "WARN",
      what: `${u.email} signed in (created ${u.created}) but has no card and no submission`,
      fix: "Either they never finished 'Create your page', or their card carries a different address. Add their Gmail to their card and it links on next sign-in.",
    });
  }

  // ── 5. profile pointers that dangle ─────────────────────────────────────
  for (const [uid, p] of profiles) {
    if (!p.studentId) continue;
    if (!students.some((s) => s.id === p.studentId)) {
      findings.push({
        severity: "BROKEN",
        what: `profiles/${uid} points at student ${p.studentId}, which no longer exists`,
        fix: "Delete that profile doc, or repoint studentId at the right card.",
      });
    }
    if (!userByUid.has(uid)) {
      findings.push({
        severity: "WARN",
        what: `profiles/${uid} has no matching Auth account (deleted user?)`,
        fix: "Safe to delete the profile doc.",
      });
    }
  }

  // ── 6. card ownerUid pointing at a dead account ─────────────────────────
  for (const s of students) {
    if (s.ownerUid && !userByUid.has(s.ownerUid)) {
      findings.push({
        severity: "BROKEN",
        what: `${s.name} (${s.id}) is claimed by uid ${s.ownerUid}, which has no Auth account`,
        fix: "Clear ownerUid and set claimed:false so the card can be claimed again.",
      });
    }
  }

  // ── 7. THE ONE THE STUDENTS ACTUALLY FEEL: on a team, can't edit ───────
  for (const p of projects) {
    for (const m of p.team ?? []) {
      const s = students.find((x) => x.id === m.studentId);
      if (!s) {
        findings.push({
          severity: "BROKEN",
          what: `project "${p.name}" lists team member ${m.name} (${m.studentId}), which is not a student card`,
          fix: "Re-save the team in the project editor to drop the stale entry.",
        });
        continue;
      }
      if (!s.ownerUid) continue; // unclaimed — expected, covered above
      if (p.memberUids?.[s.ownerUid] !== true) {
        findings.push({
          severity: "BROKEN",
          what: `${s.name} owns their card but is NOT in memberUids of "${p.name}" — "Edit project" will not appear for them`,
          fix: "They only need to load the site once (sync-membership self-heals on sign-in). To force it now, re-save the team in the project editor.",
        });
      }
    }
    // memberStudentIds is what sync-membership queries on; a project missing it
    // can never self-heal.
    const ids = p.memberStudentIds ?? [];
    const teamIds = (p.team ?? []).map((m) => m.studentId);
    if (teamIds.some((id) => !ids.includes(id))) {
      findings.push({
        severity: "BROKEN",
        what: `project "${p.name}" has team members missing from memberStudentIds — membership can never self-heal for them`,
        fix: "Re-save the team in the project editor; the update route rebuilds memberStudentIds.",
      });
    }
  }

  // ── 7b. a card pointing at a project that is gone ──────────────────────
  //
  // Silent and total: assertNoExistingProject reads graduationProject.id before
  // it queries anything, so a card left pointing at a deleted project refuses
  // its owner BOTH "create a project" and "join a project" — and the profile's
  // GP tab stops offering either. The routes now clear it (the delete route on
  // the way out, the self-serve guard on the way in), but a card stranded
  // before that shipped only heals when its owner next tries, so it is worth
  // naming here rather than waiting for the complaint.
  const projectIds = new Set(projects.map((p) => p.id));
  for (const s of students) {
    const pointer = s.graduationProject?.id;
    if (!pointer || projectIds.has(pointer)) continue;
    findings.push({
      severity: "BROKEN",
      what: `${s.name}'s card points at graduation project ${pointer}, which no longer exists — they cannot create or join another one`,
      fix: "It clears itself the next time they try to add a project. To fix it now, delete the graduationProject field on their card.",
    });
  }

  // ── 8. cards with no email — can never be claimed ───────────────────────
  const noEmail = students.filter((s) => !norm(s.email) && !s.ownerUid);
  for (const s of noEmail) {
    findings.push({
      severity: "WARN",
      what: `${s.name} (${s.id}) has no email and no owner — nobody can ever claim this card`,
      fix: "Add their Gmail to the card (admin → edit) so it can claim itself.",
    });
  }

  // ── report ──────────────────────────────────────────────────────────────
  const order = { BROKEN: 0, WARN: 1, INFO: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  if (!findings.length) {
    console.log("No problems found.");
    return;
  }
  let last = "";
  for (const f of findings) {
    if (f.severity !== last) {
      console.log(`\n──────── ${f.severity} ────────`);
      last = f.severity;
    }
    console.log(`\n  ${f.what}`);
    console.log(`    → ${f.fix}`);
  }
  const broken = findings.filter((f) => f.severity === "BROKEN").length;
  console.log(
    `\n\n${broken} broken, ${findings.filter((f) => f.severity === "WARN").length} warnings, ` +
      `${findings.filter((f) => f.severity === "INFO").length} informational.`
  );
}

main().catch((err) => {
  console.error("doctor crashed:", err);
  process.exitCode = 1;
});
