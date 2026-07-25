/* ═══════════════════════════════════════════════════════════
   EECE-Azhar — Account, Submission Portal & Admin Approvals
   Loaded as an ES module (type="module").
   Firebase Auth (Google) + Realtime Database.

   Flow:
     • Any signed-in user can submit student/project data.
     • Submissions land in /pending (NOT live).
     • Only ADMIN_EMAIL sees the Approvals panel and can publish
       a record to /students or /projects (then it shows on the site).
   The public site keeps reading /students and /projects (public read).
═══════════════════════════════════════════════════════════ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  push,
  set,
  update,
  remove,
  get,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* ════════════════════════════════════════════
   § 0 — CONFIG
════════════════════════════════════════════ */
// Only this account can approve submissions.
const ADMIN_EMAIL = "shehawey9@gmail.com";

// Cloudflare R2 public base (same bucket the main site reads photos from).
const R2_BASE = "https://pub-ce440e8089f54fd1b94098e019b0b3dd.r2.dev";

// Firebase web config (apiKey for a web app is NOT a secret — safe to ship).
const firebaseConfig = {
  apiKey: "AIzaSyCvR7PmDavZsOgEdDcBQRcmIBvb1tgVP88",
  authDomain: "eece-azhar-6f18d.firebaseapp.com",
  databaseURL: "https://eece-azhar-6f18d-default-rtdb.firebaseio.com",
  projectId: "eece-azhar-6f18d",
  storageBucket: "eece-azhar-6f18d.firebasestorage.app",
  messagingSenderId: "372393686015",
  appId: "1:372393686015:web:29e5ebc6bc99a8c151adca",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const provider = new GoogleAuthProvider();

// Keep the user signed in across refreshes/tabs (Facebook-style persistent
// session). browserLocalPersistence stores the session in localStorage so a page
// refresh restores it without bouncing through a sign-out/sign-in flash. This is
// best-effort: if the browser blocks storage we just fall back to the default.
let __authResolved = false; // flips true after the FIRST onAuthStateChanged fire
setPersistence(auth, browserLocalPersistence).catch((e) =>
  console.warn("Auth persistence fallback:", e.message)
);

let currentUser = null;
let isAdmin = false;
let pendingCache = {}; // id → entry (so Approve/Reject can read the data)
let myProfile = null;  // the signed-in user's /profiles/{uid} record (or null)
let adminAddMode = false; // admin is adding someone else directly (not editing self)
let adminEditTarget = null; // when an admin edits someone else's record, the student record being edited
let editMode = false;     // user explicitly chose to edit their existing profile

/* ════════════════════════════════════════════
   § 0.1 — INSTITUTION DATA (for the profile form selects)
   The site is for students across universities. These are common Egyptian
   universities / faculties / departments; users can always pick "Other…".
════════════════════════════════════════════ */
const UNIVERSITIES = [
  "Al-Azhar University",
  "Cairo University",
  "Ain Shams University",
  "Alexandria University",
  "Mansoura University",
  "Helwan University",
  "Zagazig University",
  "Assiut University",
  "Tanta University",
  "Benha University",
  "Menoufia University",
  "Suez Canal University",
  "South Valley University",
  "Fayoum University",
  "Beni-Suef University",
  "Kafr El-Sheikh University",
  "Damietta University",
  "Aswan University",
  "Minia University",
  "Sohag University",
  "Port Said University",
  "The British University in Egypt (BUE)",
  "German University in Cairo (GUC)",
  "American University in Cairo (AUC)",
  "Nile University",
  "Misr University for Science & Technology (MUST)",
  "Future University in Egypt (FUE)",
  "October 6 University",
  "Egyptian Russian University",
];
// Engineering-only — this site is for engineering students.
const FACULTIES = [
  "Faculty of Engineering",
  "Faculty of Engineering & Technology",
  "Faculty of Computers & Artificial Intelligence",
  "Faculty of Computers & Information",
  "Faculty of Computer Engineering",
  "Higher Institute of Engineering",
];
const DEPARTMENTS = [
  "Electronics and Communication Engineering",
  "Computer Engineering",
  "Electrical Power & Machines",
  "Mechanical Engineering",
  "Civil Engineering",
  "Architecture Engineering",
  "Mechatronics Engineering",
  "Biomedical Engineering",
  "Chemical Engineering",
  "Computer Science",
  "Information Systems",
  "Artificial Intelligence",
  "Software Engineering",
];

// Graduation-project categories. A broad, fixed menu so projects bucket
// consistently; anything missing can still be added via the "Other…" option,
// after which the typed value is remembered and offered to everyone.
const PROJECT_CATEGORIES = [
  "Digital IC Design",
  "ASIC Verification",
  "Embedded Systems",
  "Embedded Linux",
  "IoT",
  "Artificial Intelligence",
  "Machine Learning",
  "Computer Vision",
  "Robotics",
  "Control Systems",
  "Communications",
  "Signal Processing",
  "RF & Antennas",
  "Networking",
  "Power Electronics",
  "Biomedical",
  "Cybersecurity",
  "Software / Web",
];

// Broad engineering skills, grouped into categories for an easy-to-scan menu.
// Users can also add custom skills (they then appear under "Other" for everyone).
const SKILL_CATEGORIES = {
  "Programming Languages": [
    "C", "C++", "Python", "Java", "JavaScript", "TypeScript", "C#", "Go", "Rust",
    "MATLAB", "Bash/Shell", "Assembly", "SQL",
  ],
  "Embedded & Hardware": [
    "Embedded C", "Microcontrollers (AVR)", "STM32 / ARM Cortex", "ESP32 / ESP8266",
    "Arduino", "Raspberry Pi", "RTOS / FreeRTOS", "Device Drivers", "AUTOSAR",
    "CAN / LIN", "I2C / SPI / UART", "PCB Design", "Altium Designer", "KiCad",
    "Proteus", "Soldering", "Oscilloscope / Logic Analyzer",
  ],
  "Digital Design & Verification": [
    "VHDL", "Verilog", "SystemVerilog", "Digital Design (RTL)", "FPGA",
    "Xilinx Vivado", "ASIC Design", "UVM", "Static Timing Analysis",
    "Synthesis", "Cadence", "Synopsys",
  ],
  "Networking & Systems": [
    "Computer Networks", "TCP/IP", "Cisco / CCNA", "Network Security",
    "Linux", "Linux Kernel", "Docker", "Kubernetes", "CI/CD", "Git", "Ansible",
    "AWS", "Azure", "Google Cloud", "DevOps",
  ],
  "Software & Web": [
    "Data Structures & Algorithms", "OOP", "Design Patterns", "REST APIs",
    "React", "Node.js", "Flutter", "Android", "Databases", "MongoDB", "Firebase",
  ],
  "AI & Data": [
    "Machine Learning", "Deep Learning", "Computer Vision", "NLP",
    "TensorFlow", "PyTorch", "OpenCV", "Data Analysis", "Pandas / NumPy",
  ],
  "Signal & Communications": [
    "Signal Processing (DSP)", "Communication Systems", "RF Engineering",
    "Antenna Design", "Image Processing", "Control Systems",
  ],
  "Power & Mechatronics": [
    "Power Electronics", "Electrical Machines", "PLC", "SCADA",
    "Robotics", "ROS", "CAD / SolidWorks", "Simulink",
  ],
  "Tools & Soft Skills": [
    "Project Management", "Technical Writing", "Problem Solving", "Teamwork",
    "Presentation Skills",
  ],
};

/* ════════════════════════════════════════════
   § 1 — SMALL HELPERS
════════════════════════════════════════════ */
const $ = (id) => document.getElementById(id);

// Resolve a department id ("ece") to its display name via script.js's
// DEPARTMENTS_MAP (exposed as window.deptDisplayName — an ES module can't see
// script.js's top-level declarations directly). Falls back to the raw value
// so a pre-migration record that still carries the old full string, or a page
// where script.js hasn't finished loading yet, still renders something.
function deptName(id) {
  return typeof window.deptDisplayName === "function" ? window.deptDisplayName(id) : id;
}

/*
 * Optimistic auth paint. Firebase restoring the session is async, so on a refresh
 * the header would briefly show a skeleton before the avatar reappears. We cached
 * the last-known sign-in state (eece-auth-hint); paint it immediately so a
 * returning user sees their avatar instantly. onAuthStateChanged still runs and
 * corrects this if the cached guess is wrong (rare — only after a real sign-out
 * elsewhere). We do NOT mark body.auth-ready here, so a wrong guess still gets
 * reconciled the moment Firebase resolves.
 */
(function paintAuthHint() {
  let hint = null;
  try { hint = JSON.parse(localStorage.getItem("eece-auth-hint") || "null"); } catch (_) {}
  if (!hint || !hint.signedIn) return;
  const apply = () => {
    const loginBtn = $("loginBtn");
    const userMenu = $("userMenu");
    if (!userMenu) return;
    if (loginBtn) loginBtn.style.display = "none";
    userMenu.style.display = "flex";
    const av = $("userAvatar"), nm = $("userName");
    if (av && hint.photo) { av.src = hint.photo; av.style.display = ""; }
    if (nm && hint.name) nm.textContent = hint.name;
    document.body.classList.add("auth-ready", "is-authed");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply, { once: true });
  else apply();
})();

/**
 * Populate a <select> with options + an "Other…" entry that reveals a free-text
 * input (the element id is read from the select's data-other attribute).
 * Keeps things DRY across the 6 hierarchy selects (student + project forms).
 */
function fillSelectWithOther(selectId, values, { selected = "" } = {}) {
  const sel = $(selectId);
  if (!sel) return;
  const otherId = sel.dataset.other;
  const known = values.includes(selected);
  sel.innerHTML =
    `<option value="" disabled${selected ? "" : " selected"}>Select…</option>` +
    values.map((v) => `<option value="${esc(v)}"${v === selected ? " selected" : ""}>${esc(v)}</option>`).join("") +
    `<option value="__other"${selected && !known ? " selected" : ""}>Other…</option>`;
  if (otherId) {
    const other = $(otherId);
    if (other) {
      // If the saved value isn't in the list, show it in the "other" box.
      if (selected && !known) { other.value = selected; other.classList.remove("hidden"); }
      else { other.value = ""; other.classList.add("hidden"); }
      // Use onchange (idempotent — re-running this won't stack listeners).
      sel.onchange = () => {
        if (sel.value === "__other") { other.classList.remove("hidden"); other.focus(); }
        else other.classList.add("hidden");
      };
    }
  }
}

/** Read a hierarchy select that may use the "Other…" free-text fallback. */
function readSelectWithOther(selectId) {
  const sel = $(selectId);
  if (!sel) return "";
  if (sel.value === "__other") {
    const other = sel.dataset.other ? $(sel.dataset.other) : null;
    return other ? other.value.trim() : "";
  }
  return sel.value || "";
}

// A class year is valid only when it is EXACTLY four digits (e.g. 2026). This
// blocks fake/malformed graduation years like "24", "026", "abcd", "20266".
const CLASS_YEAR_RE = /^\d{4}$/;
function isValidClassYear(v) {
  return CLASS_YEAR_RE.test(String(v || "").trim());
}

// Set a static <select data-other> to `value`. If the value isn't one of the
// options, switch the select to "Other…" and put the value in the free-text box
// (so a saved custom class year survives an edit instead of snapping to default).
function setSelectWithOther(selectId, value) {
  const sel = $(selectId);
  if (!sel) return;
  const v = String(value == null ? "" : value).trim();
  const hasOption = [...sel.options].some((o) => o.value === v);
  const otherEl = sel.dataset.other ? $(sel.dataset.other) : null;
  if (v && hasOption) {
    sel.value = v;
    if (otherEl) { otherEl.value = ""; otherEl.classList.add("hidden"); }
  } else if (v && otherEl) {
    sel.value = "__other";
    otherEl.value = v;
    otherEl.classList.remove("hidden");
  } else if (v) {
    sel.value = v; // no "other" box available; best effort
  }
}

// Collapse a free-text value to a stable form: trim, collapse internal runs of
// whitespace to a single space, and strip stray surrounding punctuation. Used as
// the FIRST step before saving any institution/track value so trivial typing
// differences don't create near-duplicates.
function cleanText(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
}

// A case/space-insensitive key for de-duplication.
function dedupeKey(v) {
  return cleanText(v).toLowerCase();
}

// Canonicalise a value against the values ALREADY present in approved data: if a
// case/whitespace-insensitive match exists, reuse that exact spelling so
// "cairo university", "Cairo  University " and "Cairo University" all collapse to
// the one canonical label. Otherwise keep the user's cleaned text as the new
// canonical spelling. `pool` is the list of known values for this field.
function canonValue(v, pool) {
  const cleaned = cleanText(v);
  if (!cleaned) return "";
  const key = cleaned.toLowerCase();
  const hit = (pool || []).find((p) => dedupeKey(p) === key);
  return hit || cleaned;
}

// Every distinct track already used anywhere on the site (students + projects).
function knownTrackPool() {
  const byKey = new Map();
  const add = (v) => {
    const c = cleanText(v);
    if (c && !byKey.has(dedupeKey(c))) byKey.set(dedupeKey(c), c);
  };
  const eat = (coll, fields) => (Array.isArray(coll) ? coll : []).forEach((r) => {
    if (!r) return;
    fields.forEach((f) => {
      const v = r[f];
      (Array.isArray(v) ? v : v ? [v] : []).forEach(add);
    });
  });
  eat(window.STUDENTS, ["tracks", "track"]);
  eat(window.GRADUATION_PROJECTS, ["tracks", "track"]);
  return Array.from(byKey.values());
}

// Clean + canonicalise a tracks array, dropping case/whitespace duplicates and
// matching each entry to its canonical spelling from the known pool.
function canonTracks(arr) {
  const pool = knownTrackPool();
  const seen = new Set();
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach((t) => {
    const c = canonValue(t, pool);
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push(c); }
  });
  return out;
}

// Merge a curated built-in list with every distinct value already used by live
// students/projects on the site, so a university/faculty/department that someone
// registered (via "Other…") is offered to everyone else afterwards — i.e. the
// dropdowns grow dynamically from approved data, not just the hardcoded seed.
// De-duplicates case/whitespace-insensitively so spelling variants collapse.
function knownValues(builtin, field) {
  const byKey = new Map(); // dedupeKey → canonical display value
  const add = (v) => {
    const cleaned = cleanText(v);
    if (cleaned && !byKey.has(dedupeKey(cleaned))) byKey.set(dedupeKey(cleaned), cleaned);
  };
  (builtin || []).forEach(add);
  const eat = (coll) => {
    (Array.isArray(coll) ? coll : []).forEach((r) => {
      if (r && typeof r[field] === "string") add(r[field]);
    });
  };
  eat(window.STUDENTS);
  eat(window.GRADUATION_PROJECTS);
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
}

/** Fill every hierarchy select in both the student and project forms. */
function populateInstitutionSelects(profile) {
  const p = profile || {};
  const unis = knownValues(UNIVERSITIES, "university");
  const facs = knownValues(FACULTIES, "faculty");
  const deps = knownValues(DEPARTMENTS, "department");
  fillSelectWithOther("inputUniversity", unis, { selected: p.university || "" });
  fillSelectWithOther("inputFaculty", facs, { selected: p.faculty || "" });
  fillSelectWithOther("inputDepartment", deps, { selected: p.department || "" });
  fillSelectWithOther("pjUniversity", unis, { selected: "" });
  fillSelectWithOther("pjFaculty", facs, { selected: "" });
  fillSelectWithOther("pjDepartment", deps, { selected: "" });
}

/** Sanitize a string to be a valid Firebase key (mirrors the old server). */
function sanitizeKey(str) {
  return String(str).replace(/[\.\$\#\[\]\/\s]/g, "");
}

/**
 * The /projects key for a NEW project: the project's own name, made key-safe
 * (e.g. "V2X - Collision Avoidance" → "V2X-Collision-Avoidance"). Callers fall
 * back to the old "Category_Leader" placeholder when a project has no name.
 * The key is permanent once written — it anchors memberUids and the audit log —
 * so a later rename only moves the public /project/<slug> URL, never this.
 */
function projectKeyFromName(name) {
  return String(name || "")
    .trim()
    .replace(/[\.\$\#\[\]\/]/g, "") // characters Firebase forbids in a key
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Never overwrite an existing project: suffix -2, -3 … until the key is free. */
async function uniqueProjectKey(base) {
  let key = base;
  for (let n = 2; (await get(ref(db, `projects/${key}`))).exists(); n++) {
    key = `${base}-${n}`;
    if (n > 50) { key = `${base}-${Date.now().toString(36)}`; break; }
  }
  return key;
}

function sanitiseFileName(original) {
  const ext = original.split(".").pop().toLowerCase();
  const base = original.slice(0, original.lastIndexOf("."));
  const clean = base
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9_\-]/g, "");
  return `${clean || "photo"}.${ext}`;
}

/**
 * Headers for /api/upload calls. The API only serves signed-in members (it
 * verifies this Firebase ID token server-side), so every upload/delete must
 * carry it — an anonymous request gets a 401.
 */
async function apiAuthHeaders() {
  const headers = { "Content-Type": "application/json" };
  try {
    if (auth.currentUser) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  } catch (_) { /* no token → the request 401s and surfaces as a save error */ }
  return headers;
}

/** Fire an admin notification email (best-effort — never blocks the user). */
async function notifyAdmin(payload) {
  try {
    await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    // Non-fatal: the submission already succeeded; the email is just a bonus.
    console.warn("notifyAdmin failed:", e.message);
  }
}

/* Site-themed notification: use the global toast from script.js when present
   (it always is on this page); fall back to a native alert only if it's gone. */
function notify(msg) {
  if (typeof window.showToast === "function") window.showToast(msg);
  else alert(msg);
}

/* ════════════════════════════════════════════
   § 2 — AUTH (Google sign-in / out)
════════════════════════════════════════════ */
async function login() {
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    console.error("Sign-in failed:", err);
    if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") {
      notify("Sign-in failed: " + (err.message || err.code));
    }
  }
}

function logout() {
  signOut(auth).catch((e) => console.error("Sign-out failed:", e));
}

/* — Account dropdown menu — */
function openUserMenu() {
  const chip = $("userChip");
  const dd = $("userDropdown");
  if (!chip || !dd) return;
  dd.classList.add("open");
  chip.setAttribute("aria-expanded", "true");
}
function closeUserMenu() {
  const chip = $("userChip");
  const dd = $("userDropdown");
  if (!chip || !dd) return;
  dd.classList.remove("open");
  chip.setAttribute("aria-expanded", "false");
}
/** Close every open popup menu except an optional one to keep open. */
function closeAllPopups(except) {
  ["trackMenu", "skillMenu"].forEach((id) => {
    const el = $(id);
    if (el && el !== except) {
      el.classList.remove("open");
      const btn = el.previousElementSibling;
      if (btn && btn.classList.contains("track-select-btn")) btn.setAttribute("aria-expanded", "false");
    }
  });
  const dd = $("userDropdown");
  if (dd && dd !== except) closeUserMenu();
}
function toggleUserMenu() {
  const dd = $("userDropdown");
  if (!dd) return;
  dd.classList.contains("open") ? closeUserMenu() : openUserMenu();
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  isAdmin = !!user && user.email === ADMIN_EMAIL;
  window.__isAdmin = isAdmin; // so script.js can render admin-only controls
  window.__myUid = user ? user.uid : null; // so script.js can show the owner's Edit on the full profile
  myProfile = null;

  // Reveal the resolved auth state IMMEDIATELY — before the (async) profile
  // fetch below. The restored session is known the instant this callback fires,
  // so the header should show the avatar right away. Waiting for the profile
  // network round-trip is what made a refresh look like a sign-out → sign-in
  // flash. The profile-dependent bits (the "My profile" label) refresh once the
  // fetch resolves via the updateAuthUI() call at the end.
  if (!__authResolved) {
    __authResolved = true;
    document.body.classList.add("auth-ready");
    document.body.classList.toggle("is-authed", !!user);
    updateAuthUI();
  }
  // Re-render the yearbook so admin delete buttons appear/disappear.
  // No entrance animation — this is a silent in-place refresh, not a navigation.
  if (typeof window.applyFilters === "function" && document.body.dataset.mode === "yearbook") {
    window.applyFilters(false);
  }
  if (user) {
    // Load this account's profile so the form acts as create vs edit.
    try {
      const snap = await get(ref(db, `profiles/${user.uid}`));
      myProfile = snap.exists() ? snap.val() : null;
    } catch (e) {
      console.warn("Could not load profile:", e.message);
    }
    // No live profile? Maybe they have a PENDING submission (stored only under
    // /pending for privacy). Load it so the owner still sees their own pending
    // data (form prefilled, "pending" badge) instead of a blank create form.
    if (!myProfile) {
      try {
        const psnap = await get(ref(db, `pending/profile_${user.uid}`));
        if (psnap.exists()) {
          const p = psnap.val();
          if (p && p.payload) myProfile = { ...p.payload, status: "pending", uid: user.uid, createdAt: p.createdAt };
        }
      } catch (_) { /* pending read is owner/admin only; ignore otherwise */ }
    }
    // No /profiles entry yet? If an existing yearbook card carries this user's
    // Gmail (assigned by the admin in Firebase), adopt it SILENTLY as their
    // live profile — as if they'd registered it themselves — and persist the
    // link (ownerUid) so it sticks. Brand-new users just create a profile.
    if (!myProfile) {
      const card = findClaimableCard(user.email, await studentsForClaim());
      if (card) {
        const realKey = card._key || sanitizeKey(card.name);
        // Stamp the card's ownerUid FIRST (by its REAL Firebase key — set by
        // mergeStudentSources) so it isn't matched again. Best-effort on its
        // own: the rules validate this write against the card's assigned email.
        try {
          if (card.ownerUid !== user.uid) {
            await set(ref(db, `students/${realKey}/ownerUid`), user.uid);
          }
        } catch (e) {
          console.warn("ownerUid stamp failed (are the latest rules published?):", e.message);
        }
        // claimKey is what authorises this live write in the rules: a profile
        // may only go straight to "live" when students/<claimKey>/ownerUid is
        // the caller — i.e. the admin pre-assigned them this card by email.
        myProfile = { ...profileFromLegacy(card), status: "live", email: user.email, uid: user.uid, claimKey: realKey };
        try {
          await set(ref(db, `profiles/${user.uid}`), {
            ...myProfile,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
        } catch (e) {
          console.warn("Auto-link card failed:", e.message);
          myProfile = null; // nothing persisted — don't pretend they're linked
        }
      }
    }
    // Fire-and-forget: make sure this account's uid is stamped into its
    // project (team entry + memberUids). Runs AFTER the claim above so a
    // freshly stamped ownerUid is already in /students for the rules to check.
    ensureProjectMembership(user);
  }
  updateAuthUI();
  // Signing in should NOT yank the user onto their profile — just sign in and
  // leave them where they are. Only refresh the submit page's form if they're
  // actually sitting on it; opening "My profile" is an explicit action.
  if (document.body.dataset.mode === "submit") hydrateProfileForm();
  // If admin is already viewing the Approvals panel, refresh it.
  if (isAdmin && document.body.dataset.mode === "admin") loadPending();
  // Now that auth is known, bounce a non-admin off the /admin route if they
  // cold-loaded straight onto it (the guard couldn't decide before this fired).
  if (!isAdmin && document.body.dataset.mode === "admin" &&
      typeof window.enforceAdminRoute === "function") {
    window.enforceAdminRoute();
  }

  // The full profile may already be open (e.g. a refresh on /profile/<id>
  // reopened it before auth resolved). Now that we know who's signed in, re-run
  // openFullProfile for the SAME student so the owner's "Edit profile" button
  // appears and the project-edit controls unlock — without it the Edit button
  // would stay hidden until the next navigation. (script.js exposes the helper.)
  if (document.body.dataset.mode === "profile" &&
      typeof window.refreshOpenProfileAuth === "function") {
    window.refreshOpenProfileAuth();
  }

  // Same idea for an open project card: its Edit / history buttons render by
  // auth state, which may resolve after a /project/<key> deep link already put
  // the card on screen. No-op when no card is open.
  if (typeof window.refreshOpenProjectAuth === "function") {
    window.refreshOpenProjectAuth();
  }

  // Mark auth as resolved so the UI can stop showing the "checking session"
  // state. The very first callback is the real, restored session — there is no
  // separate "signed out then in" flash once we gate the UI on this flag.
  document.body.classList.add("auth-ready");
  document.body.classList.toggle("is-authed", !!user);
});

/**
 * Find an existing, unclaimed (no ownerUid) yearbook card that belongs to this
 * account. The admin assigns each current student their fixed Gmail in the
 * Firebase /students/{key}/email field (see scripts/set-student-emails.mjs);
 * when they sign in with that Gmail we match it here so their profile links to
 * their existing card automatically.
 *
 * EMAIL ONLY — deliberately. A display-name fallback used to live here, but a
 * Google display name is self-chosen: anyone could rename themselves to a
 * classmate and silently adopt that classmate's card, photo and all. An email
 * is verified by Google and assigned by the admin, so it's the only safe key.
 * Someone with no matching card simply creates their own profile instead.
 */
function findClaimableCard(email, students) {
  if (!Array.isArray(students)) return null;
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const e = norm(email);
  if (!e) return null;
  return students.find((s) => !s.ownerUid && norm(s.email) === e) || null;
}

/**
 * The yearbook data used for claiming. window.STUDENTS is filled by script.js's
 * own (async, retrying) fetch — auth usually resolves FIRST, and the old code
 * silently found no card and dropped the user on a blank create form. Fetch
 * /students directly instead when the merged list isn't ready yet; /students is
 * public-read and this needs only email/ownerUid/name/_key.
 */
async function studentsForClaim() {
  if (Array.isArray(window.STUDENTS) && window.STUDENTS.length) return window.STUDENTS;
  try {
    const res = await fetch(`${firebaseConfig.databaseURL}/students.json`);
    const data = await res.json();
    if (!data) return [];
    return Array.isArray(data)
      ? data.map((s, i) => (s ? { ...s, _key: String(i) } : null)).filter(Boolean)
      : Object.entries(data).map(([k, s]) => ({ ...s, _key: k }));
  } catch (_) {
    return [];
  }
}

/**
 * Link a signed-in account into its graduation project: stamp the uid on the
 * team entry that carries this user's card key, and add the uid to memberUids.
 * The admin's project editor already stamps members who claimed BEFORE the
 * project was saved; this covers the opposite order — a card claimed AFTER the
 * project existed used to stay a "half member" (project visible on the profile,
 * Edit locked) until the admin re-saved the team. Runs on every sign-in and
 * self-heals quietly. The rules only allow the initial memberUids write when
 * the named team entry's card key points at a students record this uid owns,
 * so nobody can stamp themselves into someone else's project.
 */
async function ensureProjectMembership(user) {
  if (!user) return;
  try {
    // Raw /students and /projects (both public-read), NOT the merged in-memory
    // copies: we need the legacy card key and the keyed team objects, and the
    // merged views rename/flatten both.
    const [sRes, pRes] = await Promise.all([
      fetch(`${firebaseConfig.databaseURL}/students.json`),
      fetch(`${firebaseConfig.databaseURL}/projects.json`),
    ]);
    const studentsData = (await sRes.json()) || {};
    const projectsData = (await pRes.json()) || {};
    const cardKey = Object.keys(studentsData).find(
      (k) => studentsData[k] && studentsData[k].ownerUid === user.uid
    );
    if (!cardKey) return; // no claimed card → nothing to link
    for (const [pid, p] of Object.entries(projectsData)) {
      const team = (p && p.team && !Array.isArray(p.team)) ? p.team : {};
      const entryKey = Object.keys(team).find((k) => team[k] && team[k].key === cardKey);
      if (!entryKey) continue;
      let wrote = false;
      // Order matters. The self-stamp rule validates the memberUids VALUE as
      // the team-entry key (entry.key → students/<key>.ownerUid must be this
      // uid); once that write lands the account is a member, so the follow-up
      // writes pass the ordinary member rule, and the value is normalised to
      // the boolean the admin editor writes.
      if (!(p.memberUids && p.memberUids[user.uid])) {
        await set(ref(db, `projects/${pid}/memberUids/${user.uid}`), entryKey);
        wrote = true;
      }
      if (team[entryKey].uid !== user.uid) {
        await set(ref(db, `projects/${pid}/team/${entryKey}/uid`), user.uid);
        wrote = true;
      }
      if (!(p.memberUids && p.memberUids[user.uid] === true)) {
        await set(ref(db, `projects/${pid}/memberUids/${user.uid}`), true);
        wrote = true;
      }
      if (wrote && typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
      return; // a student belongs to one GP project
    }
  } catch (e) {
    console.warn("Project membership self-stamp failed:", e.message);
  }
}

/** Build a myProfile-shaped object from a legacy /students record (for claiming). */
function profileFromLegacy(rec) {
  return {
    name: rec.name,
    gender: rec.gender || "",
    photo: rec.photo && rec.photo.startsWith("http") ? rec.photo.split("/").pop() : (rec.photo || ""),
    tracks: rec.tracks || [],
    skills: rec.skills || [],
    color: rec.color || "",
    university: rec.university || "",
    faculty: rec.faculty || "",
    department: rec.department || "",
    classYear: rec.classYear || "",
    social: rec.social || {},
    status: "claim", // sentinel: not yet a real profile
  };
}

/**
 * Fill the profile form from myProfile (edit mode) or reset it (create mode),
 * and update the heading / submit-button copy + any status badge.
 */
function hydrateProfileForm() {
  const form = $("submissionForm");
  if (!form) return;

  const titleEl = $("portalSubmitTitle");
  const subEl = $("portalSubmitSubtitle");
  const btnLabel = $("btnGenerate")?.querySelector(".btn-label");
  const badge = $("profileStatusBadge");
  const typeToggle = document.querySelector(".type-toggle-container");

  // The admin Gmail field shows in both admin modes (add / edit-someone-else).
  const adminEmailGroup = $("adminEmailGroup");
  if (adminEmailGroup) adminEmailGroup.style.display = (adminAddMode || adminEditTarget) ? "" : "none";

  // Admin "add someone directly" mode — blank form, writes live, no approval.
  if (adminAddMode && !adminEditTarget) {
    populateInstitutionSelects(null);
    if (typeof window._setSelectedTracks === "function") window._setSelectedTracks([]);
    if ($("inputEmail")) $("inputEmail").value = "";
    if (titleEl) titleEl.textContent = "Add a student";
    if (subEl) subEl.textContent = "Admin: this student goes live on the site immediately.";
    if (btnLabel) btnLabel.textContent = "➕ Add student (live)";
    if (badge) badge.style.display = "none";
    if (typeToggle) typeToggle.style.display = "none"; // students only here
    const ts = $("typeStudent"); if (ts) ts.checked = true;
    return;
  }

  // Admin "edit someone else" mode — prefill the form from their live record and
  // write straight back (no approval). Reuses the normal student form fields.
  if (adminEditTarget) {
    const t = adminEditTarget;
    if (typeToggle) typeToggle.style.display = "none";
    populateInstitutionSelects(t);
    if ($("inputName")) $("inputName").value = t.name || "";
    if ($("inputEmail")) $("inputEmail").value = t.email || "";
    if ($("inputGender")) $("inputGender").value = t.gender || "";
    if (t.classYear) setSelectWithOther("inputClassYear", t.classYear);
    const tsoc = t.social || {};
    if ($("inputLinkedin")) $("inputLinkedin").value = tsoc.linkedin || "";
    if ($("inputGithub")) $("inputGithub").value = tsoc.github || "";
    if ($("inputWhatsapp")) $("inputWhatsapp").value = tsoc.whatsapp || "";
    if ($("inputFacebook")) $("inputFacebook").value = tsoc.facebook || "";
    prefillTracks(t.tracks || t.track || []);
    if (typeof window._setSelectedSkills === "function") window._setSelectedSkills(t.skills || []);
    if (typeof window._setEditHeader === "function") window._setEditHeader(t.photo ? (String(t.photo).startsWith("http") ? t.photo : `${R2_BASE}/${t.photo}`) : "", t.cover ? (String(t.cover).startsWith("http") ? t.cover : `${R2_BASE}/${t.cover}`) : "");
    if (titleEl) titleEl.textContent = `Edit: ${t.name || "student"}`;
    if (subEl) subEl.textContent = "Admin: editing this student — changes go live immediately.";
    if (btnLabel) btnLabel.textContent = "💾 Save (live)";
    if (badge) badge.style.display = "none";
    const ts = $("typeStudent"); if (ts) ts.checked = true;
    const fw = $("submitFormWrap"); if (fw) fw.style.display = "block";
    return;
  }
  // Edit Profile is student-only now — graduation projects are created/edited
  // from the profile's "Graduation Project" tab, so hide the student/project
  // toggle and force the student form.
  if (typeToggle) typeToggle.style.display = "none";
  const tsForce = $("typeStudent"); if (tsForce) tsForce.checked = true;
  formState.submissionType = "student";
  const sc = $("studentFormContainer"); if (sc) { sc.classList.add("active"); sc.classList.remove("hidden"); }
  const pc = $("projectFormContainer"); if (pc) { pc.classList.remove("active"); pc.classList.add("hidden"); }

  // Existing profile + not actively editing → show the Facebook-style full
  // profile page (same layout used when opening someone's card), instead of the
  // old read-only form card. The owner's Edit button on that page comes back here.
  const profileView = $("profileView");
  const formWrap = $("submitFormWrap");
  if (myProfile && !editMode) {
    if (profileView) profileView.style.display = "none";
    if (formWrap) formWrap.style.display = "none";
    if (typeof window.openFullProfile === "function") {
      window.openFullProfile(profileToStudent(myProfile), { returnMode: "home" });
    } else {
      // Fallback to the legacy view card if the full-profile module isn't ready.
      renderProfileView();
      if (profileView) profileView.style.display = "block";
    }
    return;
  }
  if (profileView) profileView.style.display = "none";
  if (formWrap && currentUser) formWrap.style.display = "block";

  populateInstitutionSelects(myProfile);

  if (myProfile) {
    // Edit mode — prefill student fields.
    if ($("inputName")) $("inputName").value = myProfile.name || "";
    if ($("inputGender")) $("inputGender").value = myProfile.gender || "";
    if (myProfile.classYear) setSelectWithOther("inputClassYear", myProfile.classYear);
    const soc = myProfile.social || {};
    if ($("inputLinkedin")) $("inputLinkedin").value = soc.linkedin || "";
    if ($("inputGithub")) $("inputGithub").value = soc.github || "";
    if ($("inputWhatsapp")) $("inputWhatsapp").value = soc.whatsapp || "";
    if ($("inputFacebook")) $("inputFacebook").value = soc.facebook || "";
    // Tracks + skills
    prefillTracks(myProfile.tracks || myProfile.track || []);
    if (typeof window._setSelectedSkills === "function") window._setSelectedSkills(myProfile.skills || []);
    // Existing photo preview
    if (myProfile.photo) showExistingPhoto(myProfile.photo);
    // Carry the existing cover path so an edit that doesn't change the cover
    // keeps it; paint the profile-style header (avatar + cover) for editing.
    formState.coverFile = null;
    formState.coverPath = myProfile.cover || "";
    if (typeof window._setEditHeader === "function") {
      const toUrl = (p) => p ? (String(p).startsWith("http") ? p : `${R2_BASE}/${p}`) : "";
      window._setEditHeader(toUrl(myProfile.photo), toUrl(myProfile.cover));
    }

    const live = myProfile.status === "live";
    if (titleEl) titleEl.textContent = "Your Profile";
    if (subEl) subEl.textContent = live
      ? "Edit your details below — changes appear on the site instantly."
      : "Your profile is awaiting admin approval. You can still edit it.";
    if (btnLabel) btnLabel.textContent = live ? "💾 Save changes" : "💾 Update submission";
    if (badge) {
      badge.style.display = "";
      badge.textContent = live ? "● Live" : "● Pending approval";
      badge.className = "profile-status-badge " + (live ? "is-live" : "is-pending");
    }
    // Force the Student type for an existing student profile.
    const ts = $("typeStudent"); if (ts) ts.checked = true;
  } else {
    // Create mode — clean slate (keep Google name prefill via updateAuthUI).
    if (titleEl) titleEl.textContent = "Create your profile";
    if (subEl) subEl.textContent = "Fill in your details — your card goes live once an admin approves it ✅";
    if (btnLabel) btnLabel.textContent = "⚡ Create profile";
    if (badge) badge.style.display = "none";
    formState.coverFile = null;
    formState.coverPath = "";
    if (typeof window._resetEditHeader === "function") window._resetEditHeader();
  }

  renderMyProjects();
}

/** List the graduation projects the signed-in user is a member of, on their profile. */
function renderMyProjects() {
  const wrap = $("myProjectsWrap");
  const list = $("myProjectsList");
  if (!wrap || !list) return;
  // Match ONLY by explicit ids — the account uid in memberUids, or a team
  // entry carrying this account's uid / this user's linked card key. Names
  // are never a membership signal (they aren't unique).
  const myUid = currentUser ? currentUser.uid : "";
  const myKey = (myProfile && myProfile.claimKey) || "";
  const projects = Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : [];
  const found = projects.filter((p) => {
    // Truthy, not === true: a self-stamped membership briefly holds the team
    // entry key (see ensureProjectMembership) before it's normalised to true.
    if (myUid && p.memberUids && p.memberUids[myUid]) return true;
    const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
    return team.some((m) =>
      (m.uid && myUid && m.uid === myUid) ||
      (m.key && myKey && m.key === myKey));
  });
  if (!found.length) { wrap.style.display = "none"; return; }
  wrap.style.display = "";
  list.innerHTML = found.map((p) => {
    const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
    const mates = team.map((m) => esc(m.name) + (m.leader ? " ★" : "")).join(", ");
    return `<div class="my-project-item">
      <div class="my-project-head">${esc(p.icon || "🚀")} <strong>${esc(p.category || "Project")}</strong>
        <span class="my-project-meta">${esc(p.classYear || "")}</span></div>
      <div class="my-project-team">${mates}</div>
    </div>`;
  }).join("");
}

/**
 * Map the signed-in user's /profiles record to the student shape that
 * openFullProfile() expects (it reads `track`, not `tracks`, and needs
 * ownerUid so the owner's Edit button appears).
 */
function profileToStudent(p) {
  if (!p) return null;
  return {
    ...p,
    tracks: p.tracks || [],
    skills: p.skills || [],
    social: p.social || {},
    ownerUid: p.ownerUid || p.uid || (currentUser && currentUser.uid) || "",
  };
}

/** Render the read-only profile view card (photo → name → meta → tracks → skills → links). */
function renderProfileView() {
  const p = myProfile;
  if (!p) return;
  const initials = (p.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const av = $("pvAvatar");
  if (av) {
    if (p.photo) {
      const url = String(p.photo).startsWith("http") ? p.photo : `${R2_BASE}/${p.photo}`;
      av.style.backgroundImage = `url("${url}")`;
      av.style.background = `center/cover no-repeat url("${url}")`;
      av.textContent = "";
    } else {
      av.style.background = p.color || "var(--gradient-2)";
      av.textContent = initials;
    }
  }
  setText("pvName", p.name || "");
  const metaBits = [deptName(p.department), p.university, p.classYear ? `Class of ${p.classYear}` : ""].filter(Boolean);
  setText("pvMeta", metaBits.join(" · "));

  // Status pill in the name row
  const nameEl = $("pvName");
  if (nameEl && !nameEl.querySelector(".pv-status")) {
    const pill = document.createElement("span");
    pill.className = "pv-status";
    nameEl.appendChild(pill);
  }
  const pill = nameEl && nameEl.querySelector(".pv-status");
  if (pill) {
    const live = p.status === "live";
    pill.textContent = live ? "● Live" : "● Pending";
    pill.className = "pv-status " + (live ? "is-live" : "is-pending");
  }

  const chips = (arr, cls = "chip") => (arr || []).map((x) => `<span class="${cls}">${esc(x)}</span>`).join("");
  const tracks = p.tracks || p.track || [];
  const skills = p.skills || [];
  fillBlock("pvTracksWrap", "pvTracks", chips(tracks));
  fillBlock("pvSkillsWrap", "pvSkills", chips(skills, "chip chip-skill"));

  // Social links
  const soc = p.social || {};
  const order = [["linkedin", "LinkedIn"], ["github", "GitHub"], ["whatsapp", "WhatsApp"], ["facebook", "Facebook"]];
  const links = order
    .filter(([k]) => soc[k])
    .map(([k, label]) => `<span class="pv-link">${label}</span>`)
    .join("");
  fillBlock("pvSocialWrap", "pvSocial", links);
}
function setText(id, t) { const el = $(id); if (el) el.textContent = t; }
function fillBlock(wrapId, innerId, html) {
  const wrap = $(wrapId), inner = $(innerId);
  if (inner) inner.innerHTML = html;
  if (wrap) wrap.style.display = html ? "" : "none";
}

/** Load the saved tracks into the multi-select (handled inside the form module). */
function prefillTracks(tracks) {
  if (typeof window._setSelectedTracks === "function") window._setSelectedTracks(tracks);
}

/** Show the user's already-uploaded R2 photo in the drop-zone preview. */
function showExistingPhoto(photoName) {
  const preview = $("photoPreview");
  const idle = $("dropIdle");
  const prev = $("dropPreview");
  const fileName = $("photoFileName");
  if (!preview || !idle || !prev) return;
  const url = photoName.startsWith("http") ? photoName : `${R2_BASE}/${photoName}`;
  preview.src = url;
  if (fileName) fileName.textContent = photoName;
  idle.classList.add("hidden");
  prev.classList.remove("hidden");
}

/** Reflect auth state everywhere: header menu, admin items, gates. */
function updateAuthUI() {
  const loginBtn = $("loginBtn");
  const userMenu = $("userMenu");
  const adminItem = $("menuAdminBtn");

  // Cache the resolved sign-in state so the NEXT page load can paint the right
  // header instantly (optimistic UI) instead of flashing a skeleton while
  // Firebase restores the session. Cleared on sign-out below.
  try {
    if (currentUser) {
      localStorage.setItem("eece-auth-hint", JSON.stringify({
        signedIn: true,
        photo: currentUser.photoURL || "",
        name: currentUser.displayName || currentUser.email || "Account",
      }));
    } else {
      localStorage.removeItem("eece-auth-hint");
    }
  } catch (_) {}

  if (currentUser) {
    if (loginBtn) loginBtn.style.display = "none";
    if (userMenu) {
      userMenu.style.display = "flex";
      const av = $("userAvatar");
      const nm = $("userName");
      if (av) {
        if (currentUser.photoURL) {
          av.src = currentUser.photoURL;
          av.style.display = "";
        } else {
          av.style.display = "none";
        }
      }
      if (nm) nm.textContent = currentUser.displayName || currentUser.email || "Account";
    }
  } else {
    if (loginBtn) loginBtn.style.display = "";
    if (userMenu) userMenu.style.display = "none";
    closeUserMenu();
    // If a signed-out user was sitting on a portal page, send them home.
    if (typeof window.switchMode === "function" &&
        (document.body.dataset.mode === "submit" || document.body.dataset.mode === "admin")) {
      window.switchMode("home");
    }
  }

  // Admin-only menu items
  if (adminItem) adminItem.style.display = isAdmin ? "" : "none";
  const menuAdminAdd = $("menuAdminAddBtn");
  const menuAdminEdit = $("menuAdminEditBtn");
  const menuAdminAddProj = $("menuAdminAddProjBtn");
  const menuAdminEditProj = $("menuAdminEditProjBtn");
  if (menuAdminAdd) menuAdminAdd.style.display = isAdmin ? "" : "none";
  if (menuAdminEdit) menuAdminEdit.style.display = isAdmin ? "" : "none";
  if (menuAdminAddProj) menuAdminAddProj.style.display = isAdmin ? "" : "none";
  if (menuAdminEditProj) menuAdminEditProj.style.display = isAdmin ? "" : "none";

  // Dropdown profile item: "Create profile" (no profile yet) → "My profile".
  const menuSubmitLabel = document.querySelector("#menuSubmitBtn span");
  if (menuSubmitLabel) menuSubmitLabel.textContent = myProfile ? "My profile" : "Create profile";
  // Match the icon to the action: a plain person icon for "My profile" (it just
  // opens the existing profile), a person-with-plus for "Create profile".
  const menuSubmitIcon = $("menuSubmitIcon");
  if (menuSubmitIcon) {
    menuSubmitIcon.innerHTML = myProfile
      ? `<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>`
      : `<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/>`;
  }

  // Home CTA mirrors the same wording.
  const homeCta = $("homeProfileCta");
  if (homeCta) homeCta.textContent = currentUser
    ? (myProfile ? "My profile" : "Create your profile")
    : "Create your profile";

  // Submit section: gate vs form
  const submitGate = $("submitLoginGate");
  const submitForm = $("submitFormWrap");
  if (submitGate && submitForm) {
    submitGate.style.display = currentUser ? "none" : "block";
    submitForm.style.display = currentUser ? "block" : "none";
    const who = $("submitAsWho");
    if (who && currentUser) {
      who.textContent = currentUser.displayName || currentUser.email || "";
    }
    // Prefill name from the Google profile (only if empty).
    const nameEl = $("inputName");
    if (nameEl && currentUser && !nameEl.value) {
      nameEl.value = currentUser.displayName || "";
    }
  }

  // Admin section: gate vs panel
  const adminGate = $("adminLoginGate");
  const adminPanel = $("adminPanel");
  if (adminGate && adminPanel) {
    adminGate.style.display = isAdmin ? "none" : "block";
    adminPanel.style.display = isAdmin ? "block" : "none";
    const msg = $("adminGateMsg");
    if (msg) {
      msg.textContent = currentUser
        ? "This account is not the administrator. Approvals are restricted."
        : "Sign in with the administrator account to review submissions.";
    }
  }
}

/* ════════════════════════════════════════════
  § 3 — SUBMISSION FORM
  (ported from the standalone Submit_form portal)
════════════════════════════════════════════ */
let formState = {
  submissionType: "student",
  photoFile: null,
  photoPath: "",
  coverFile: null,      // pending cover-photo upload (edit-page header)
  coverPath: "",        // R2 path of the current/new cover photo
  selectedColor: "linear-gradient(135deg, #ef4444, #b91c1c)",
  isUploading: false,
};

// Reveal/hide a select's "Other…" free-text input. Used for the class-year
// selects, which are populated statically in the HTML (not by fillSelectWithOther),
// so they need their toggle wired explicitly.
function wireOtherToggle(selectId) {
  const sel = $(selectId);
  if (!sel || !sel.dataset.other) return;
  const other = $(sel.dataset.other);
  if (!other) return;
  const sync = () => {
    if (sel.value === "__other") { other.classList.remove("hidden"); }
    else { other.classList.add("hidden"); }
  };
  sel.onchange = sync;
  sync();
}

function initSubmissionForm() {
  const form = $("submissionForm");
  if (!form) return;

  // Class-year selects expose an "Other…" → 4-digit free-text entry.
  wireOtherToggle("inputClassYear");
  wireOtherToggle("pjClassYear");

  const typeStudent = $("typeStudent");
  const typeProject = $("typeProject");
  const studentContainer = $("studentFormContainer");
  const projectContainer = $("projectFormContainer");
  const inputCategory = $("inputCategory");
  const inputCategoryOther = $("inputCategoryOther");
  const teamMembersList = $("teamMembersList");
  const btnAddMember = $("btnAddMember");
  const inputTrackOther = $("inputTrackOther");
  const trackChips = $("trackChips");
  const validationErrors = $("validationErrors");
  const dropZone = $("dropZone");
  const photoInput = $("photoInput");
  const dropIdle = $("dropIdle");
  const dropPreview = $("dropPreview");
  const photoPreview = $("photoPreview");
  const photoFileName = $("photoFileName");
  const photoPathDisplay = $("photoPathDisplay");
  const btnRemovePhoto = $("btnRemovePhoto");
  const editAvatar = $("editAvatar");
  const editAvatarInitials = $("editAvatarInitials");
  const editCover = $("editCover");
  const coverInput = $("coverInput");
  const btnGenerate = $("btnGenerate");
  const uploadProgress = $("uploadProgress");
  const progressBar = $("progressBar");
  const stepPhotoStatus = $("stepPhotoStatus");
  const stepCodeStatus = $("stepCodeStatus");
  const firebaseSuccess = $("firebaseSuccess");

  /* — Type toggle (student / project) — */
  [typeStudent, typeProject].forEach((radio) => {
    radio.addEventListener("change", (e) => {
      formState.submissionType = e.target.value;
      const isStudent = formState.submissionType === "student";
      studentContainer.classList.toggle("active", isStudent);
      studentContainer.classList.toggle("hidden", !isStudent);
      projectContainer.classList.toggle("active", !isStudent);
      projectContainer.classList.toggle("hidden", isStudent);
      validationErrors.classList.add("hidden");
    });
  });

  /* — Category options (full list + anything already used, deduped) — */
  if (inputCategory) {
    const byKey = new Map();
    const add = (v) => { const c = cleanText(v); if (c && !byKey.has(dedupeKey(c))) byKey.set(dedupeKey(c), c); };
    PROJECT_CATEGORIES.forEach(add);
    (Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : [])
      .forEach((p) => { if (p && typeof p.category === "string") add(p.category); });
    const opts = Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
    inputCategory.innerHTML =
      `<option value="" disabled selected>Select project category...</option>` +
      opts.map((v) => `<option value="${v}">${v}</option>`).join("") +
      `<option value="other">Other...</option>`;
  }

  /* — Category "other" — */
  inputCategory.addEventListener("change", () => {
    if (inputCategory.value === "other") {
      inputCategoryOther.classList.remove("hidden");
      inputCategoryOther.focus();
    } else {
      inputCategoryOther.classList.add("hidden");
    }
  });

  /* — Dynamic team list — */
  // Shared <datalist> of registered yearbook students for team-member
  // autocomplete (so projects link to real, registered people).
  function ensureStudentsDatalist() {
    let dl = $("registeredStudentsList");
    if (!dl) {
      dl = document.createElement("datalist");
      dl.id = "registeredStudentsList";
      document.body.appendChild(dl);
    }
    const names = Array.isArray(window.STUDENTS)
      ? [...new Set(window.STUDENTS.map((s) => s.name).filter(Boolean))].sort((a, b) => a.localeCompare(b))
      : [];
    dl.innerHTML = names.map((n) => `<option value="${n.replace(/"/g, "&quot;")}"></option>`).join("");
  }

  function createTeamRow(isLeader = false) {
    ensureStudentsDatalist();
    const row = document.createElement("div");
    row.className = "team-member-row";
    const uid = Math.random().toString(36).substr(2, 9);
    row.innerHTML = `
        <input type="text" class="member-name" list="registeredStudentsList" placeholder="Start typing a registered name…" autocomplete="off" />
        <label class="leader-label" for="leader_${uid}">
            <input type="radio" name="teamLeader" id="leader_${uid}" value="1" ${isLeader ? "checked" : ""} />
            Leader
        </label>
        <button type="button" class="btn-remove btn-remove-member" title="Remove member">✕</button>`;
    row.querySelector(".btn-remove-member").addEventListener("click", () => {
      if (teamMembersList.children.length > 1) row.remove();
      else showValidation(["A team must have at least one member."]);
    });
    return row;
  }
  teamMembersList.innerHTML = "";
  teamMembersList.appendChild(createTeamRow(true));
  btnAddMember.addEventListener("click", () =>
    teamMembersList.appendChild(createTeamRow(false)),
  );

  /* — Photo drag / drop / preview — */
  // Mirror the chosen/loaded photo onto the profile-style avatar at the top of
  // the form (the avatar is what users click now; the old drop-zone is hidden).
  function setEditAvatarImage(src) {
    if (!editAvatar) return;
    if (src) {
      editAvatar.style.backgroundImage = `url("${src}")`;
      editAvatar.classList.add("has-photo");
      if (editAvatarInitials) editAvatarInitials.textContent = "";
    } else {
      editAvatar.style.backgroundImage = "";
      editAvatar.classList.remove("has-photo");
      if (editAvatarInitials) editAvatarInitials.textContent = currentInitials();
    }
  }
  function currentInitials() {
    const nm = ($("inputName") && $("inputName").value) || (currentUser && currentUser.displayName) || "";
    return nm.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  }

  function applyPhoto(file) {
    if (!file || !file.type.startsWith("image/")) return;
    if (file.size > 5 * 1024 * 1024) {
      showValidation(["Photo must be under 5 MB."]);
      return;
    }
    formState.photoFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      photoPreview.src = e.target.result;
      photoFileName.textContent = file.name;
      photoPathDisplay.textContent = "📂 Path will be generated using your first name";
      dropIdle.classList.add("hidden");
      dropPreview.classList.remove("hidden");
      setEditAvatarImage(e.target.result);
    };
    reader.readAsDataURL(file);
  }
  function removePhoto() {
    formState.photoFile = null;
    formState.photoPath = "";
    photoInput.value = "";
    photoPreview.src = "";
    photoPathDisplay.textContent = "Generated path will appear here after upload";
    dropIdle.classList.remove("hidden");
    dropPreview.classList.add("hidden");
    setEditAvatarImage("");
  }

  /* — Cover photo (edit-page header banner) — */
  function setEditCoverImage(src) {
    if (!editCover) return;
    if (src) {
      editCover.style.backgroundImage = `url("${src}")`;
      editCover.classList.add("has-cover");
    } else {
      editCover.style.backgroundImage = "";
      editCover.classList.remove("has-cover");
    }
  }
  function applyCover(file) {
    if (!file || !file.type.startsWith("image/")) return;
    if (file.size > 5 * 1024 * 1024) {
      showValidation(["Cover photo must be under 5 MB."]);
      return;
    }
    formState.coverFile = file;
    const reader = new FileReader();
    reader.onload = (e) => setEditCoverImage(e.target.result);
    reader.readAsDataURL(file);
  }

  dropZone.addEventListener("click", () => photoInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") photoInput.click();
  });
  photoInput.addEventListener("change", () => {
    if (photoInput.files.length) applyPhoto(photoInput.files[0]);
  });
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer.files[0]) applyPhoto(e.dataTransfer.files[0]);
  });
  btnRemovePhoto.addEventListener("click", (e) => {
    e.stopPropagation();
    removePhoto();
  });

  // Profile-style header: clicking the avatar uploads a photo, clicking the
  // cover uploads a cover banner. Both feed the existing upload pipeline.
  if (editAvatar) editAvatar.addEventListener("click", () => photoInput.click());
  if (editCover) editCover.addEventListener("click", () => coverInput && coverInput.click());
  if (coverInput) coverInput.addEventListener("change", () => {
    if (coverInput.files.length) applyCover(coverInput.files[0]);
  });
  // Keep avatar initials current as the name is typed (before a photo is set).
  if ($("inputName")) $("inputName").addEventListener("input", () => {
    if (editAvatar && !editAvatar.classList.contains("has-photo")) setEditAvatarImage("");
  });

  // Expose so hydrateProfileForm() (outside this closure) can paint the header
  // for the existing profile when the edit form opens.
  window._setEditHeader = (photoUrl, coverUrl) => {
    setEditAvatarImage(photoUrl || "");
    setEditCoverImage(coverUrl || "");
  };
  window._resetEditHeader = () => { setEditAvatarImage(""); setEditCoverImage(""); };

  /* — Track multi-select (dropdown + chips + custom tracks) — */
  // Built-in tracks always offered. Custom tracks discovered from existing
  // students get merged in (collectKnownTracks) so a track someone added via
  // "Other" becomes selectable for everyone else.
  // Professional, canonical SW/HW tracks (match the names used by the Firebase
  // cleanup so the dropdown, the data, and the filter all agree). Custom tracks
  // a user adds via "Other" get merged in by collectKnownTracks() afterwards.
  const BUILTIN_TRACKS = [
    "Embedded Systems", "Embedded Linux", "Digital IC Design", "ASIC Verification",
    "AI", "Machine Learning", "Data Science",
    "Backend Development", "Frontend Development", "Full Stack Development",
    "Mobile Development", "DevOps", "Cloud Computing",
    "Cyber Security", "Network Security", "Network Engineering",
    "Software Testing", "QA", "UI/UX", "Game Development",
    "Robotics", "IoT", "Automotive",
  ];
  const selectedTracks = new Set();
  const trackSelectBtn = $("trackSelectBtn");
  const trackMenu = $("trackMenu");
  const trackOtherAdd = $("trackOtherAdd");

  function getSelectedTracks() {
    return Array.from(selectedTracks);
  }

  // Merge built-ins with any tracks already used by live students on the site.
  function collectKnownTracks() {
    const set = new Set(BUILTIN_TRACKS);
    if (Array.isArray(window.STUDENTS)) {
      window.STUDENTS.forEach((s) => {
        (s.tracks || []).forEach((x) => { if (x) set.add(x); });
      });
    }
    // Always include whatever's currently selected (e.g. a just-added custom one).
    selectedTracks.forEach((x) => set.add(x));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function renderTrackMenu() {
    if (!trackMenu) return;
    const otherRow = trackMenu.querySelector(".track-menu-other");
    // Clear existing option rows (keep the "other" input row).
    trackMenu.querySelectorAll(".track-option").forEach((el) => el.remove());
    const frag = document.createDocumentFragment();
    collectKnownTracks().forEach((t) => {
      const row = document.createElement("label");
      row.className = "track-option";
      const checked = selectedTracks.has(t) ? "checked" : "";
      row.innerHTML = `<input type="checkbox" value="${t.replace(/"/g, "&quot;")}" ${checked}> <span>${t}</span>`;
      row.querySelector("input").addEventListener("change", (e) => {
        if (e.target.checked) selectedTracks.add(t); else selectedTracks.delete(t);
        renderTrackChips();
        updateTrackBtnLabel();
      });
      frag.appendChild(row);
    });
    trackMenu.insertBefore(frag, otherRow);
  }

  function updateTrackBtnLabel() {
    if (!trackSelectBtn) return;
    const ph = trackSelectBtn.querySelector(".track-select-placeholder");
    if (!ph) return;
    const n = selectedTracks.size;
    ph.textContent = n === 0 ? "Select your track(s)…" : `${n} track${n > 1 ? "s" : ""} selected`;
    ph.classList.toggle("has-value", n > 0);
  }

  function renderTrackChips() {
    if (!trackChips) return;
    trackChips.innerHTML = "";
    getSelectedTracks().forEach((t) => {
      const c = document.createElement("span");
      c.className = "chip chip-removable";
      c.innerHTML = `<span>${t}</span><button type="button" class="chip-x" aria-label="Remove ${t}">✕</button>`;
      c.querySelector(".chip-x").addEventListener("click", () => {
        selectedTracks.delete(t);
        renderTrackChips();
        renderTrackMenu();
        updateTrackBtnLabel();
      });
      trackChips.appendChild(c);
    });
  }

  // Dropdown open/close
  if (trackSelectBtn && trackMenu) {
    trackSelectBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAllPopups(trackMenu); // close the skills menu / account dropdown first
      const open = trackMenu.classList.toggle("open");
      trackSelectBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) renderTrackMenu();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#trackSelect")) {
        trackMenu.classList.remove("open");
        trackSelectBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Add a custom track from the "Other" input.
  function addCustomTrack() {
    const val = (inputTrackOther.value || "").trim();
    if (!val) return;
    val.split(",").map((s) => s.trim()).filter(Boolean).forEach((t) => selectedTracks.add(t));
    inputTrackOther.value = "";
    renderTrackMenu();
    renderTrackChips();
    updateTrackBtnLabel();
  }
  if (trackOtherAdd) trackOtherAdd.addEventListener("click", addCustomTrack);
  if (inputTrackOther) {
    inputTrackOther.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); addCustomTrack(); }
    });
  }

  // Expose so hydrateProfileForm()/prefillTracks() (outside this closure) can
  // set the selection programmatically when editing an existing profile.
  window._setSelectedTracks = (tracks) => {
    selectedTracks.clear();
    (Array.isArray(tracks) ? tracks : [tracks]).forEach((t) => { if (t) selectedTracks.add(t); });
    renderTrackMenu();
    renderTrackChips();
    updateTrackBtnLabel();
  };
  window._renderTrackChips = renderTrackChips;

  /* — Skills multi-select (grouped by category, searchable, custom add) — */
  const selectedSkills = new Set();
  const customSkills = new Set();   // session-added customs to keep them listed
  const skillSelectBtn = $("skillSelectBtn");
  const skillMenu = $("skillMenu");
  const skillSearch = $("skillSearch");
  const skillChips = $("skillChips");
  const inputSkillOther = $("inputSkillOther");
  const skillOtherAdd = $("skillOtherAdd");

  function getSelectedSkills() { return Array.from(selectedSkills); }

  // Merge built-in categories with any custom skills seen on the site + session.
  function skillCategories() {
    const cats = {};
    Object.entries(SKILL_CATEGORIES).forEach(([k, v]) => { cats[k] = [...v]; });
    const extras = new Set(customSkills);
    if (Array.isArray(window.STUDENTS)) {
      window.STUDENTS.forEach((s) => (s.skills || []).forEach((x) => { if (x) extras.add(x); }));
    }
    selectedSkills.forEach((x) => extras.add(x));
    // Anything not already in a built-in category goes under "Other".
    const builtins = new Set(Object.values(SKILL_CATEGORIES).flat().map((x) => x.toLowerCase()));
    const otherList = [...extras].filter((x) => !builtins.has(x.toLowerCase()));
    if (otherList.length) cats["Other"] = otherList.sort((a, b) => a.localeCompare(b));
    return cats;
  }

  function renderSkillMenu(filter = "") {
    if (!skillMenu) return;
    const search = skillMenu.querySelector(".track-menu-search");
    const otherRow = skillMenu.querySelector(".track-menu-other");
    skillMenu.querySelectorAll(".track-group").forEach((el) => el.remove());
    const q = filter.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    Object.entries(skillCategories()).forEach(([cat, list]) => {
      const matches = list.filter((s) => !q || s.toLowerCase().includes(q));
      if (!matches.length) return;
      const group = document.createElement("div");
      group.className = "track-group";
      group.innerHTML = `<div class="track-group-title">${cat}</div>`;
      matches.forEach((s) => {
        const row = document.createElement("label");
        row.className = "track-option";
        row.innerHTML = `<input type="checkbox" value="${s.replace(/"/g, "&quot;")}" ${selectedSkills.has(s) ? "checked" : ""}> <span>${s}</span>`;
        row.querySelector("input").addEventListener("change", (e) => {
          if (e.target.checked) selectedSkills.add(s); else selectedSkills.delete(s);
          renderSkillChips(); updateSkillBtnLabel();
        });
        group.appendChild(row);
      });
      frag.appendChild(group);
    });
    // Insert groups between the search row and the "other" row.
    skillMenu.insertBefore(frag, otherRow);
    if (search && !skillMenu.contains(search)) skillMenu.insertBefore(search, skillMenu.firstChild);
  }

  function updateSkillBtnLabel() {
    if (!skillSelectBtn) return;
    const ph = skillSelectBtn.querySelector(".track-select-placeholder");
    if (!ph) return;
    const n = selectedSkills.size;
    ph.textContent = n === 0 ? "Add your skills…" : `${n} skill${n > 1 ? "s" : ""} selected`;
    ph.classList.toggle("has-value", n > 0);
  }

  function renderSkillChips() {
    if (!skillChips) return;
    skillChips.innerHTML = "";
    getSelectedSkills().forEach((s) => {
      const c = document.createElement("span");
      c.className = "chip chip-removable chip-skill";
      c.innerHTML = `<span>${s}</span><button type="button" class="chip-x" aria-label="Remove ${s}">✕</button>`;
      c.querySelector(".chip-x").addEventListener("click", () => {
        selectedSkills.delete(s); renderSkillChips(); renderSkillMenu(skillSearch ? skillSearch.value : ""); updateSkillBtnLabel();
      });
      skillChips.appendChild(c);
    });
  }

  if (skillSelectBtn && skillMenu) {
    skillSelectBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAllPopups(skillMenu); // close the tracks menu / account dropdown first
      const open = skillMenu.classList.toggle("open");
      skillSelectBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { renderSkillMenu(); if (skillSearch) { skillSearch.value = ""; skillSearch.focus(); } }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#skillSelect")) {
        skillMenu.classList.remove("open");
        skillSelectBtn.setAttribute("aria-expanded", "false");
      }
    });
  }
  if (skillSearch) skillSearch.addEventListener("input", () => renderSkillMenu(skillSearch.value));

  function addCustomSkill() {
    const val = (inputSkillOther.value || "").trim();
    if (!val) return;
    val.split(",").map((s) => s.trim()).filter(Boolean).forEach((s) => { customSkills.add(s); selectedSkills.add(s); });
    inputSkillOther.value = "";
    renderSkillMenu(); renderSkillChips(); updateSkillBtnLabel();
  }
  if (skillOtherAdd) skillOtherAdd.addEventListener("click", addCustomSkill);
  if (inputSkillOther) inputSkillOther.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addCustomSkill(); }
  });

  window._getSelectedSkills = getSelectedSkills;
  window._setSelectedSkills = (skills) => {
    selectedSkills.clear();
    (Array.isArray(skills) ? skills : [skills]).forEach((s) => { if (s) selectedSkills.add(s); });
    renderSkillChips(); updateSkillBtnLabel();
  };

  /* — Validation — */
  function isValidUrl(str) {
    if (!str) return true;
    try {
      const u = new URL(str.startsWith("http") ? str : `https://${str}`);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }
  function validate() {
    const errors = [];
    const inputName = $("inputName");
    const inputGender = $("inputGender");
    const inputIcon = $("inputIcon");
    const req = (el, msg) => {
      if (!el.value.trim()) {
        errors.push(msg);
        el.classList.add("invalid");
      } else el.classList.remove("invalid");
    };

    if (formState.submissionType === "student") {
      req(inputName, "Full Name is required.");
      req(inputGender, "Please select a gender.");
      if (!readSelectWithOther("inputUniversity")) errors.push("Please choose your University.");
      if (!readSelectWithOther("inputFaculty")) errors.push("Please choose your Faculty.");
      if (!readSelectWithOther("inputDepartment")) errors.push("Please choose your Department.");
      if (getSelectedTracks().length === 0) errors.push("At least one Track is required.");
      const sYear = readSelectWithOther("inputClassYear");
      if (!sYear) errors.push("Class Year is required.");
      else if (!isValidClassYear(sYear)) errors.push("Class Year must be exactly 4 digits (e.g. 2026).");
      [
        { el: $("inputLinkedin"), l: "LinkedIn" },
        { el: $("inputGithub"), l: "GitHub" },
        { el: $("inputFacebook"), l: "Facebook" },
      ].forEach(({ el, l }) => {
        if (el.value.trim() && !isValidUrl(el.value.trim())) {
          errors.push(`${l} URL doesn't look valid.`);
          el.classList.add("invalid");
        } else el.classList.remove("invalid");
      });
    } else {
      req($("inputProjectName"), "Project Name is required.");
      if (!inputCategory.value) {
        errors.push("Please select a Project Category.");
        inputCategory.classList.add("invalid");
      } else {
        inputCategory.classList.remove("invalid");
        if (inputCategory.value === "other") req(inputCategoryOther, "Please specify the custom category.");
      }
      req(inputIcon, "Project Icon is required.");
      if (!readSelectWithOther("pjUniversity")) errors.push("Please choose the University.");
      if (!readSelectWithOther("pjFaculty")) errors.push("Please choose the Faculty.");
      if (!readSelectWithOther("pjDepartment")) errors.push("Please choose the Department.");
      const pYear = readSelectWithOther("pjClassYear");
      if (!pYear) errors.push("Class Year is required.");
      else if (!isValidClassYear(pYear)) errors.push("Class Year must be exactly 4 digits (e.g. 2026).");
      let hasLeader = false;
      let emptyName = false;
      const rows = teamMembersList.querySelectorAll(".team-member-row");
      rows.forEach((row) => {
        const input = row.querySelector(".member-name");
        const radio = row.querySelector('input[type="radio"]');
        if (!input.value.trim()) {
          input.classList.add("invalid");
          emptyName = true;
        } else input.classList.remove("invalid");
        if (radio.checked) hasLeader = true;
      });
      if (emptyName) errors.push("All team member names must be filled.");
      if (!hasLeader) errors.push("Please select exactly one Team Leader.");
      if (rows.length === 0) errors.push("Please add at least one team member.");
    }
    return errors;
  }
  function showValidation(errors) {
    if (!errors.length) {
      validationErrors.classList.add("hidden");
      return;
    }
    validationErrors.innerHTML = `<ul>${errors.map((e) => `<li>${e}</li>`).join("")}</ul>`;
    validationErrors.classList.remove("hidden");
  }

  /* — Progress helpers — */
  const setProgress = (pct) => (progressBar.style.width = `${Math.min(pct, 100)}%`);
  function markStep(stepEl, statusEl, ok) {
    stepEl.classList.add(ok ? "step-done" : "step-error");
    statusEl.textContent = ok ? "✓" : "✕";
  }

  /* — Upload photo to R2 via serverless — */
  async function uploadPhoto(file, filename) {
    setProgress(20);
    const fileBase64 = await fileToBase64(file);
    setProgress(35);
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ fileBase64, filename, mimeType: file.type || "image/webp" }),
    });
    let json;
    try {
      json = await res.json();
    } catch {
      throw new Error(`Upload server error (${res.status}). Check R2 env vars on Vercel.`);
    }
    if (!res.ok || !json.success) throw new Error(json?.error || `Upload error ${res.status}`);
    setProgress(65);
    return json;
  }

  /* — Write the submission to /pending — */
  async function submitToPending(data) {
    if (!currentUser) throw new Error("You must sign in first.");
    const entry = {
      type: data.type,
      status: "pending",
      submittedByUid: currentUser.uid,
      submittedByEmail: currentUser.email || "",
      submittedByName: currentUser.displayName || "",
      createdAt: Date.now(),
      payload: data,
    };
    const pendingRef = push(ref(db, "pending"));
    await set(pendingRef, entry);
    notifyAdmin({ type: "submission", name: currentUser.displayName || "", kind: `${data.type} submission` });
  }

  /* — Shape the form data into a /profiles/{uid} object — */
  function buildProfileObject(data) {
    return {
      uid: currentUser.uid,
      email: currentUser.email || "",
      name: data.name,
      gender: data.gender,
      photo: data.photo || "",
      cover: data.cover || "",
      tracks: data.tracks || [],
      skills: data.skills || [],
      color: data.color || formState.selectedColor,
      university: data.university,
      faculty: data.faculty,
      department: data.department,
      classYear: data.classYear,
      social: {
        linkedin: data.linkedin || "",
        github: data.github || "",
        whatsapp: data.whatsapp || "",
        facebook: data.facebook || "",
      },
    };
  }

  /*
   * Save the student's profile to /profiles/{uid}.
   *  • New profile (or still pending) → status "pending" + a /pending entry
   *    so the admin can approve it the first time.
   *  • Already-approved profile (status "live") → write straight to /profiles
   *    (and let the merge in fetchFirebaseData surface it). No re-approval.
   * Returns true if the save is live, false if it went to the approval queue.
   */
  async function saveStudentProfile(data) {
    if (!currentUser) throw new Error("You must sign in first.");

    // Admin adding OR editing someone else directly → write a live /students
    // record (no profile, no approval). For an edit we target their existing key
    // (data.editKey) so we update in place. If they've already linked a profile
    // (ownerUid), mirror the change to /profiles/{ownerUid} too so it stays live.
    if ((adminAddMode || adminEditTarget) && isAdmin) {
      const rec = buildLiveRecord({ ...data, type: "student" });
      // Admin-ADD keys fall back to the sanitized name; two students may share
      // one, so never overwrite an existing card — suffix like projects do.
      // (Edits target data.editKey and must keep writing in place.)
      if (adminAddMode && !adminEditTarget) {
        const clash = await get(ref(db, `students/${rec.key}`));
        if (clash.exists()) rec.key = `${rec.key}_${Date.now().toString(36)}`;
      }
      await set(ref(db, `${rec.node}/${rec.key}`), rec.payload);
      if (adminEditTarget && adminEditTarget.ownerUid) {
        try {
          await set(ref(db, `profiles/${adminEditTarget.ownerUid}`), {
            ...buildProfileObject({ ...data }),
            uid: adminEditTarget.ownerUid,
            email: data.email || adminEditTarget.email || "",
            status: "live",
            updatedAt: Date.now(),
          });
        } catch (e) { console.warn("Mirror to profile failed:", e.message); }
      }
      return true;
    }

    const uid = currentUser.uid;
    const wasLive = myProfile && myProfile.status === "live";
    const base = buildProfileObject(data);
    const now = Date.now();

    if (wasLive) {
      await set(ref(db, `profiles/${uid}`), {
        ...base,
        status: "live",
        createdAt: myProfile.createdAt || now,
        updatedAt: now,
      });
      return true;
    }

    // New or pending: queue it for approval in /pending ONLY.
    //
    // SECURITY: /profiles is public-readable (so logged-out visitors can see the
    // yearbook), so we must NOT write an un-approved profile there — that would
    // expose pending users publicly. The full payload lives in /pending (which
    // is readable only by the admin and the submitter), and the profile is
    // written to /profiles only once the admin approves it (flipping to "live").
    await set(ref(db, `pending/profile_${uid}`), {
      type: "student",
      status: "pending",
      submittedByUid: uid,
      submittedByEmail: currentUser.email || "",
      submittedByName: currentUser.displayName || "",
      createdAt: (myProfile && myProfile.createdAt) || now,
      updatedAt: now,
      payload: { ...data, ownerUid: uid },
    });
    // Keep an in-memory copy so the form/profile reflects the pending submission
    // immediately, even though nothing public was written.
    myProfile = { ...base, status: "pending", uid, createdAt: (myProfile && myProfile.createdAt) || now, updatedAt: now };
    // Tell the admin a new profile is waiting (best-effort email).
    notifyAdmin({ type: "submission", name: data.name, kind: "student profile" });
    return false;
  }

  // Expose for hydrateProfileForm() (defined outside this closure).
  window._buildProfileObject = buildProfileObject;

  // Inline profile editor (script.js renders the editable profile page and calls
  // this to persist). `fields` carries the edited values; we canonicalise +
  // validate them, build a student-shaped record, and reuse saveStudentProfile so
  // the security model (pending → /pending, live → /profiles) is identical to the
  // form path. Returns { ok, live, error }.
  window.saveProfileInline = async function (fields) {
    if (!currentUser) return { ok: false, error: "Please sign in first." };
    const f = fields || {};
    const year = cleanText(f.classYear);
    if (!cleanText(f.name)) return { ok: false, error: "Full name is required." };
    if (!f.university) return { ok: false, error: "University is required." };
    if (!f.faculty) return { ok: false, error: "Faculty is required." };
    if (!f.department) return { ok: false, error: "Department is required." };
    if (!isValidClassYear(year)) return { ok: false, error: "Class Year must be exactly 4 digits." };
    if (!(Array.isArray(f.tracks) && f.tracks.length)) return { ok: false, error: "At least one track is required." };

    // Admin add/edit routes through the same editor: the record being written
    // is the TARGET student's (adminEditTarget or a brand-new card), never the
    // admin's own profile, and the email comes from the editor's Gmail field.
    const adminManaged = isAdmin && (adminAddMode || adminEditTarget);
    const base = adminManaged ? (adminEditTarget || {}) : (myProfile || {});
    const data = {
      type: "student",
      name: cleanText(f.name),
      email: adminManaged
        ? cleanText(f.email != null ? f.email : (base.email || ""))
        : (base.email || currentUser.email || ""),
      gender: f.gender || base.gender || "",
      // Keep existing photo/cover unless the inline editor provided new paths.
      photo: f.photo != null ? f.photo : (base.photo || ""),
      cover: f.cover != null ? f.cover : (base.cover || ""),
      color: base.color || "",
      tracks: canonTracks(f.tracks),
      skills: Array.isArray(f.skills) ? f.skills : (base.skills || []),
      university: canonValue(f.university, knownValues(UNIVERSITIES, "university")),
      faculty: canonValue(f.faculty, knownValues(FACULTIES, "faculty")),
      department: canonValue(f.department, knownValues(DEPARTMENTS, "department")),
      classYear: year,
      linkedin: (f.social && f.social.linkedin) || "",
      github: (f.social && f.social.github) || "",
      whatsapp: (f.social && f.social.whatsapp) || "",
      facebook: (f.social && f.social.facebook) || "",
    };
    // Admin edit must target the student's existing card (write in place) and
    // keep their account link intact.
    if (adminManaged && adminEditTarget) {
      data.editKey = adminEditTarget._key || sanitizeKey(adminEditTarget.name);
      data.ownerUid = adminEditTarget.ownerUid || "";
    }
    try {
      const live = await saveStudentProfile(data);
      if (adminManaged) {
        // Done with the target — release the flags so the admin's next save
        // (their own profile) can't land on this record.
        adminAddMode = false;
        adminEditTarget = null;
      } else {
        // Refresh the in-memory profile + the public site so the page
        // re-renders with the saved values immediately.
        myProfile = { ...(myProfile || {}), ...buildProfileObject(data), status: live ? "live" : "pending" };
      }
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
      return { ok: true, live, profile: adminManaged ? null : myProfile };
    } catch (err) {
      return { ok: false, error: err.message || "Save failed." };
    }
  };

  /* — Main submit handler — */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (formState.isUploading) return;
    if (!currentUser) {
      showValidation(["Please sign in with Google first."]);
      return;
    }

    const errors = validate();
    showValidation(errors);
    if (errors.length) {
      validationErrors.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    // Collect data
    let data;
    if (formState.submissionType === "student") {
      const inputName = $("inputName");
      // The "existing" record to fall back to for photo/cover: the admin's edit
      // target when editing someone else, otherwise the signed-in user's profile.
      const existing = adminEditTarget || myProfile;
      // Keep the existing photo if the user didn't pick a new one (edit mode).
      // New uploads get a timestamped key (same scheme as profileImagePath):
      // a bare first name meant two students called "Ahmed" overwrote each
      // other's photo, and replacing your own photo fought the CDN cache.
      const stamp = Date.now().toString(36);
      if (formState.photoFile) {
        const firstName = inputName.value.trim().split(/\s+/)[0];
        formState.photoPath = sanitiseFileName(`${firstName}-${stamp}.webp`);
        formState._replacedPhoto = (existing && existing.photo && !String(existing.photo).startsWith("http")) ? existing.photo : "";
      } else if (existing && existing.photo) {
        formState.photoPath = existing.photo;
      }
      // Cover photo: new upload → fresh path; otherwise keep whatever we had.
      if (formState.coverFile) {
        const firstName = inputName.value.trim().split(/\s+/)[0];
        formState.coverPath = sanitiseFileName(`${firstName}-${stamp}-cover.webp`);
        formState._replacedCover = (existing && existing.cover && !String(existing.cover).startsWith("http")) ? existing.cover : "";
      } else if (existing && existing.cover) {
        formState.coverPath = formState.coverPath || existing.cover;
      }
      data = {
        type: "student",
        name: cleanText(inputName.value),
        email: ($("inputEmail") && (adminAddMode || adminEditTarget)) ? $("inputEmail").value.trim() : (existing && existing.email) || "",
        gender: $("inputGender").value,
        photo: formState.photoPath,
        cover: formState.coverPath || "",
        // Canonicalise tracks against the known pool so case/space variants merge.
        tracks: canonTracks(getSelectedTracks()),
        skills: getSelectedSkills(),
        color: formState.selectedColor,
        university: canonValue(readSelectWithOther("inputUniversity"), knownValues(UNIVERSITIES, "university")),
        faculty: canonValue(readSelectWithOther("inputFaculty"), knownValues(FACULTIES, "faculty")),
        department: canonValue(readSelectWithOther("inputDepartment"), knownValues(DEPARTMENTS, "department")),
        classYear: cleanText(readSelectWithOther("inputClassYear")),
        linkedin: $("inputLinkedin").value.trim(),
        github: $("inputGithub").value.trim(),
        whatsapp: $("inputWhatsapp").value.trim(),
        facebook: $("inputFacebook").value.trim(),
      };
      // Admin editing someone else's record: target their existing key + keep
      // their ownerUid so the sign-in link survives.
      if (adminEditTarget) {
        data.editKey = adminEditTarget._key || sanitizeKey(adminEditTarget.name);
        data.ownerUid = adminEditTarget.ownerUid || "";
      }
    } else {
      const team = [];
      teamMembersList.querySelectorAll(".team-member-row").forEach((row) => {
        team.push({
          name: row.querySelector(".member-name").value.trim(),
          leader: row.querySelector('input[type="radio"]').checked,
        });
      });
      const finalCategory =
        inputCategory.value === "other" ? inputCategoryOther.value.trim() : inputCategory.value;
      data = {
        type: "project",
        name: cleanText($("inputProjectName").value),
        category: cleanText(finalCategory),
        icon: $("inputIcon").value.trim(),
        team,
        university: canonValue(readSelectWithOther("pjUniversity"), knownValues(UNIVERSITIES, "university")),
        faculty: canonValue(readSelectWithOther("pjFaculty"), knownValues(FACULTIES, "faculty")),
        department: canonValue(readSelectWithOther("pjDepartment"), knownValues(DEPARTMENTS, "department")),
        classYear: cleanText(readSelectWithOther("pjClassYear")),
      };
    }

    // Start
    firebaseSuccess.classList.add("hidden");
    formState.isUploading = true;
    btnGenerate.disabled = true;
    uploadProgress.classList.remove("hidden");
    setProgress(5);
    ["step-photo", "step-code"].forEach((id) => {
      const el = $(id);
      if (el) el.classList.remove("step-done", "step-error");
    });
    stepPhotoStatus.textContent = "";
    stepCodeStatus.textContent = "";

    const stepPhotoEl = $("step-photo");
    if (formState.submissionType === "student") {
      if (stepPhotoEl) stepPhotoEl.style.display = "flex";
    } else if (stepPhotoEl) {
      stepPhotoEl.style.display = "none";
    }
    btnGenerate.querySelector(".btn-label").textContent = "⏳ Working…";

    try {
      // A — Upload image(s) (students only): profile photo + optional cover.
      if (formState.submissionType === "student" && formState.photoFile) {
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Compressing…";
        const compressed = await compressImage(formState.photoFile);
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Uploading…";
        await uploadPhoto(compressed, formState.photoPath);
      }
      if (formState.submissionType === "student" && formState.coverFile) {
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Uploading cover…";
        // Covers are wide banners — keep more width than the square avatar.
        const compressedCover = await compressImage(formState.coverFile, 1600, 0.82);
        await uploadPhoto(compressedCover, formState.coverPath);
      }
      markStep($("step-photo"), stepPhotoStatus, true);

      // B — Save. Students = profile (create→pending / edit→live-direct);
      //         Projects = pending queue (admin approves).
      btnGenerate.querySelector(".btn-label").textContent = "⏳ Saving…";
      let savedLive = false;
      if (data.type === "student") {
        savedLive = await saveStudentProfile(data);
      } else {
        await submitToPending(data);
      }
      markStep($("step-code"), stepCodeStatus, true);
      setProgress(100);

      // The save persisted the NEW image keys, so the replaced objects are now
      // orphans — clean them out of the bucket (best-effort, never blocks).
      if (formState._replacedPhoto && formState._replacedPhoto !== formState.photoPath) {
        deleteProfileImage(formState._replacedPhoto);
      }
      if (formState._replacedCover && formState._replacedCover !== formState.coverPath) {
        deleteProfileImage(formState._replacedCover);
      }
      formState._replacedPhoto = "";
      formState._replacedCover = "";

      // Success copy depends on whether it went live or to the queue.
      const fsTitle = firebaseSuccess.querySelector(".fs-title");
      if (fsTitle) {
        fsTitle.textContent = (adminAddMode && !adminEditTarget)
          ? "Student added — now live on the site."
          : adminEditTarget
            ? "Saved — this student's profile is updated and live."
            : savedLive
              ? "Saved! Your changes are now live on the site."
              : "Submitted! It will appear once an admin approves it.";
      }
      firebaseSuccess.classList.remove("hidden");

      if (adminEditTarget) {
        // Admin finished editing someone else: refresh the live site and go to
        // the yearbook so the change is visible. Reset admin-edit state.
        adminEditTarget = null;
        editMode = false;
        form.reset();
        removePhoto();
        renderTrackChips();
        if (typeof window._setSelectedTracks === "function") window._setSelectedTracks([]);
        if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
        if (typeof window.switchMode === "function") window.switchMode("yearbook");
      } else if (adminAddMode) {
        // Admin added someone else: clear the form for the next add.
        form.reset();
        removePhoto();
        renderTrackChips();
        if (typeof window._setSelectedTracks === "function") window._setSelectedTracks([]);
        if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
      } else if (data.type === "project") {
        // Projects: clear the form for another submission.
        form.reset();
        removePhoto();
        renderTrackChips();
        if ($("inputName") && currentUser) $("inputName").value = currentUser.displayName || "";
      } else {
        // Students: profile saved. Step ONE entry back through the browser
        // history (edit → profile → … → the section you started on) so the Back
        // chain stays symmetric — exactly like pressing the browser Back button.
        // The popstate handler reopens whatever was underneath (the profile view),
        // so the user sees their saved changes without us force-jumping anywhere.
        myProfile = { ...(myProfile || {}), ...buildProfileObject(data), status: savedLive ? "live" : "pending" };
        editMode = false;
        // Cover is now persisted on the profile — clear the pending upload so a
        // later edit doesn't needlessly re-upload it.
        formState.coverFile = null;
        hydrateProfileForm();
        // Refresh the live site so an edit shows immediately.
        if (savedLive && typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
        // Return to the previous step (the profile view) via history, not a jump.
        if (window.history.length > 1) history.back();
        else if (typeof window.switchMode === "function") window.switchMode("yearbook");
      }
      setTimeout(() => uploadProgress.classList.add("hidden"), 1600);
    } catch (err) {
      console.error("Submit error:", err);
      showValidation([`❌ Save failed: ${err.message}`]);
      validationErrors.scrollIntoView({ behavior: "smooth", block: "center" });
      markStep($("step-photo"), stepPhotoStatus, false);
    } finally {
      formState.isUploading = false;
      btnGenerate.disabled = false;
    }
  });

  // Live cleanup of invalid styling
  ["inputName", "inputLinkedin", "inputGithub", "inputWhatsapp", "inputFacebook"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("input", () => el.classList.remove("invalid"));
  });

  // Populate the institution selects up-front so they're ready before sign-in.
  populateInstitutionSelects(null);
  renderTrackMenu();
}

/* — Image compression (Canvas → WebP) — */
async function compressImage(file, maxWidth = 800, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error("Canvas is empty"));
            const name = file.name.replace(/\.[^/.]+$/, ".webp");
            resolve(new File([blob], name, { type: "image/webp", lastModified: Date.now() }));
          },
          "image/webp",
          quality,
        );
      };
      img.onerror = reject;
    };
    reader.onerror = reject;
  });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/*
 * Shared image helpers for the inline profile editor (script.js). Compress +
 * upload a picked file to R2 under a deterministic path, or delete an old object.
 * Exposed on window so the SPA editor can reuse the exact same pipeline as the
 * legacy form (one place for compression sizes + the /api/upload contract).
 */
async function uploadProfileImage(file, filename, { cover = false } = {}) {
  const compressed = cover
    ? await compressImage(file, 1600, 0.82)   // wide banner
    : await compressImage(file, 800, 0.8);    // square-ish avatar
  const fileBase64 = await fileToBase64(compressed);
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: await apiAuthHeaders(),
    body: JSON.stringify({ fileBase64, filename, mimeType: compressed.type || "image/webp" }),
  });
  let json; try { json = await res.json(); } catch { throw new Error(`Upload server error (${res.status}).`); }
  if (!res.ok || !json.success) throw new Error(json?.error || `Upload error ${res.status}`);
  return filename;
}
window.uploadProfileImage = uploadProfileImage;

async function deleteProfileImage(path) {
  // Only delete bucket-relative keys we own; never touch external (http) URLs.
  const key = String(path || "").trim();
  if (!key || /^https?:\/\//i.test(key)) return false;
  try {
    const res = await fetch("/api/upload", {
      method: "DELETE",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ filename: key }),
    });
    return res.ok;
  } catch { return false; }
}
window.deleteProfileImage = deleteProfileImage;

// Build a deterministic R2 key for a user's avatar/cover from their name, so a
// replacement overwrites predictably and we know the old key to delete.
window.profileImagePath = function (name, { cover = false } = {}) {
  const first = String(name || "user").trim().split(/\s+/)[0] || "user";
  const stamp = Date.now().toString(36); // bust CDN cache + avoid collisions
  return sanitiseFileName(`${first}-${stamp}${cover ? "-cover" : ""}.webp`);
};

/* ════════════════════════════════════════════
   § 4 — ADMIN APPROVALS
════════════════════════════════════════════ */
/**
 * Build the live record (key + node + payload) from a submission's data.
 * `submittedByUid` (project submissions only) is kept as an editor of the
 * published project, so the person who submitted it can still edit it after
 * approval even if their name doesn't resolve to a yearbook card yet.
 */
function buildLiveRecord(data, submittedByUid) {
  if (data.type === "student") {
    // Key by ownerUid (or the submitter's uid) when available so two students
    // with the same name never collide; the sanitized-name key is only for
    // admin-added records with no account attached.
    return {
      node: "students",
      key: data.editKey || data.ownerUid || submittedByUid || sanitizeKey(data.name),
      payload: {
        name: data.name,
        email: data.email || "",
        photo: data.photo || "",
        cover: data.cover || "",
        // Canonical field is `tracks` (array) after the schema normalization.
        tracks: data.tracks || [],
        skills: data.skills || [],
        color: data.color,
        gender: data.gender,
        university: data.university || "",
        faculty: data.faculty || "",
        department: data.department || "",
        classYear: data.classYear || "",
        // Stamp the account link on the card so the merge pairs card↔profile
        // by uid — the merge never matches by name (names aren't unique).
        ownerUid: data.ownerUid || submittedByUid || "",
        social: {
          linkedin: data.linkedin || "",
          github: data.github || "",
          whatsapp: data.whatsapp || "",
          facebook: data.facebook || "",
        },
      },
    };
  }
  const catKey = sanitizeKey(data.category);
  const teamArr = Array.isArray(data.team) ? [...data.team] : [];
  const leaderEntry = teamArr.find((m) => m.leader);
  const leaderKey = leaderEntry ? sanitizeKey(leaderEntry.name) : "Unknown";
  teamArr.sort((a, b) => {
    if (a.leader && !b.leader) return -1;
    if (!a.leader && b.leader) return 1;
    return a.name.localeCompare(b.name);
  });
  const teamObj = {};
  teamArr.forEach((m, i) => {
    const prefix = m.leader ? "0000" : String(i).padStart(4, "0");
    teamObj[`${prefix}_${sanitizeKey(m.name)}`] = { name: m.name, leader: m.leader || false };
  });
  return {
    node: "projects",
    // Key by the project's own name; only a nameless project (older submissions,
    // or a name we can't turn into a key — e.g. Arabic-only) falls back to the
    // "Category_Leader" placeholder.
    key: projectKeyFromName(data.name) || `${catKey}_${leaderKey}`,
    payload: {
      name: data.name || "",
      category: data.category,
      icon: data.icon,
      team: teamObj,
      memberUids: buildMemberUids(teamArr, submittedByUid),
      university: data.university || "",
      faculty: data.faculty || "",
      department: data.department || "",
      classYear: data.classYear || "",
    },
  };
}

// Books and proposals waiting on the admin. Read straight from /projects rather
// than from window.GRADUATION_PROJECTS: that cache is hydrated for the public
// grid and can be minutes old, and this is the one screen where acting on a
// stale status means publishing something twice or approving a rejected file.
async function loadDocQueue() {
  if (!isAdmin || !window.Thesis) return;
  const host = $("thesisQueue");
  if (!host) return;
  try {
    const snap = await get(ref(db, "projects"));
    const raw = snap.val() || {};
    const projects = Object.keys(raw)
      .map((k) => (raw[k] ? { ...raw[k], _key: k } : null))
      .filter(Boolean);
    window.Thesis.renderAdminQueue(host, projects, () => {
      // Publishing moves the record on; re-read so the card reflects the new
      // state, and refresh the public data so the grid picks the DOI up too.
      loadDocQueue();
      window.fetchFirebaseData?.();
    });
  } catch (err) {
    console.error("Load document queue failed:", err);
  }
}

async function loadPending() {
  if (!isAdmin) return;
  loadDocQueue();
  const list = $("pendingList");
  const empty = $("pendingEmpty");
  if (!list) return;
  list.innerHTML = '<p class="pending-loading">Loading…</p>';
  try {
    const snap = await get(ref(db, "pending"));
    pendingCache = snap.val() || {};
    renderPending();
  } catch (err) {
    console.error("Load pending failed:", err);
    list.innerHTML = `<p class="pending-loading">Failed to load: ${err.message}</p>`;
    if (empty) empty.style.display = "none";
  }
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]),
  );
}

function renderPending() {
  const list = $("pendingList");
  const empty = $("pendingEmpty");
  const count = $("pendingCount");
  if (!list) return;

  const ids = Object.keys(pendingCache);
  if (count) count.textContent = String(ids.length);

  // Mirror the count on the account-menu badge (only meaningful for the admin).
  const menuBadge = $("menuPendingCount");
  if (menuBadge) {
    menuBadge.textContent = String(ids.length);
    menuBadge.style.display = ids.length > 0 ? "" : "none";
  }

  if (ids.length === 0) {
    list.innerHTML = "";
    if (empty) empty.style.display = "block";
    return;
  }
  if (empty) empty.style.display = "none";

  // Newest first
  ids.sort((a, b) => (pendingCache[b]?.createdAt || 0) - (pendingCache[a]?.createdAt || 0));

  list.innerHTML = ids
    .map((id) => {
      const e = pendingCache[id];
      const d = e.payload || {};
      const submitter = `${esc(e.submittedByName || "—")} <span class="pc-email">${esc(e.submittedByEmail || "")}</span>`;
      let body = "";
      if (d.type === "student") {
        const photo = d.photo ? `${R2_BASE}/${esc(d.photo)}` : "";
        const trackList = d.tracks || d.track || [];
        const tracks = trackList.map((t) => `<span class="chip">${esc(t)}</span>`).join("");
        const socials = ["linkedin", "github", "whatsapp", "facebook"]
          .filter((k) => d[k])
          .map((k) => `<a href="${esc(d[k])}" target="_blank" rel="noopener">${k}</a>`)
          .join(" · ");
        // Validation hints surfaced inline so the admin sees problems before
        // approving (mirrors the rules enforced in approve()).
        const issues = pendingMetaIssues(d);
        const issuesHtml = issues.length
          ? `<div class="pc-issues">⚠ ${issues.map(esc).join(" · ")}</div>` : "";
        // Yearbook-card preview — uses the SAME public card classes so the admin
        // sees exactly how the card will look once live.
        const ini = (d.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
        const avatar = photo
          ? `<div class="student-photo-wrap"><img class="student-photo" src="${photo}" alt="" onerror="this.style.display='none'"></div>`
          : `<div class="student-photo-wrap"><div class="student-avatar" style="background:${esc(d.color || "var(--gradient-2)")}">${esc(ini)}</div></div>`;
        const previewTracks = trackList.map((t) => `<span class="student-track">${esc(t)}</span>`).join("");
        const cardPreview = `
          <div class="pc-preview">
            <div class="pc-preview-label">Yearbook card preview</div>
            <div class="student-card pc-card-sample">
              ${avatar}
              <p class="student-name">${esc(d.name || "")}</p>
              <p class="student-uni">${esc(d.university || "Al-Azhar University")}</p>
              ${previewTracks ? `<div class="student-track-container">${previewTracks}</div>` : ""}
            </div>
          </div>`;
        body = `
          <div class="pc-student">
            ${photo ? `<img class="pc-photo" src="${photo}" alt="" onerror="this.style.display='none'">` : ""}
            <div class="pc-fields">
              <div class="pc-name">${esc(d.name)}</div>
              <div class="pc-meta">${esc([d.gender, d.university, d.faculty, deptName(d.department), d.classYear ? "Class of " + d.classYear : ""].filter(Boolean).join(" · "))}</div>
              <div class="chip-container">${tracks}</div>
              ${socials ? `<div class="pc-socials">${socials}</div>` : ""}
              ${issuesHtml}
            </div>
          </div>
          ${cardPreview}`;
      } else {
        const team = (Array.isArray(d.team) ? d.team : [])
          .map((m) => `<span class="chip${m.leader ? " is-leader" : ""}">${m.leader ? "★ " : ""}${esc(m.name)}</span>`)
          .join("");
        body = `
          <div class="pc-project">
            <div class="pc-name">${esc(d.icon || "")} ${esc(d.name || d.category)}</div>
            <div class="pc-meta">${esc(d.category)}${d.name ? ` · /project/${projectKeyFromName(d.name)}` : ""}</div>
            <div class="chip-container">${team}</div>
          </div>`;
      }
      return `
        <div class="pending-card" data-id="${id}">
          <div class="pc-head">
            <span class="pc-type pc-type-${d.type}">${d.type === "student" ? "👤 Student" : "🚀 Project"}</span>
            <span class="pc-by">by ${submitter}</span>
          </div>
          ${body}
          <div class="pc-actions">
            ${d.type === "student" ? `<button class="pc-btn pc-view" data-act="view" data-id="${id}">👁 View full profile</button>` : ""}
            <button class="pc-btn pc-approve" data-act="approve" data-id="${id}">✓ Approve</button>
            <button class="pc-btn pc-reject" data-act="reject" data-id="${id}">✕ Reject</button>
          </div>
        </div>`;
    })
    .join("");

  list.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      if (btn.dataset.act === "approve") approve(id, btn);
      else if (btn.dataset.act === "view") viewPendingProfile(id);
      else reject(id, btn);
    });
  });
}

// Metadata problems that should block (or at least warn before) approval. Mirrors
// the registration validation so the admin never publishes malformed records.
function pendingMetaIssues(d) {
  const out = [];
  if (!d || d.type !== "student") return out;
  if (!d.university) out.push("No university");
  if (!d.faculty) out.push("No faculty");
  if (!d.department) out.push("No department");
  if (!((d.tracks || d.track || []).length)) out.push("No track");
  if (!d.classYear) out.push("No class year");
  else if (!/^\d{4}$/.test(String(d.classYear).trim())) out.push("Class year not 4 digits");
  return out;
}

// Open the pending applicant's FULL profile (read-only overlay) so the admin can
// inspect every public field before approving — without writing anything live.
function viewPendingProfile(id) {
  const entry = pendingCache[id];
  if (!entry || !entry.payload || entry.payload.type !== "student") return;
  const d = entry.payload;
  const tracks = d.tracks || [];
  const student = {
    name: d.name || "",
    gender: d.gender || "",
    photo: d.photo || "",
    cover: d.cover || "",
    color: d.color || "",
    tracks,
    skills: d.skills || [],
    university: d.university || "",
    faculty: d.faculty || "",
    department: d.department || "",
    classYear: d.classYear || "",
    email: d.email || "",
    social: {
      linkedin: d.linkedin || "", github: d.github || "",
      whatsapp: d.whatsapp || "", facebook: d.facebook || "",
    },
    _preview: true,
  };
  if (typeof window.openFullProfile === "function") {
    window.openFullProfile(student, { returnMode: "admin" });
  }
}

async function approve(id, btn) {
  const entry = pendingCache[id];
  if (!entry || !entry.payload) return;
  // Block approval of malformed student metadata (empty hierarchy / bad year).
  const issues = pendingMetaIssues(entry.payload);
  if (issues.length) {
    const ok = confirm(
      `This submission has problems:\n\n• ${issues.join("\n• ")}\n\n` +
      `Approving will publish it as-is. Approve anyway?`
    );
    if (!ok) return;
  }
  btn.disabled = true;
  btn.textContent = "…";
  try {
    const data = { ...entry.payload };
    // Student submissions: link the submitter's account to an existing
    // UNCLAIMED yearbook card once, at approval time — by assigned email
    // first, then by exact name. This is the only place a name match is
    // allowed: the admin is looking at the submission and can reject a
    // same-name impostor. The render-time merge deliberately never matches
    // by name, so an unlinked old card would otherwise show up as a
    // duplicate next to the freshly approved live profile.
    if (data.type === "student") {
      if (!data.email && entry.submittedByEmail) data.email = entry.submittedByEmail;
      if (!data.ownerUid && entry.submittedByUid) data.ownerUid = entry.submittedByUid;
      if (!data.editKey) {
        try {
          const snap = await get(ref(db, "students"));
          const all = (snap.exists() && snap.val()) || {};
          const nrm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
          const unclaimed = Object.entries(all).filter(([, s]) => s && !s.ownerUid);
          const byEmail = unclaimed.find(([, s]) => data.email && s.email && nrm(s.email) === nrm(data.email));
          const byName = unclaimed.filter(([, s]) => nrm(s.name) === nrm(data.name));
          if (byEmail) {
            data.editKey = byEmail[0];
          } else if (byName.length === 1) {
            // A name-only link needs the admin's explicit OK: names aren't
            // unique, and a wrong link hands this account someone else's card.
            const [key, card] = byName[0];
            const ok = confirm(
              `An existing card matches this name:\n\n` +
              `  students/${key} — "${card.name}"\n\n` +
              `Link this submission to that card? (Cancel keeps them separate.)`
            );
            if (ok) data.editKey = key;
          } else if (byName.length > 1) {
            notify(`⚠ ${byName.length} cards share the name "${data.name}" — not auto-linking; fix manually if needed.`);
          }
        } catch (e) { console.warn("Card link lookup failed:", e.message); }
      }
    }
    const rec = buildLiveRecord(data, entry.submittedByUid);
    // A project key is the project's name — readable, but two teams could pick
    // the same name (and nameless projects still key on category+leader, where
    // two teams could share both). A new approval never replaces an existing
    // project; suffix instead.
    if (rec.node === "projects") rec.key = await uniqueProjectKey(rec.key);
    await set(ref(db, `${rec.node}/${rec.key}`), rec.payload);
    // Open the audit trail with a "created" entry attributed to the SUBMITTER,
    // not the admin who approved — otherwise every project reads as admin-made.
    // The admin is the one authenticated here, which the rules allow (they let
    // the admin attribute an entry to another uid); a member could never.
    if (rec.node === "projects") {
      try {
        await push(ref(db, `projectAudit/${rec.key}`), {
          at: Date.now(),
          action: "created",
          uid: entry.submittedByUid || "",
          email: entry.submittedByEmail || "",
          name: entry.submittedByName || entry.submittedByEmail || "",
          role: "member",
          via: "submission approved by admin",
        });
      } catch (auditErr) { console.warn("Audit seed failed:", auditErr.message); }
    }
    // A Google-linked student profile (ownerUid set) becomes a LIVE /profiles
    // record now. Pending profiles are no longer pre-written to /profiles (they'd
    // be public), so approval is what publishes them — as "live" — and future
    // self-edits then write straight through without re-approval.
    const ownerUid = data.ownerUid || entry.submittedByUid;
    if (data.type === "student" && ownerUid) {
      const now = Date.now();
      const d = data;
      await set(ref(db, `profiles/${ownerUid}`), {
        uid: ownerUid,
        email: d.email || entry.submittedByEmail || "",
        name: d.name || "",
        gender: d.gender || "",
        photo: d.photo || "",
        cover: d.cover || "",
        tracks: d.tracks || d.track || [],
        skills: d.skills || [],
        color: d.color || "",
        university: d.university || "",
        faculty: d.faculty || "",
        department: d.department || "",
        classYear: d.classYear || "",
        social: {
          linkedin: d.linkedin || "", github: d.github || "",
          whatsapp: d.whatsapp || "", facebook: d.facebook || "",
        },
        status: "live",
        createdAt: entry.createdAt || now,
        updatedAt: now,
      });
    }
    await remove(ref(db, `pending/${id}`));
    delete pendingCache[id];
    renderPending();
    // Refresh the live site data so the new record shows immediately.
    if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
  } catch (err) {
    console.error("Approve failed:", err);
    notify("Approve failed: " + err.message);
    btn.disabled = false;
    btn.textContent = "✓ Approve";
  }
}

async function reject(id, btn) {
  if (!confirm("Reject and permanently delete this submission?")) return;
  btn.disabled = true;
  try {
    await remove(ref(db, `pending/${id}`));
    delete pendingCache[id];
    renderPending();
  } catch (err) {
    console.error("Reject failed:", err);
    notify("Reject failed: " + err.message);
    btn.disabled = false;
  }
}

/*
 * Admin-only: permanently remove a student from the yearbook.
 * Deletes both the live /profiles/{uid} (if any) and the /students/{key}
 * mirror, then refreshes the site. Exposed on window for script.js cards.
 */
async function adminDeleteStudent(student) {
  if (!isAdmin) return;
  if (!confirm(`Permanently delete "${student.name}" from the yearbook?`)) return;
  try {
    const ops = [];
    // The live /profiles record (if this person signed in) is keyed by ownerUid.
    if (student.ownerUid) {
      ops.push(remove(ref(db, `profiles/${student.ownerUid}`)));
      // A pending submission, if any, is keyed profile_<uid> under /pending.
      ops.push(remove(ref(db, `pending/profile_${student.ownerUid}`)));
    }
    // The /students record is keyed by its REAL Firebase key (e.g. 0001_Name),
    // captured as `_key` during the merge — NOT the name or the uid. Using the
    // real key is what actually removes the record (the old name/uid keys never
    // matched, so deletes silently no-op'd and the student came back on refresh).
    const realKey = student._key || sanitizeKey(student.name);
    ops.push(remove(ref(db, `students/${realKey}`)));
    await Promise.all(ops);
    if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
  } catch (err) {
    console.error("Delete failed:", err);
    notify("Delete failed: " + err.message);
  }
}
window.adminDeleteStudent = adminDeleteStudent;

/**
 * Admin-only: a searchable picker (photo + name + department) to choose which
 * student's profile to edit. Built on the fly so it needs no extra HTML.
 */
function openAdminEditPicker() {
  if (!isAdmin) return;
  const students = Array.isArray(window.STUDENTS) ? [...window.STUDENTS] : [];
  students.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  let overlay = document.getElementById("adminEditPicker");
  if (overlay) overlay.remove();
  overlay = document.createElement("div");
  overlay.id = "adminEditPicker";
  overlay.className = "admin-picker-overlay";
  overlay.innerHTML = `
    <div class="admin-picker glass-panel" role="dialog" aria-modal="true" aria-label="Pick a student to edit">
      <div class="admin-picker-head">
        <h3>Edit a profile</h3>
        <button type="button" class="admin-picker-close" aria-label="Close">&times;</button>
      </div>
      <input type="search" class="field-input admin-picker-search" placeholder="Search by name…" autocomplete="off" />
      <div class="admin-picker-list"></div>
    </div>`;
  document.body.appendChild(overlay);

  const listEl = overlay.querySelector(".admin-picker-list");
  const searchEl = overlay.querySelector(".admin-picker-search");
  const close = () => overlay.remove();

  const render = (q = "") => {
    const nq = q.trim().toLowerCase();
    const rows = students.filter((s) => !nq || String(s.name).toLowerCase().includes(nq));
    listEl.innerHTML = rows.map((s, i) => {
      const ini = (s.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
      const avatar = s.photo
        ? `<span class="admin-picker-av" style='background:center/cover no-repeat url("${(String(s.photo).startsWith("http") ? s.photo : `${R2_BASE}/${s.photo}`)}")'></span>`
        : `<span class="admin-picker-av" style="background:${s.color || "var(--gradient-2)"}">${ini}</span>`;
      return `<button type="button" class="admin-picker-row" data-idx="${i}">
        ${avatar}
        <span class="admin-picker-meta">
          <span class="admin-picker-name">${esc(s.name || "")}</span>
          <span class="admin-picker-dept">${esc(s.department || "")}</span>
        </span>
      </button>`;
    }).join("") || `<p class="admin-picker-empty">No students match.</p>`;
    listEl.querySelectorAll(".admin-picker-row").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = rows[+btn.dataset.idx];
        close();
        if (typeof window.adminEditStudent === "function") window.adminEditStudent(s);
      });
    });
  };

  render();
  searchEl.addEventListener("input", () => render(searchEl.value));
  overlay.querySelector(".admin-picker-close").addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
  setTimeout(() => searchEl.focus(), 50);
}

/**
 * Admin-only: searchable picker over every graduation project → opens the
 * shared project editor. The exact "Edit a profile" flow, for projects.
 */
function openAdminProjectPicker() {
  if (!isAdmin) return;
  const projects = Array.isArray(window.GRADUATION_PROJECTS) ? [...window.GRADUATION_PROJECTS] : [];
  const label = (p) => p.name || p.category || p._key || "Untitled project";
  projects.sort((a, b) => String(label(a)).localeCompare(String(label(b))));

  let overlay = document.getElementById("adminProjPicker");
  if (overlay) overlay.remove();
  overlay = document.createElement("div");
  overlay.id = "adminProjPicker";
  overlay.className = "admin-picker-overlay";
  overlay.innerHTML = `
    <div class="admin-picker glass-panel" role="dialog" aria-modal="true" aria-label="Pick a project to edit">
      <div class="admin-picker-head">
        <h3>Edit a GP project</h3>
        <button type="button" class="admin-picker-close" aria-label="Close">&times;</button>
      </div>
      <input type="search" class="field-input admin-picker-search" placeholder="Search by project name…" autocomplete="off" />
      <div class="admin-picker-list"></div>
    </div>`;
  document.body.appendChild(overlay);

  const listEl = overlay.querySelector(".admin-picker-list");
  const searchEl = overlay.querySelector(".admin-picker-search");
  const close = () => overlay.remove();

  const render = (q = "") => {
    const nq = q.trim().toLowerCase();
    const rows = projects.filter((p) => !nq || String(label(p)).toLowerCase().includes(nq));
    listEl.innerHTML = rows.map((p, i) => {
      const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
      const leader = team.find((m) => m.leader) || team[0] || {};
      return `<button type="button" class="admin-picker-row" data-idx="${i}">
        <span class="admin-picker-av" style="background:var(--gradient-2)">${esc(p.icon || "🎓")}</span>
        <span class="admin-picker-meta">
          <span class="admin-picker-name">${esc(label(p))}</span>
          <span class="admin-picker-dept">${esc([p.category, leader.name].filter(Boolean).join(" · "))}</span>
        </span>
      </button>`;
    }).join("") || `<p class="admin-picker-empty">No projects match.</p>`;
    listEl.querySelectorAll(".admin-picker-row").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = rows[+btn.dataset.idx];
        close();
        openProjectEditor(p);
      });
    });
  };

  render();
  searchEl.addEventListener("input", () => render(searchEl.value));
  overlay.querySelector(".admin-picker-close").addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
  setTimeout(() => searchEl.focus(), 50);
}

/**
 * Resolve a project's team (array of {name}) to the set of Firebase account uids
 * allowed to edit it: { <uid>: true }. This is what the /projects security rules
 * check — without it a team member's save is rejected as PERMISSION_DENIED.
 *
 * A name maps to a uid only once that person has claimed their yearbook card or
 * created a profile (both stamp `ownerUid`). Unclaimed members simply contribute
 * no uid; they gain edit access automatically once they sign in and a teammate
 * (or admin) re-saves the project.
 */
function buildMemberUids(team, extraUid) {
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const pool = window.STUDENTS || [];
  const uids = {};
  (team || []).forEach((m) => {
    // Resolve via the explicit links first: the member's stored uid, then the
    // account that owns their stored card key. The name lookup only remains
    // for legacy team entries saved before links existed (backfilled once by
    // scripts/backfill-team-links.js).
    let uid = m.uid || "";
    if (!uid && m.key) {
      const rec = pool.find((s) => s._key === m.key);
      uid = (rec && (rec.ownerUid || rec.uid)) || "";
    }
    if (!uid && !m.key) {
      const rec = pool.find((s) => norm(s.name) === norm(m.name));
      uid = (rec && (rec.ownerUid || rec.uid)) || "";
    }
    if (uid) uids[uid] = true;
  });
  if (extraUid) uids[extraUid] = true;
  return uids;
}

/**
 * Collaborative graduation-project editor. Opened from the profile's project
 * tab by any team member (shared ownership). Lets them edit the category,
 * description and repo, and manage the team via a yearbook search that shows
 * each candidate's photo + name + department (LinkedIn-style). Writes back to
 * /projects/{key} so the change is live for everyone on the team.
 */
function openProjectEditor(project, opts = {}) {
  if (!currentUser) return;
  const isNew = !!opts.isNew || !project || !project._key;
  // Creating a project is admin-only (the rules enforce it too); members may
  // only edit projects they're already on.
  if (isNew && !isAdmin) return;
  project = project || {};
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  // Working copy of the team. Each member carries the explicit yearbook links
  // captured when they were picked — `key` (the /students card key) and `uid`
  // (their account) — so membership never falls back to a name match.
  let team = (Array.isArray(project.team) ? project.team : Object.values(project.team || {}))
    .map((m) => ({ name: m.name, leader: !!m.leader, key: m.key || "", uid: m.uid || "" }));

  // Defaults for the hierarchy fields (everyone here is Al-Azhar ECE 2026).
  const dUni = project.university || "Al-Azhar University";
  const dFac = project.faculty || "Faculty of Engineering";
  const dDep = project.department || "Electronics and Communication Engineering";
  const dYear = project.classYear || "2026";
  // The project's own tracks (primary first), NOT the union of members' tracks.
  // Prefer the explicit field; fall back to the legacy category→tracks mapping so
  // editing an old record pre-fills sensibly. A project may have several tracks:
  // the first is the primary (the track the project mainly belongs to).
  const CAT_TO_TRACKS = {
    Digital: ["Digital IC Design", "ASIC Verification"],
    Embedded: ["Embedded Systems", "Embedded Linux", "IoT", "AI"],
    Network: ["Network"],
  };
  const _trackArr = (v) =>
    typeof v === "string" ? (v.trim() ? [v.trim()] : [])
    : Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  let projTracks = _trackArr(project.tracks);
  if (!projTracks.length && project.category) {
    projTracks = CAT_TO_TRACKS[project.category] ? [...CAT_TO_TRACKS[project.category]] : [project.category];
  }
  // De-dup while preserving order (primary stays first).
  projTracks = (() => { const s = new Set(); return projTracks.filter((t) => (s.has(t) ? false : (s.add(t), true))); })();

  // Available tracks for the picker, gathered DYNAMICALLY from the same pool the
  // students use (every track on any student/profile) plus any track already on a
  // project — so the project picker offers exactly the student tracks, and new
  // tracks anyone introduces show up automatically. Users can also type a brand
  // new one.
  const trackUniverse = (() => {
    const set = new Set();
    const addAll = (v) => _trackArr(v).forEach((t) => set.add(t));
    (Array.isArray(window.STUDENTS) ? window.STUDENTS : []).forEach((s) => addAll(s.track || s.tracks));
    (Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : []).forEach((p) => {
      addAll(p.track !== undefined ? p.track : p.tracks);
    });
    Object.values(CAT_TO_TRACKS).forEach((arr) => arr.forEach((t) => set.add(t)));
    projTracks.forEach((t) => set.add(t));
    return [...set].sort((a, b) => a.localeCompare(b));
  })();

  let overlay = document.getElementById("projectEditor");
  if (overlay) overlay.remove();
  overlay = document.createElement("div");
  overlay.id = "projectEditor";
  overlay.className = "admin-picker-overlay";
  overlay.innerHTML = `
    <div class="admin-picker glass-panel proj-editor" role="dialog" aria-modal="true" aria-label="${isNew ? "Add" : "Edit"} graduation project">
      <div class="admin-picker-head">
        <h3>${isNew ? "Add GP Project" : "Edit GP Project"}</h3>
        <button type="button" class="admin-picker-close" aria-label="Close">&times;</button>
      </div>
      <div class="proj-editor-body">
        <label class="field-label">Project name</label>
        <input type="text" class="field-input pe-name" value="${esc(project.name || project.title || "")}" placeholder="e.g. Autonomous Delivery Robot" />

        <label class="field-label">Category</label>
        <select id="peCategorySel" class="field-input pe-category" data-other="peCategoryOther"></select>
        <input type="text" id="peCategoryOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="Type the category" />

        <label class="field-label">Tracks <span class="required" aria-hidden="true">*</span></label>
        <!-- Same dropdown multi-select as Create Profile: a button opens a menu of
             checkable tracks (the project's existing tracks pre-checked), plus a
             custom-add row. Chosen tracks render below as chips where the first is
             the primary (★) and the others can be promoted (⤴) or removed (✕). -->
        <div class="track-select pe-track-select">
          <button type="button" class="track-select-btn pe-track-btn" aria-haspopup="true" aria-expanded="false">
            <span class="track-select-placeholder">Select the project's track(s)…</span>
            <svg class="track-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="track-menu pe-track-menu" role="listbox" aria-multiselectable="true">
            <div class="track-menu-other">
              <input type="text" class="track-other-input pe-track-other" placeholder="Add another track…" />
              <button type="button" class="track-other-add pe-track-other-add">Add</button>
            </div>
          </div>
        </div>
        <div class="pe-tracks-selected"></div>
        <p class="field-hint">The track(s) this graduation project belongs to (not the members' tracks). The first one is the primary track.</p>

        <label class="field-label">Description <span class="field-hint" style="display:inline; margin-left:5px;">(Markdown supported)</span></label>
        <textarea class="field-input pe-desc" rows="6" placeholder="What does the project do?&#10;&#10;Supports **bold**, *italic*, # headings, - lists, \`code\`, and [links](url)">${esc(project.description || "")}</textarea>
        <p class="field-hint">✎ You can use Markdown: <code>**bold**</code>, <code>*italic*</code>, <code># heading</code>, <code>- list</code>, <code>\`code\`</code>, <code>[text](url)</code></p>

        <div class="pe-grid">
          <div>
            <label class="field-label">University</label>
            <select id="peUniversitySel" class="field-input pe-university" data-other="peUniversityOther"></select>
            <input type="text" id="peUniversityOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="Type the university" />
          </div>
          <div>
            <label class="field-label">Faculty</label>
            <select id="peFacultySel" class="field-input pe-faculty" data-other="peFacultyOther"></select>
            <input type="text" id="peFacultyOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="Type the faculty" />
          </div>
          <div>
            <label class="field-label">Department</label>
            <select id="peDepartmentSel" class="field-input pe-department" data-other="peDepartmentOther"></select>
            <input type="text" id="peDepartmentOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="Type the department" />
          </div>
          <div>
            <label class="field-label">Class year</label>
            <select id="peClassYearSel" class="field-input pe-classyear" data-other="peClassYearOther"></select>
            <input type="text" id="peClassYearOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="4-digit year" inputmode="numeric" maxlength="4" />
          </div>
        </div>

        <label class="field-label">Supervisor</label>
        <input type="text" class="field-input pe-supervisor" value="${esc(project.supervisor || "")}" placeholder="e.g. Dr. Ahmed Mohamed" />

        <label class="field-label">GitHub repo</label>
        <input type="url" class="field-input pe-repo" value="${esc(project.repo || "")}" placeholder="https://github.com/…" />

        ${window.Thesis ? window.Thesis.nudgeHtml(project) : ""}
        ${window.Thesis ? window.Thesis.renderSection(project, { isAdmin }) : ""}

        <label class="field-label" style="margin-top:0.6rem;">Team</label>
        <div class="pe-team"></div>

        <label class="field-label" style="margin-top:0.6rem;">Add a member (from the yearbook)</label>
        <input type="search" class="field-input pe-search" placeholder="Search students by name…" autocomplete="off" />
        <div class="pe-results admin-picker-list"></div>
      </div>
      <div class="proj-editor-actions">
        <button type="button" class="btn-secondary pe-cancel">Cancel</button>
        <button type="button" class="btn-primary pe-save">${isNew ? "➕ Create project" : "💾 Save project"}</button>
      </div>
      <div class="pe-status" style="display:none;"></div>
    </div>`;
  document.body.appendChild(overlay);

  // ── Book / proposal upload sections ───────────────────────────────────
  // `project` is the snapshot the editor opened with, which is what the
  // sections render from; after that they keep their own state, because a
  // refetch mid-edit would rebuild the form under whatever is half-typed in it.
  const thCtx = {
    projectKey: project._key,
    project,
    isAdmin,
    focus: opts.focusDoc || "",
    onSaved: () => window.fetchFirebaseData?.(),
  };
  window.Thesis?.bindSection(overlay, thCtx);
  window.Thesis?.bindNudge(overlay, project._key || "");

  const teamEl = overlay.querySelector(".pe-team");
  const searchEl = overlay.querySelector(".pe-search");
  const resultsEl = overlay.querySelector(".pe-results");
  const statusEl = overlay.querySelector(".pe-status");
  const trackSelEl = overlay.querySelector(".pe-tracks-selected");
  const trackBtnEl = overlay.querySelector(".pe-track-btn");
  const trackMenuEl = overlay.querySelector(".pe-track-menu");
  const trackOtherEl = overlay.querySelector(".pe-track-other");
  const trackOtherAddEl = overlay.querySelector(".pe-track-other-add");

  // ── Back-button support ──────────────────────────────────────────────
  // Push a history entry when the editor opens so the browser/phone Back
  // button (and the Backspace key) closes the editor instead of navigating
  // away from the page. close() tears down the overlay and, when the back
  // wasn't triggered by popstate itself, steps the pushed entry off the stack.
  let _closed = false;
  history.pushState({ projectEditor: true }, "", location.href);
  const onPop = () => { close(true); };
  window.addEventListener("popstate", onPop);
  const close = (fromPop = false) => {
    if (_closed) return;
    _closed = true;
    if (thCtx.abortAll) thCtx.abortAll(); // don't leave an XHR running into a dead UI
    window.removeEventListener("popstate", onPop);
    overlay.remove();
    // If we still own the pushed entry (button/ESC close, not a real back),
    // pop it so history stays clean.
    if (!fromPop && history.state && history.state.projectEditor) history.back();
  };

  // Read the yearbook live on every render: the Firebase fetch may still be in
  // flight when the editor opens, so snapshotting window.STUDENTS here would
  // freeze an empty list for the whole session — the search would then find
  // nobody until you closed and reopened the editor.
  const getStudents = () => (Array.isArray(window.STUDENTS) ? window.STUDENTS : []);
  const studentByName = () => new Map(getStudents().map((s) => [norm(s.name), s]));
  const avatarHtml = (rec, name) => {
    const ini = (name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
    if (rec && rec.photo) {
      const url = String(rec.photo).startsWith("http") ? rec.photo : `${R2_BASE}/${rec.photo}`;
      return `<span class="admin-picker-av" style='background:center/cover no-repeat url("${url}")'></span>`;
    }
    return `<span class="admin-picker-av" style="background:${(rec && rec.color) || "var(--gradient-2)"}">${ini}</span>`;
  };

  const renderTeam = () => {
    const byName = studentByName();
    teamEl.innerHTML = team.map((m, i) => {
      const rec = byName.get(norm(m.name));
      return `<div class="pe-member">
        ${avatarHtml(rec, m.name)}
        <span class="pe-member-name">${esc(m.name)}</span>
        <label class="pe-leader"><input type="radio" name="peLeader" ${m.leader ? "checked" : ""} data-i="${i}"> Leader</label>
        <button type="button" class="pe-remove" data-i="${i}" aria-label="Remove">✕</button>
      </div>`;
    }).join("") || `<p class="admin-picker-empty">No members yet.</p>`;
    teamEl.querySelectorAll(".pe-remove").forEach((b) => b.addEventListener("click", () => {
      team.splice(+b.dataset.i, 1); renderTeam();
    }));
    teamEl.querySelectorAll('input[name="peLeader"]').forEach((r) => r.addEventListener("change", () => {
      team = team.map((m, idx) => ({ ...m, leader: idx === +r.dataset.i }));
      renderTeam();
    }));
  };

  // Fold case + diacritics (Latin accents and Arabic tashkeel) so "abdallah"
  // still matches an accented or vowel-marked spelling — names are free text a
  // student typed, so we can't assume clean ASCII.
  const foldName = (s) => String(s || "").normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u0652]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

  const renderResults = (q = "") => {
    const nq = foldName(q);
    if (!nq) { resultsEl.innerHTML = ""; return; }
    const students = getStudents();
    const onTeam = new Set(team.map((m) => norm(m.name)));
    // Match on name first, THEN drop those already on this team. Keeping the two
    // steps apart lets the empty state say WHY nobody is listed: still loading,
    // everyone matched is already a member, or no profile matches at all. (There
    // is no one-project-per-student limit — a student can be on many projects.)
    const matches = students.filter((s) => s.name && foldName(s.name).includes(nq));
    const rows = matches.filter((s) => !onTeam.has(norm(s.name))).slice(0, 12);
    const allOnTeam = matches.length > 0 && rows.length === 0;
    resultsEl.innerHTML = rows.map((s, i) => `<button type="button" class="admin-picker-row" data-i="${i}">
      ${avatarHtml(s, s.name)}
      <span class="admin-picker-meta">
        <span class="admin-picker-name">${esc(s.name)}</span>
        <span class="admin-picker-dept">${esc(s.department || "")}</span>
      </span>
    </button>`).join("")
      || `<p class="admin-picker-empty">${
           !students.length ? "Loading the yearbook…"
           : allOnTeam ? "Already on the team."
           : "No student in the yearbook matches that name."
         }</p>`;
    resultsEl.querySelectorAll(".admin-picker-row").forEach((btn) => btn.addEventListener("click", () => {
      const s = rows[+btn.dataset.i];
      // Store the picked student's card key + account uid on the member: these
      // are what link the project to their profile (names are display-only).
      team.push({ name: s.name, leader: team.length === 0, key: s._key || "", uid: s.ownerUid || "" });
      searchEl.value = ""; renderResults(""); renderTeam();
    }));
  };

  // ── Track picker: dropdown multi-select (same UX as the Create Profile/Project
  // pickers) where the project's existing tracks come in pre-checked. The chosen
  // tracks render below as chips; the FIRST chip is the primary track (★) and the
  // rest can be promoted (⤴) or removed (✕), so the primary concept is preserved.
  const normT = (s) => String(s || "").trim().toLowerCase();
  const hasT = (t) => projTracks.some((x) => normT(x) === normT(t));

  const renderTracks = () => {
    trackSelEl.innerHTML = projTracks.length
      ? projTracks.map((t, i) =>
          `<span class="pe-track-chip${i === 0 ? " is-primary" : ""}">
            ${i === 0 ? '<span class="pe-track-star" title="Primary track">★</span>' : ""}
            <span class="pe-track-name">${esc(t)}</span>
            ${i !== 0 ? `<button type="button" class="pe-track-makeprimary" data-i="${i}" title="Make primary">⤴</button>` : ""}
            <button type="button" class="pe-track-remove" data-i="${i}" aria-label="Remove track">✕</button>
          </span>`
        ).join("")
      : `<span class="admin-picker-empty">No tracks yet — add at least one.</span>`;
    trackSelEl.querySelectorAll(".pe-track-remove").forEach((b) =>
      b.addEventListener("click", () => { projTracks.splice(+b.dataset.i, 1); renderTracks(); renderTrackMenu(); updateTrackBtn(); }));
    trackSelEl.querySelectorAll(".pe-track-makeprimary").forEach((b) =>
      b.addEventListener("click", () => {
        const i = +b.dataset.i; const [t] = projTracks.splice(i, 1); projTracks.unshift(t); renderTracks();
      }));
  };

  const updateTrackBtn = () => {
    const ph = trackBtnEl.querySelector(".track-select-placeholder");
    if (!ph) return;
    const n = projTracks.length;
    ph.textContent = n === 0 ? "Select the project's track(s)…" : `${n} track${n > 1 ? "s" : ""} selected`;
    ph.classList.toggle("has-value", n > 0);
  };

  // Pool = every known track + whatever's already on the project, deduped.
  const trackPool = () => {
    const byKey = new Map();
    const add = (v) => { const c = String(v || "").trim(); if (c && !byKey.has(normT(c))) byKey.set(normT(c), c); };
    trackUniverse.forEach(add);
    projTracks.forEach(add);
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  };

  const renderTrackMenu = () => {
    const otherRow = trackMenuEl.querySelector(".track-menu-other");
    trackMenuEl.querySelectorAll(".track-option").forEach((el) => el.remove());
    const frag = document.createDocumentFragment();
    trackPool().forEach((t) => {
      const row = document.createElement("label");
      row.className = "track-option";
      row.innerHTML = `<input type="checkbox" value="${esc(t)}" ${hasT(t) ? "checked" : ""}> <span>${esc(t)}</span>`;
      row.querySelector("input").addEventListener("change", (e) => {
        if (e.target.checked) { if (!hasT(t)) projTracks.push(t); }
        else { const i = projTracks.findIndex((x) => normT(x) === normT(t)); if (i >= 0) projTracks.splice(i, 1); }
        renderTracks(); updateTrackBtn();
      });
      frag.appendChild(row);
    });
    trackMenuEl.insertBefore(frag, otherRow);
  };

  const addCustomTrack = () => {
    const raw = String(trackOtherEl.value || "");
    raw.split(",").map((s) => s.trim()).filter(Boolean).forEach((t) => { if (!hasT(t)) projTracks.push(t); });
    trackOtherEl.value = "";
    renderTrackMenu(); renderTracks(); updateTrackBtn();
  };
  trackOtherAddEl.addEventListener("click", addCustomTrack);
  trackOtherEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustomTrack(); } });

  trackBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = trackMenuEl.classList.toggle("open");
    trackBtnEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) renderTrackMenu();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".pe-track-select")) { trackMenuEl.classList.remove("open"); trackBtnEl.setAttribute("aria-expanded", "false"); }
  });

  renderTracks();
  updateTrackBtn();

  // ── Fixed-choice dropdowns (no free typing → no near-duplicate values). Each
  // gathers its options from the known pool (constants + everything already in
  // the data, deduped case/space-insensitively) so prior "Other…" entries show
  // up for everyone next time. Category draws from the project-category list +
  // the track universe so any track can also be picked as a category.
  const catOptions = (() => {
    const byKey = new Map();
    const add = (v) => { const c = cleanText(v); if (c && !byKey.has(dedupeKey(c))) byKey.set(dedupeKey(c), c); };
    // The fixed category menu + any category already saved on a project (so prior
    // "Other…" entries persist). NOT the whole track universe — that bloated the
    // list with near-duplicate buckets (e.g. "Network" vs "Networking").
    PROJECT_CATEGORIES.forEach(add);
    (Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : [])
      .forEach((p) => { if (p && typeof p.category === "string") add(p.category); });
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  })();
  const yearOptions = (() => {
    const byKey = new Map();
    const add = (v) => { const c = cleanText(v); if (c && !byKey.has(dedupeKey(c))) byKey.set(dedupeKey(c), c); };
    const now = new Date().getFullYear();
    for (let y = now + 2; y >= now - 6; y--) add(String(y));
    (Array.isArray(window.STUDENTS) ? window.STUDENTS : []).forEach((s) => s && add(s.classYear));
    (Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : []).forEach((p) => p && add(p.classYear));
    return Array.from(byKey.values()).sort((a, b) => b.localeCompare(a));
  })();
  fillSelectWithOther("peCategorySel", catOptions, { selected: cleanText(project.category || "") });
  fillSelectWithOther("peUniversitySel", knownValues(UNIVERSITIES, "university"), { selected: cleanText(dUni) });
  fillSelectWithOther("peFacultySel", knownValues(FACULTIES, "faculty"), { selected: cleanText(dFac) });
  fillSelectWithOther("peDepartmentSel", knownValues(DEPARTMENTS, "department"), { selected: cleanText(dDep) });
  fillSelectWithOther("peClassYearSel", yearOptions, { selected: cleanText(dYear) });

  renderTeam();
  searchEl.addEventListener("input", () => renderResults(searchEl.value));
  // If the editor opened before the yearbook finished loading, refresh once the
  // data lands so the search results and member avatars fill in without a reopen.
  if (!getStudents().length) {
    const poll = setInterval(() => {
      if (_closed) { clearInterval(poll); return; }
      if (!getStudents().length) return;
      clearInterval(poll);
      renderTeam();
      if (searchEl.value.trim()) renderResults(searchEl.value);
    }, 400);
  }
  // Wrap close() in handlers so the event object isn't passed as `fromPop`.
  overlay.querySelector(".admin-picker-close").addEventListener("click", () => close());
  overlay.querySelector(".pe-cancel").addEventListener("click", () => close());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  // ESC closes too (same path as the Back button).
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  const _origRemove = overlay.remove.bind(overlay);
  overlay.remove = () => { document.removeEventListener("keydown", onKey); _origRemove(); };

  overlay.querySelector(".pe-save").addEventListener("click", async () => {
    const val = (sel) => { const el = overlay.querySelector(sel); return el ? el.value.trim() : ""; };
    const name = val(".pe-name");
    // Fixed-choice fields read through the select+Other helper, then canonicalise
    // against the known pool so case/whitespace variants collapse to one spelling.
    const category = canonValue(readSelectWithOther("peCategorySel"), catOptions);
    // Project tracks (primary first), canonicalised against the known pool so
    // case/whitespace variants collapse to one spelling.
    const tracks = canonTracks(projTracks);
    const description = val(".pe-desc");
    const repo = val(".pe-repo");
    const university = canonValue(readSelectWithOther("peUniversitySel"), knownValues(UNIVERSITIES, "university"));
    const faculty = canonValue(readSelectWithOther("peFacultySel"), knownValues(FACULTIES, "faculty"));
    const department = canonValue(readSelectWithOther("peDepartmentSel"), knownValues(DEPARTMENTS, "department"));
    const classYear = cleanText(readSelectWithOther("peClassYearSel"));
    const supervisor = val(".pe-supervisor");
    const fail = (msg) => { statusEl.style.display = ""; statusEl.textContent = msg; };
    if (!name) return fail("Project name is required."); // it titles the card and addresses the page
    if (!category) return fail("Category is required.");
    if (!tracks.length) return fail("Add at least one track.");
    if (!university) return fail("University is required.");
    if (!department) return fail("Department is required.");
    if (!classYear) return fail("Class year is required.");
    if (!/^\d{4}$/.test(classYear)) return fail("Class year must be exactly 4 digits.");
    if (!team.length) return fail("Add at least one team member.");
    if (!team.some((m) => m.leader)) team[0].leader = true; // ensure a leader

    // Sort leader-first and build the key-ordered team object Firebase expects.
    const sorted = [...team].sort((a, b) => (b.leader - a.leader) || a.name.localeCompare(b.name));
    const teamObj = {};
    sorted.forEach((m, i) => {
      const prefix = m.leader ? "0000" : String(i).padStart(4, "0");
      const entry = { name: m.name, leader: !!m.leader };
      // Persist the explicit yearbook links (see the working-copy comment).
      if (m.key) entry.key = m.key;
      if (m.uid) entry.uid = m.uid;
      teamObj[`${prefix}_${sanitizeKey(m.name)}`] = entry;
    });

    // Who may edit this project from now on. Rebuilt from the (possibly changed)
    // team so removing a member also revokes their write access. The current
    // non-admin editor is always kept — they're an authorised member by
    // definition (the rules just let them through), and dropping them here would
    // lock them out of their own project on the very next save.
    const memberUids = buildMemberUids(sorted);
    if (currentUser && !isAdmin) memberUids[currentUser.uid] = true;

    const payload = {
      ...project,
      name,
      category,
      tracks,
      description,
      university,
      faculty,
      department,
      classYear,
      supervisor,
      repo,
      icon: project.icon || "",
      team: teamObj,
      memberUids,
      updatedAt: Date.now(),
    };
    if (isNew) payload.createdAt = Date.now();
    delete payload._key; // never store the helper key inside the record
    // The book and the proposal belong to the server. They are written only by
    // the thesis endpoints through the Admin SDK, and the rules refuse a
    // client-authored copy — so never round-trip them through this form. The
    // record here can be minutes stale: echoing it back would quietly revert a
    // DOI an admin had just published. The save below is an update(), so
    // leaving them out preserves them instead of deleting them.
    delete payload.thesis;
    delete payload.proposal;

    // ── Edit trail ──────────────────────────────────────────────────────────
    // Every save appends one entry to a SEPARATE, append-only node —
    // projectAudit/$pid — NOT to the project record. That's deliberate: the
    // project node is rewritten wholesale on each save, so a log stored inside
    // it could be silently dropped or rewritten by whoever saves next. The
    // audit node is locked down by database.rules.json instead: any team member
    // may PUSH a new entry, but no one (member) can edit or delete an existing
    // one, its `uid` is forced to equal the writer's, and only the admin can
    // read it. So "who changed the last thing / who broke it" is tamper-evident,
    // not self-reported. (Publish the rules for this to bite — see the memory.)
    // Each change is {field, from, to} — the values, not just the field name, so
    // the admin sees WHAT was rewritten. Long text is clipped so entries stay
    // small.
    const VALUE_MAX = 180;
    const clip = (v) => {
      const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
      return s.length > VALUE_MAX ? s.slice(0, VALUE_MAX) + "…" : s;
    };
    const changedFields = () => {
      if (isNew) return [];
      const out = [];
      const diff = (label, before, after) => {
        if (String(before || "") === String(after || "")) return;
        out.push({ field: label, from: clip(before), to: clip(after) });
      };
      [
        ["name", "Name"], ["category", "Category"], ["description", "Description"],
        ["university", "University"], ["faculty", "Faculty"], ["department", "Department"],
        ["classYear", "Class year"], ["supervisor", "Supervisor"], ["repo", "Repo"],
      ].forEach(([field, label]) => diff(label, project[field], payload[field]));

      const oldTracks = (window.projectTracks ? window.projectTracks(project) : []);
      diff("Tracks", oldTracks.join(", "), tracks.join(", "));

      // Team is compared as a set of "Name (leader)" labels, so both a roster
      // change and a leader hand-over show up.
      const roster = (members) =>
        (members || []).map((m) => `${m.name}${m.leader ? " (leader)" : ""}`).sort();
      const oldTeam = Array.isArray(project.team) ? project.team : Object.values(project.team || {});
      const before = roster(oldTeam), after = roster(sorted);
      if (before.join("|") !== after.join("|")) {
        const added = after.filter((n) => !before.includes(n));
        const removed = before.filter((n) => !after.includes(n));
        out.push({
          field: "Team",
          from: clip(removed.length ? "removed: " + removed.join(", ") : ""),
          to: clip(added.length ? "added: " + added.join(", ") : ""),
        });
      }
      return out;
    };
    const changes = changedFields();
    // A save that changed nothing shouldn't pad the log with a no-op entry.
    const auditEntry = (isNew || changes.length) ? {
      at: Date.now(),
      action: isNew ? "created" : "updated",
      uid: currentUser ? currentUser.uid : "",
      email: currentUser ? currentUser.email || "" : "",
      name: currentUser ? currentUser.displayName || currentUser.email || "" : "",
      role: isAdmin ? "admin" : "member",
      ...(changes.length ? { changes } : {}),
    } : null;

    statusEl.style.display = ""; statusEl.textContent = "Saving…";
    try {
      let savedKey;
      if (isNew) {
        // A brand-new project is keyed by its own name (suffixed if that key is
        // taken). Only a name we can't turn into a key at all — Arabic-only, say
        // — falls back to a generated Firebase key.
        const base = projectKeyFromName(name);
        savedKey = base ? await uniqueProjectKey(base) : push(ref(db, "projects")).key;
        await set(ref(db, `projects/${savedKey}`), payload);
      } else {
        savedKey = project._key;
        // update(), not set(): every field the form owns is in the payload and
        // gets replaced wholesale, but the subtrees it doesn't own — thesis,
        // proposal — survive untouched. A set() here would delete them, since
        // set replaces the entire node with exactly what it is given.
        await update(ref(db, `projects/${project._key}`), payload);
      }
      // Append to the tamper-evident audit node. A failure here (e.g. rules not
      // yet published) must not fail the save itself — the edit is already
      // stored — so it only warns.
      if (auditEntry && savedKey) {
        try { await push(ref(db, `projectAudit/${savedKey}`), auditEntry); }
        catch (auditErr) { console.warn("Audit log write failed:", auditErr.message); }
      }
      statusEl.textContent = isNew ? "Created ✓" : "Saved ✓";
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
      setTimeout(close, 600);
    } catch (e) {
      statusEl.textContent = "Save failed: " + e.message;
    }
  });
}
window.openProjectEditor = openProjectEditor;
window.apiAuthHeaders = apiAuthHeaders;

// Admin-only reader for the tamper-evident audit trail. script.js (not a module,
// no Firebase handle) calls this when an admin opens a project's Edit history.
// Returns entries newest-first; resolves to [] for non-admins (the rules deny
// the read) or on any error, so the pane just shows "no history".
async function fetchProjectAudit(pid) {
  if (!pid || !isAdmin) return [];
  try {
    const snap = await get(ref(db, `projectAudit/${pid}`));
    const val = snap.val() || {};
    return Object.values(val)
      .filter((e) => e && typeof e === "object")
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  } catch (e) {
    console.warn("Audit read failed:", e.message);
    return null; // distinct from [] → the pane can flag a read error
  }
}
window.fetchProjectAudit = fetchProjectAudit;


/* ════════════════════════════════════════════
   § 5 — WIRE UP
════════════════════════════════════════════ */
function init() {
  // Sign-in buttons (header + both page gates)
  ["loginBtn", "gateLoginBtn", "adminGateLoginBtn"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("click", login);
  });
  const logoutBtn = $("logoutBtn");
  if (logoutBtn) logoutBtn.addEventListener("click", () => { closeUserMenu(); logout(); });

  // Account dropdown: chip toggles it; clicking outside / Esc closes it.
  const chip = $("userChip");
  if (chip) {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleUserMenu();
    });
  }
  document.addEventListener("click", (e) => {
    const menu = $("userMenu");
    if (menu && !menu.contains(e.target)) closeUserMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeUserMenu();
  });

  // Menu items navigate to the portal pages, then close the menu.
  // (switchMode lives in script.js and is global.) Approvals also pulls
  // the latest pending list. The inline onclick already calls switchMode;
  // here we just close the menu and refresh on open.
  // "My profile" / "Create profile" entry points (account menu + home CTA).
  // With an existing profile → open the Facebook-style full profile over the
  // current page. Without one → go to the submit page's create form.
  function openProfileEntry() {
    closeUserMenu();
    adminAddMode = false;
    editMode = false;
    if (myProfile) {
      openMyProfileView();
    } else if (currentUser && typeof window.openCreateProfileInline === "function") {
      // Unified design: create uses the SAME inline editor as edit (not the old form).
      window.openCreateProfileInline();
    } else {
      if (typeof window.switchMode === "function") window.switchMode("submit");
      hydrateProfileForm();
    }
  }
  // Expose the signed-in Google identity so the inline create-editor can prefill.
  window.__googleProfile = () => ({
    name: (currentUser && currentUser.displayName) || "",
    photo: (currentUser && currentUser.photoURL) || "",
    email: (currentUser && currentUser.email) || "",
  });
  // Inline create-editor needs sign-in; route to the submit page's sign-in gate.
  window.requireSignInForProfile = () => {
    if (typeof window.switchMode === "function") window.switchMode("submit");
  };
  const menuSubmit = $("menuSubmitBtn");
  if (menuSubmit) menuSubmit.addEventListener("click", openProfileEntry);
  const homeCtaBtn = $("homeProfileCta");
  if (homeCtaBtn) homeCtaBtn.addEventListener("click", () => {
    if (!currentUser) { if (typeof window.switchMode === "function") window.switchMode("submit"); return; }
    openProfileEntry();
  });

  // Hide the edit form + leave submit mode (used when Back returns to the
  // profile from /profile/edit). editMode is reset so a later view re-renders.
  window.__hideEditForm = () => {
    editMode = false;
    adminEditTarget = null;
    const sub = document.getElementById("mode-submit");
    if (sub) sub.style.display = "none";
    const wrap = $("submitFormWrap"); if (wrap) wrap.style.display = "none";
  };

  // Open the owner's profile as the read-only full-profile overlay over the
  // current page; Back/close returns to the SECTION the user was on (so editing
  // from the yearbook and pressing Back lands back on the yearbook, not home).
  // Portal pages (submit/admin) can't host the overlay, so those fall back to the
  // yearbook — a real, usable page rather than a dead-end form.
  function openMyProfileView() {
    if (!myProfile || typeof window.openFullProfile !== "function") {
      hydrateProfileForm();
      return;
    }
    const base = document.body.dataset.mode || "yearbook";
    const returnMode = (base === "submit" || base === "admin") ? "yearbook" : base;
    window.openFullProfile(profileToStudent(myProfile), { returnMode });
  }
  window.openMyProfileView = openMyProfileView;
  const menuAdmin = $("menuAdminBtn");
  if (menuAdmin) menuAdmin.addEventListener("click", () => { closeUserMenu(); if (isAdmin) loadPending(); });

  // "Edit profile" on the view card flips into the editable form.
  const pvEdit = $("pvEditBtn");
  if (pvEdit) pvEdit.addEventListener("click", () => { editMode = true; hydrateProfileForm(); });

  // Called by the full-profile page's Edit button (script.js) — owner only.
  // Opens the editable form as a dedicated /profile/edit route so the browser
  // Back button returns to the profile (not home), with stable history.
  window.openMyProfileEdit = (opts = {}) => {
    if (!currentUser) return;
    adminAddMode = false;
    adminEditTarget = null;
    editMode = true;
    // The full profile overlay (if open) must come down so the edit form shows.
    if (typeof window.closeFullProfile === "function") window.closeFullProfile();
    if (typeof window.switchMode === "function") window.switchMode("submit", true); // no extra history entry
    const gate = $("submitLoginGate"); if (gate) gate.style.display = "none";
    hydrateProfileForm();
    // Push a real /profile/<id>/edit entry. (script.js popstate reads mode ===
    // "profile-edit" to reopen this form on Forward.) The id makes the edit page
    // refresh-safe and deep-linkable, like the profile itself.
    if (!opts.fromHistory) {
      let editPath = "/profile/edit";
      try {
        const me = profileToStudent(myProfile);
        if (me && typeof window.profileEditPath === "function") editPath = window.profileEditPath(me);
      } catch (_) {}
      try { history.pushState({ mode: "profile-edit", id: (myProfile && window.profileId && window.profileId(profileToStudent(myProfile))) || "" }, "", editPath); } catch (_) {}
    }
  };

  const refreshBtn = $("adminRefreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", loadPending);

  // Admin: "Add a student directly" — the same inline editor students use
  // (unified design), with the Student Gmail field; writes live, no approval.
  function startAdminAdd() {
    if (!isAdmin) return;
    adminAddMode = true;
    adminEditTarget = null;
    editMode = false;
    if (typeof window.openAdminCreateProfileInline === "function") {
      window.openAdminCreateProfileInline();
    }
  }
  // Admin: edit ANY student's live record in place — same inline editor.
  function startAdminEdit(student) {
    if (!isAdmin || !student) return;
    adminAddMode = false;
    adminEditTarget = student;
    editMode = false;
    if (typeof window.openAdminEditProfileInline === "function") {
      window.openAdminEditProfileInline(student);
    }
  }
  window.adminEditStudent = startAdminEdit;
  // The inline editor calls this on cancel/close so a stale admin flag can
  // never redirect the admin's next save onto someone else's record.
  window._exitAdminProfileEdit = () => { adminAddMode = false; adminEditTarget = null; };

  const adminAddBtn = $("adminAddBtn");
  if (adminAddBtn) adminAddBtn.addEventListener("click", startAdminAdd);
  const menuAdminAddBtn = $("menuAdminAddBtn");
  if (menuAdminAddBtn) menuAdminAddBtn.addEventListener("click", () => { closeUserMenu(); startAdminAdd(); });
  // Admin: "Add a GP project" — blank project editor; the admin picks the team
  // from the yearbook and the members get edit access via memberUids.
  const startAdminAddProject = () => { if (isAdmin) openProjectEditor({}, { isNew: true }); };
  const adminAddProjBtn = $("adminAddProjBtn");
  if (adminAddProjBtn) adminAddProjBtn.addEventListener("click", startAdminAddProject);
  const menuAdminAddProjBtn = $("menuAdminAddProjBtn");
  if (menuAdminAddProjBtn) menuAdminAddProjBtn.addEventListener("click", () => { closeUserMenu(); startAdminAddProject(); });

  // "Edit a GP project" from the menu → searchable project picker → editor.
  const menuAdminEditProjBtn = $("menuAdminEditProjBtn");
  if (menuAdminEditProjBtn) menuAdminEditProjBtn.addEventListener("click", () => { closeUserMenu(); openAdminProjectPicker(); });
  // "Edit a profile" from the menu → open a searchable student picker.
  const menuAdminEditBtn = $("menuAdminEditBtn");
  if (menuAdminEditBtn) menuAdminEditBtn.addEventListener("click", () => { closeUserMenu(); openAdminEditPicker(); });

  initSubmissionForm();
  updateAuthUI();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
