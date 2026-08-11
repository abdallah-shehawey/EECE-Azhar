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
  connectAuthEmulator,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  // No setDoc/updateDoc: the last two client writes to `students` and
  // `pending` moved behind /api/students/self-submit, which is where the
  // auto-approve decision has to be made (see saveStudentProfile).
  //
  // No deleteDoc/addDoc either. The last client delete (adminDeleteProject)
  // and its audit write moved to /api/admin/projects/delete, and
  // firestore.rules now refuse a client delete on /projects outright. This
  // file can no longer destroy anything, which is the point — leaving the
  // imports would let a future edit quietly restore that ability.
  collection,
  query,
  where,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ════════════════════════════════════════════
   § 0 — CONFIG

   Backend note: this used to talk to Firebase Realtime Database directly
   (ref/get/set/update/remove/push). The site now runs on the Firestore + R2
   backend from Rewrite-architecture-plan.md (same Firebase project — RTDB
   just isn't used anymore). Public collection reads (students/projects/
   departments/profiles) go straight through the Firestore client SDK, since
   firestore.rules already allow `read: if true` on them. Everything else
   (admin actions, project create/update, uploads, thesis) goes through the
   already-built app/api/** routes with a Bearer ID token, same as the new
   Next.js frontend does.
════════════════════════════════════════════ */
// Only this account can approve submissions.
const ADMIN_EMAIL = "shehawey9@gmail.com";

// Cloudflare R2 public base (same bucket the main site reads photos from).
const R2_BASE = "https://pub-ce440e8089f54fd1b94098e019b0b3dd.r2.dev";

// Firebase web config (apiKey for a web app is NOT a secret — safe to ship).
const firebaseConfig = {
  apiKey: "AIzaSyCvR7PmDavZsOgEdDcBQRcmIBvb1tgVP88",
  authDomain: "eece-azhar-6f18d.firebaseapp.com",
  projectId: "eece-azhar-6f18d",
  storageBucket: "eece-azhar-6f18d.firebasestorage.app",
  messagingSenderId: "372393686015",
  appId: "1:372393686015:web:29e5ebc6bc99a8c151adca",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

// ── Local development against the Firebase emulator suite ────────────────────
// Same hostname-guarded dev hook as script.js's r2base override (see there):
// ?emu=<firestoreHost:port>,<authHost:port> on localhost points auth + Firestore
// at the emulators, so submissions, approvals and project edits can be driven
// end to end without a single write reaching the real project.
(() => {
  const spec = typeof window.devOverride === "function" ? window.devOverride("emu") : "";
  if (!spec) return;
  const [fs, authHost] = spec.split(",").map((x) => x.trim());
  try {
    if (authHost) connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
    if (fs) {
      const [host, port] = fs.split(":");
      connectFirestoreEmulator(db, host, Number(port) || 8080);
    }
    console.warn("Firebase EMULATOR mode:", spec);
  } catch (e) {
    console.warn("Emulator connect failed:", e.message);
  }
})();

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
// Graduation-project categories. A broad, fixed menu so projects bucket
// consistently; anything missing can still be added via the "Other…" option,
// after which the typed value is remembered and offered to everyone.
// Deliberately coarser than TRACK_CATEGORIES below: a category is the one
// bucket a project's card is coloured and iconed by (categoryFamily() in
// script.js maps every entry here onto an icon family), while tracks are the
// finer, multi-select description of what the project is about.
// Covers every department the faculty has — the electronics-only list this
// used to be forced a Civil or Architecture team to file their project under
// "Other…", which left it with no icon family and no way to be found.
const PROJECT_CATEGORIES = [
  // Electronics & communications
  "Digital IC Design",
  "ASIC Verification",
  "Embedded Systems",
  "Embedded Linux",
  "IoT",
  "Communications",
  "Signal Processing",
  "RF & Antennas",
  "Biomedical",
  // Computers & software
  "Artificial Intelligence",
  "Machine Learning",
  "Computer Vision",
  "Data Science",
  "Networking",
  "Cybersecurity",
  "Software / Web",
  "Cloud & DevOps",
  // Power & control
  "Control Systems",
  "Power Electronics",
  "Power Systems",
  "Renewable Energy",
  "Smart Grid",
  "Industrial Automation",
  // Mechanical
  "Robotics",
  "Mechatronics",
  "Mechanical Design",
  "Manufacturing",
  "Automotive",
  "Aerospace",
  "HVAC & Refrigeration",
  "Materials Engineering",
  // Civil
  "Structural Engineering",
  "Construction Management",
  "Water & Environment",
  "Transportation & Highways",
  "Surveying & GIS",
  // Architecture & urban planning
  "Architectural Design",
  "Interior Design",
  "Urban Design",
  "Sustainable Architecture",
  "Heritage Conservation",
  "Urban Planning",
  "Smart Cities",
  "Transportation Planning",
  // Petroleum & mining
  "Drilling & Reservoir",
  "Oil & Gas Processing",
  "Mining & Minerals",
];

// Specialisation tracks, grouped by the department that teaches them. The site
// serves the whole faculty (Faculty-scope-spec.md §3), but this list used to be
// a flat 23 entries that were all electronics/software — a Civil or Architecture
// student opening the picker found nothing that described them and had to type
// their own track under "Other", which is how the same specialisation ends up
// spelled six different ways in the data.
// One canonical home per track, so no track can appear twice in the menu; the
// search box spans every group, so which group a track lives in only affects
// browsing, never finding it. Genuinely cross-cutting tracks sit in their own
// group rather than being repeated under each department.
// The names here are also the values stored on records and matched by the
// filters — the pre-existing ones ("QA", "UI/UX", "Automotive"…) keep their
// exact old spelling so live data and this list stay in agreement.
const TRACK_CATEGORIES = {
  "Electronics & Communications (EECE)": [
    "Embedded Systems", "Embedded Linux", "Automotive", "Digital IC Design",
    "ASIC Verification", "Digital Design Verification", "FPGA Design",
    "Analog IC Design", "Mixed-Signal IC Design", "VLSI Physical Design",
    "Semiconductor Devices", "RF Engineering", "Antenna Design",
    "Wireless Communications", "Optical Communications", "Satellite Communications",
    "Communication Systems", "Digital Signal Processing", "Image Processing",
    "Electronic Circuit Design", "PCB Design", "Instrumentation & Measurement",
    "Biomedical Engineering", "Medical Instrumentation",
  ],
  "Systems & Computers (CSE)": [
    "Software Engineering", "Backend Development", "Frontend Development",
    "Full Stack Development", "Mobile Development", "Game Development", "UI/UX",
    "Software Testing", "QA", "DevOps", "Cloud Computing",
    "Site Reliability Engineering", "Cyber Security", "Network Security",
    "Network Engineering", "Databases", "Data Engineering", "Data Science",
    "Big Data", "AI", "Machine Learning", "Deep Learning", "Computer Vision",
    "Natural Language Processing", "Computer Architecture", "Operating Systems",
    "Distributed Systems", "Blockchain",
  ],
  "Electrical Power & Machines (EPM)": [
    "Power Systems", "Power Electronics", "Electrical Machines",
    "Renewable Energy", "Solar Energy Systems", "Wind Energy", "Smart Grid",
    "High Voltage Engineering", "Power System Protection",
    "Electrical Installations", "Energy Management", "Industrial Automation",
    "PLC & SCADA", "Electric Drives", "Distribution Networks",
  ],
  "Mechanical (ME)": [
    "Mechanical Design", "Manufacturing Engineering", "Production Engineering",
    "CNC Machining", "Thermodynamics", "Heat Transfer", "HVAC",
    "Refrigeration & Air Conditioning", "Fluid Mechanics",
    "Automotive Engineering", "Aerospace Engineering", "Mechatronics",
    "Robotics", "CAD/CAM", "Finite Element Analysis",
    "Computational Fluid Dynamics", "Materials Engineering",
    "Maintenance Engineering", "Industrial Engineering",
  ],
  "Civil (CE)": [
    "Structural Engineering", "Reinforced Concrete Design", "Steel Structures",
    "Geotechnical Engineering", "Foundation Engineering", "Highway Engineering",
    "Transportation Engineering", "Traffic Engineering",
    "Water Resources Engineering", "Hydraulics",
    "Sanitary & Environmental Engineering", "Water & Wastewater Treatment",
    "Irrigation Engineering", "Construction Management", "Quantity Surveying",
    "Surveying & Geomatics", "Bridge Engineering", "Earthquake Engineering",
    "Building Materials",
  ],
  "Architecture (ARCH)": [
    "Architectural Design", "Interior Design", "Landscape Architecture",
    "Urban Design", "Building Technology", "Architectural Visualization",
    "Heritage Conservation", "Sustainable & Green Architecture",
    "Lighting Design", "Acoustic Design", "Working Drawings & Detailing",
    "Housing Design", "Architectural Theory & History",
  ],
  "Petroleum & Mining (PME)": [
    "Drilling Engineering", "Reservoir Engineering",
    "Petroleum Production Engineering", "Well Logging",
    "Enhanced Oil Recovery", "Natural Gas Engineering", "Pipeline Engineering",
    "Refining & Petrochemicals", "Petroleum Economics", "Mining Engineering",
    "Mineral Processing", "Rock Mechanics", "Mine Surveying",
    "Geology & Geophysics", "Health, Safety & Environment (HSE)",
  ],
  "Urban Planning (URP)": [
    "Urban Planning", "Regional Planning", "Transportation Planning",
    "Land Use Planning", "GIS & Spatial Analysis", "Urban Renewal & Development",
    "Housing Policy", "Environmental Planning", "Smart Cities",
    "Urban Economics", "Planning Policy & Legislation", "Infrastructure Planning",
  ],
  "Cross-disciplinary": [
    "IoT", "Control Systems", "Project Management",
    "Building Information Modeling (BIM)", "Simulation & Modelling",
    "Quality Control", "Research & Development", "Entrepreneurship",
    "Teaching & Academia",
  ],
};

// Flat, de-duplicated view of the catalogue. Deduped defensively: a track added
// to two groups by mistake would otherwise render as two rows whose checkboxes
// disagree about their own state.
window.TRACK_CATEGORIES = TRACK_CATEGORIES;
window.TRACK_POOL = (() => {
  const byKey = new Map();
  Object.values(TRACK_CATEGORIES).flat().forEach((t) => {
    const k = t.toLowerCase();
    if (!byKey.has(k)) byKey.set(k, t);
  });
  return Array.from(byKey.values());
})();

const _TRACK_GROUP_BY_NAME = (() => {
  const m = new Map();
  Object.entries(TRACK_CATEGORIES).forEach(([g, arr]) => arr.forEach((t) => m.set(t.toLowerCase(), g)));
  return m;
})();

// The department group a track belongs to ("" for a custom one). Exposed so
// every picker can match a search against the department as well as the track
// name: "civil" is what a Civil student types when they open the picker, and
// no track is literally called that — without this the search comes back empty
// for the one word they were most likely to try.
window.trackGroupOf = (name) => _TRACK_GROUP_BY_NAME.get(String(name || "").toLowerCase()) || "";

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

// script.js renders the inline profile editor but is a plain script — it can't
// import from this module. The skills picker there needs the same suggestion
// pool the Create Profile form uses, so publish it flat on window rather than
// letting the two lists drift apart.
window.SKILL_POOL = Object.values(SKILL_CATEGORIES).flat();

/* ════════════════════════════════════════════
   § 1 — SMALL HELPERS
════════════════════════════════════════════ */
const $ = (id) => document.getElementById(id);

/**
 * On-demand full-record fetches for the yearbook/project-grid enrichment
 * wrappers in script.js (openFullProfile / openProjectDetailModal). The grid
 * itself only ever sees the lean R2 shard cards — this is the one Firestore
 * read a specific profile or project view is allowed to spend (public read,
 * per firestore.rules), and only when that exact record is opened.
 */
async function fetchStudentDoc(id) {
  try {
    const snap = await getDoc(doc(db, "students", id));
    return snap.exists() ? { ...snap.data(), _key: id } : null;
  } catch (e) {
    console.warn("fetchStudentDoc failed:", e.message);
    return null;
  }
}
window.fetchStudentDoc = fetchStudentDoc;

async function fetchProjectDoc(id) {
  try {
    const snap = await getDoc(doc(db, "projects", id));
    return snap.exists() ? { ...snap.data(), _key: id } : null;
  } catch (e) {
    console.warn("fetchProjectDoc failed:", e.message);
    return null;
  }
}
window.fetchProjectDoc = fetchProjectDoc;

/**
 * Queue an R2 shard rebuild after a direct client write to students/projects
 * (Rewrite-architecture-plan.md §5.5) — the write itself lands on Firestore
 * immediately, but the public grid only reflects it once the debounced
 * publisher (or an admin's "Publish now") picks up this dirty marker.
 * Best-effort: a failed call just means the change surfaces a few minutes
 * later than usual, never a lost write.
 */
async function markDirtyScope({ gender, classYear, department }) {
  if (!gender || !classYear || !department) return;
  try {
    await fetch("/api/publish/mark-dirty", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ gender, classYear, department }),
    });
  } catch (e) {
    console.warn("mark-dirty failed:", e.message);
  }
}

/**
 * Rebuild the affected cohort's R2 shards RIGHT NOW (admin only).
 *
 * Marking a scope dirty alone is not enough for anything an admin does by hand:
 * the debounced publisher is a Vercel cron, and on Hobby that runs once a DAY
 * (app/api/cron/publish). So "Add a profile" wrote the student to Firestore and
 * then showed an unchanged yearbook — indistinguishable from the save failing.
 * Publishing the one scope inline is quick, and the caller refetches after it.
 *
 * Best-effort by design: if it fails, the write still stands and the dirty
 * marker still gets it published later, so callers report the SAVE, never this.
 * Returns true when the cohort is live on R2.
 */
async function publishNowScope({ gender, classYear, department }) {
  if (!isAdmin || !gender || !classYear || !department) return false;
  try {
    const res = await fetch("/api/admin/publish-now", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ scope: { gender, classYear, department } }),
    });
    return res.ok;
  } catch (e) {
    console.warn("publish-now failed:", e.message);
    return false;
  }
}

/* ── Project icons come from the CATEGORY, never from the project ────────
 *
 * Projects used to carry their own `icon` — a free-text emoji the person
 * filling the form typed. Two Networking projects therefore wore a globe and
 * a satellite dish; the same field appeared as 🎓 wherever nobody had set it.
 * An icon whose job is to say "this is a Networking project" cannot be chosen
 * per project, or it says nothing at all.
 *
 * So the field is gone, everywhere, and every surface resolves the icon
 * through script.js's categoryIcon() — the same function the Projects grid
 * has always used. One category, one icon, one colour class, site-wide.
 * Legacy `icon` values left in Firestore are simply never read again.
 */
function projIconHtml(category, cls = "proj-icon") {
  const resolved = typeof window.categoryIcon === "function" ? window.categoryIcon(category) : null;
  if (!resolved) return "";
  return `<span class="${esc(cls)} cat-${esc(resolved.family)}">${resolved.html}</span>`;
}

/** A small inline UI glyph (script.js's uiIcon) — "" if script.js hasn't
 *  loaded, so a label never disappears along with its decoration. */
function ico(name, opts) {
  return typeof window.uiIcon === "function" ? window.uiIcon(name, opts) : "";
}

// Resolve a department id ("ece") to its display name via script.js's
// DEPARTMENTS_MAP (exposed as window.deptDisplayName — an ES module can't see
// script.js's top-level declarations directly). Falls back to the raw value
// so a pre-migration record that still carries the old full string, or a page
// where script.js hasn't finished loading yet, still renders something.
function deptName(id) {
  return typeof window.deptDisplayName === "function" ? window.deptDisplayName(id) : id;
}

// The same, but the department's abbreviation ("EECE") — for the one-line meta
// rows where the full name is longer than everything else on the row put
// together. Falls back to the full name.
function deptShort(id) {
  return typeof window.deptShortName === "function" ? window.deptShortName(id) : deptName(id);
}

/*
 * ── The account control ──
 *
 * One control on the bar: a 28px avatar circle and a chevron, the same SIZE
 * signed in or out, so nothing on the navbar can ever reflow. Signed in it
 * carries the account's own Google photo, signed out a generic person glyph
 * (the photo was left off entirely until 2026-08-10, when the snapshot made it
 * available on the first frame — before that it could only have popped in a
 * second late, which is worse than not showing it). What the session really
 * changes is the DROPDOWN — #userMenu[data-auth] switches it between "pending",
 * "out" (one Sign-in item) and "in" (name + Gmail + photo, then that account's
 * options). Keeping the bar's geometry constant is what removed the original
 * refresh flicker: it used to paint a "Sign in" button, then replace it with a
 * differently-sized name chip once Firebase answered.
 */

/*
 * The menu's paint helpers, and the session snapshot they read, now live in
 * auth-boot.js — a classic script that runs while the parser is still in
 * <body>, long before this module's gstatic imports have even been fetched.
 * That is the whole point: an "optimistic" paint written here could never beat
 * the network it exists to hide, because a module body does not run until every
 * import has landed. auth-boot.js paints the restored session; this module
 * paints the CONFIRMED one through the exact same functions, so the two can
 * never drift and the confirmation is a no-op on screen.
 */
const {
  paintAvatar,
  paintAccount,
  setAuthMenuState,
  paintProfileEntry,
  paintHomeCta,
  paintAdminItems,
  readHint: readAuthHint,
  writeHint: writeAuthHint,
} = window.__authUI;

/*
 * Menu actions pressed while the session is still resolving.
 *
 * The optimistic paint means someone can open the menu and hit "My profile"
 * before Firebase has answered — at which point currentUser is still null and
 * myProfile unknown, so acting immediately would drop a registered member into
 * a blank create form. Queue the action instead, mark the menu busy (a spinner
 * row appears and the options grey out), and run it once the account is fully
 * resolved — that's after the profile lookup, not just the first auth callback.
 */
const __authWaiters = [];
let __accountResolved = false;
function whenAccountResolved(fn) {
  if (__accountResolved) { fn(); return; }
  __authWaiters.push(fn);
  const menu = $("userMenu");
  if (menu) menu.dataset.busy = "1";
}
function flushAccountWaiters() {
  __accountResolved = true;
  const menu = $("userMenu");
  if (menu) delete menu.dataset.busy;
  while (__authWaiters.length) {
    const fn = __authWaiters.shift();
    try { fn(); } catch (e) { console.error("Queued account action failed:", e); }
  }
}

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

/* ── Themed dropdown over a native <select> ──────────────────────────────
   A native <select> paints its option list with the operating system's own
   styling, which is why the project editor's Category opened as a plain grey
   system menu in the middle of a dark, rounded, glassy form — and why 48
   categories had no way to be searched, while the tracks two fields below did.
   This gives a select the same button + menu the track and skill pickers use.
   The real <select> stays in the DOM and stays the source of truth: it is only
   made invisible, so every `sel.value` read, every fillSelectWithOther() refill
   and every `change` listener elsewhere keeps working untouched, and choosing
   an option here writes the value and fires `change` exactly as the native
   control would.
   Idempotent — enhancing the same select twice does nothing. */
function enhanceSelect(sel) {
  if (!sel || sel.multiple || sel.dataset.enhanced === "1") return;
  sel.dataset.enhanced = "1";

  const shell = document.createElement("div");
  shell.className = "select-shell";
  sel.parentNode.insertBefore(shell, sel);
  shell.appendChild(sel);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "track-select-btn select-shell-btn";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  const label = document.createElement("span");
  label.className = "track-select-placeholder";
  btn.appendChild(label);
  btn.insertAdjacentHTML("beforeend",
    `<svg class="track-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`);
  shell.appendChild(btn);

  const menu = document.createElement("div");
  menu.className = "track-menu select-shell-menu";
  menu.setAttribute("role", "listbox");
  const searchRow = document.createElement("div");
  searchRow.className = "track-menu-search";
  const search = document.createElement("input");
  search.type = "text";
  search.className = "track-other-input";
  search.placeholder = "Search…";
  searchRow.appendChild(search);
  const list = document.createElement("div");
  menu.append(searchRow, list);
  shell.appendChild(menu);

  // The "Select…" placeholder is the button's empty label, not a row you pick.
  const pickable = () => Array.from(sel.options).filter((o) => !o.disabled && o.value !== "");

  const syncLabel = () => {
    const opt = sel.selectedOptions[0];
    const empty = !opt || opt.value === "";
    label.textContent = empty ? ((sel.options[0] && sel.options[0].textContent) || "Select…") : opt.textContent;
    label.classList.toggle("has-value", !empty);
    // The validators mark the <select>, but the button is what's on screen.
    btn.classList.toggle("invalid", sel.classList.contains("invalid"));
  };

  const renderList = (filter = "") => {
    const q = String(filter).trim().toLowerCase();
    list.innerHTML = "";
    const matches = pickable().filter((o) => !q || o.textContent.toLowerCase().includes(q));
    matches.forEach((o) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "track-option select-shell-option" + (o.selected ? " is-selected" : "");
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", o.selected ? "true" : "false");
      row.textContent = o.textContent;
      row.addEventListener("click", () => {
        sel.value = o.value;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        close();
        btn.focus();
      });
      list.appendChild(row);
    });
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "track-empty";
      empty.textContent = q ? `Nothing matches “${String(filter).trim()}”.` : "Nothing to pick yet.";
      list.appendChild(empty);
    }
  };

  const close = () => {
    menu.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
  };
  const open = () => {
    closeAllPopups(menu);
    document.querySelectorAll(".select-shell-menu.open").forEach((m) => {
      if (m !== menu) m.classList.remove("open");
    });
    menu.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    search.value = "";
    renderList();
    search.focus();
  };

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.classList.contains("open")) close(); else open();
  });
  search.addEventListener("input", () => renderList(search.value));
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const first = list.querySelector(".select-shell-option");
      if (first) first.click();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
      btn.focus();
    }
  });
  document.addEventListener("click", (e) => { if (!shell.contains(e.target)) close(); });

  sel.addEventListener("change", syncLabel);
  // A refill (fillSelectWithOther / fillDepartmentSelect) replaces the options
  // wholesale and carries the selection in markup, which fires no `change` —
  // so watch the element itself rather than trusting an event that won't come.
  new MutationObserver(syncLabel).observe(sel, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["class"],
  });
  syncLabel();
}

/** Enhance every plain <select> inside `root` (see enhanceSelect). */
function enhanceSelectsIn(root) {
  if (!root) return;
  root.querySelectorAll("select.field-input").forEach(enhanceSelect);
}
window.enhanceSelect = enhanceSelect;
window.enhanceSelectsIn = enhanceSelectsIn;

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

// `gender` scopes the list to the departments that campus actually offers
// (Faculty-scope-spec.md §3.3: the girls' faculty is the same list minus
// Mechanical and Petroleum & Mining). Passing no gender means "not chosen yet"
// and lists every active department, because hiding all of them would look like
// a broken form rather than a missing answer.
function fillDepartmentSelect(selectId, { selected = "", gender = "" } = {}) {
  const sel = $(selectId);
  if (!sel) return;
  const depts = Object.values(window.DEPARTMENTS_MAP || {})
    .filter((d) => d && d.active !== false)
    .filter((d) => !gender || !Array.isArray(d.genders) || d.genders.includes(gender))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const hasSelected = depts.some((d) => d.id === selected);
  sel.innerHTML =
    `<option value="" disabled${selected ? "" : " selected"}>Select…</option>` +
    depts.map((d) => `<option value="${esc(d.id)}"${d.id === selected ? " selected" : ""}>${esc(d.nameEn)}</option>`).join("") +
    (selected && !hasSelected ? `<option value="${esc(selected)}" selected>${esc(selected)}</option>` : "");
}

/** Fill the academic selects in the student form. University and Faculty are no
 * longer fields (Faculty-scope-spec.md §1); the department list is scoped to the
 * chosen campus (§3.3), and re-scoped whenever that changes. */
function populateInstitutionSelects(profile) {
  const p = profile || {};
  const genderEl = $("inputGender");
  const gender = p.gender || (genderEl ? genderEl.value : "") || "";
  fillDepartmentSelect("inputDepartment", { selected: p.department || "", gender });
  fillDepartmentSelect("pjDepartment", { selected: "", gender });
  if (genderEl && !genderEl._deptScopeBound) {
    genderEl._deptScopeBound = true;
    genderEl.addEventListener("change", () => {
      // Keep the department only if the new campus offers it — otherwise the
      // select falls back to "Select…", which is the prompt the student needs.
      const keep = $("inputDepartment") ? $("inputDepartment").value : "";
      fillDepartmentSelect("inputDepartment", { selected: keep, gender: genderEl.value });
      fillDepartmentSelect("pjDepartment", { selected: "", gender: genderEl.value });
    });
  }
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

/* ── Site settings: the auto-approve switch ──────────────────────────────
 *
 * settings/site.autoApprove (lib/schema.ts SiteSettings) decides which of the
 * two registration flows this site is running:
 *
 *   OFF — a student's profile waits in the queue for the admin, and only the
 *         admin creates graduation projects. What the site shipped with.
 *   ON  — a profile is live the moment it is saved, and the student then
 *         picks their graduation project themselves: join one in their cohort,
 *         or create a new one.
 *
 * This copy is a HINT and nothing more. It decides which buttons to draw; it
 * never decides what is allowed. Every route that can publish something
 * (/api/students/self-submit, /api/projects/create, /api/projects/[id]/join)
 * re-reads the flag server-side and enforces it there, so a stale or forged
 * value here changes the offer, not the outcome.
 *
 * Read over the CDN-cached GET rather than from Firestore: firestore.rules
 * denies the collection to clients outright, and this way the whole site's
 * visitors cost one Firestore read between them every 30 seconds.
 */
let _settingsPromise = null;

function applyApprovalCopy(on) {
  const sub = $("portalSubmitSubtitle");
  if (sub) {
    sub.textContent = on
      ? "Fill in your details — your card goes live on the yearbook the moment you save"
      : "Fill in your details — your card goes live once an admin approves it";
  }
  const step = $("homeStep3");
  if (step) {
    step.textContent = on
      ? "Save it — you're on the yearbook straight away."
      : "An admin approves it once — then you're live.";
  }
}

/** Resolves to the flag; never rejects. `fresh` skips both caches, which is
 *  what the admin panel needs after it flips the switch. */
function loadSiteSettings({ fresh = false } = {}) {
  if (!fresh && _settingsPromise) return _settingsPromise;
  _settingsPromise = fetch(`/api/settings${fresh ? `?t=${Date.now()}` : ""}`, {
    cache: fresh ? "no-store" : "default",
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((json) => {
      const on = !!(json && json.autoApprove);
      window.__autoApprove = on;
      document.body.classList.toggle("auto-approve-on", on);
      applyApprovalCopy(on);
      // A deep link to /profile/<id> can finish rendering before this request
      // lands, and the project tab's empty state depends on the answer. Let
      // script.js decide whether redrawing is safe right now — it is the one
      // that knows whether an editor is open over the panel.
      if (typeof window.onSiteSettingsResolved === "function") window.onSiteSettingsResolved(on);
      return on;
    })
    .catch((e) => {
      // Same fail-closed default as the server (lib/settings.server.ts): an
      // unreachable endpoint must not make the UI offer self-publishing.
      console.warn("Site settings unavailable, assuming admin approval:", e.message);
      window.__autoApprove = false;
      applyApprovalCopy(false);
      return false;
    });
  return _settingsPromise;
}
window.__autoApprove = false;
window.loadSiteSettings = loadSiteSettings;

/* ════════════════════════════════════════════
   § 2 — AUTH (Google sign-in / out)
════════════════════════════════════════════ */
/* A popup is the nicer sign-in — it keeps the page and its scroll position —
 * but it is also the one that quietly does not work for a large share of this
 * site's audience. Facebook's and Instagram's in-app browsers, and several
 * Android WebViews, either block `window.open` outright or open the popup and
 * close it again; iOS Safari blocks it whenever the click has been through an
 * `await`. Firebase surfaces all of that as `auth/popup-closed-by-user` —
 * which this function used to swallow WITHOUT TELLING ANYONE, because that
 * code normally means "the user changed their mind".
 *
 * The visible result: tapping "Sign in" appeared to do nothing at all. People
 * tapped it again, and again, and concluded the site had lost their account —
 * while Firebase Auth never created a user for them, so their yearbook card
 * stayed unclaimed and "Edit project" never appeared.
 *
 * So: try the popup, and on ANY environment failure fall back to a redirect,
 * which works everywhere. Only a genuine, deliberate cancel stays silent.
 */
const POPUP_UNAVAILABLE = new Set([
  "auth/popup-blocked",
  "auth/popup-closed-by-user",
  "auth/cancelled-popup-request",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported",
  "auth/internal-error",
]);

/* What the user is told when sign-in fails.
 *
 * This used to be `err.message`, which is how a student came to be staring at
 * "Sign-in failed: Firebase: Error (auth/internal-error)." — a string that says
 * nothing about what happened and nothing about what to do next. (That
 * particular one was ours: the CSP shipped without apis.google.com, so the gapi
 * loader <script> was blocked and every sign-in path died on the same code. See
 * next.config.ts.) The code still goes to the console for us; the toast says
 * something a person can act on.
 */
function signInErrorMessage(err) {
  const code = (err && err.code) || "";
  switch (code) {
    case "auth/network-request-failed":
      return "Sign-in failed — check your internet connection and try again.";
    case "auth/unauthorized-domain":
      return "Sign-in isn't allowed from this address. Please open the site at its normal link.";
    case "auth/user-disabled":
      return "This account has been disabled. Contact us if you think that's a mistake.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a minute and try again.";
    case "auth/web-storage-unsupported":
    case "auth/internal-error":
      // Both are what a browser that blocks third-party storage/scripts looks
      // like from in here (Brave shields, Safari ITP, strict-mode Firefox).
      return "Sign-in was blocked by your browser. Try turning off its shields/tracking protection for this site, or use another browser.";
    default:
      return "Sign-in failed. Please try again.";
  }
}

// In-app browsers don't reliably support popups at all — don't make them fail
// once before we do the thing that works.
function popupIsHopeless() {
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|Instagram|Line\/|Twitter|WebView|; wv\)/i.test(ua);
}

/* Remember that THIS auth state change came from someone deliberately pressing
 * "Sign in" — as opposed to a session Firebase restored on a page load. The
 * first-run onboarding below reads it to tell "just joined" from "came back".
 * sessionStorage, not a variable, because the redirect path throws the page
 * away and rebuilds it before the auth state lands. */
const SIGNIN_INTENT_KEY = "eece-signin-intent";
function markSignInIntent() {
  try { sessionStorage.setItem(SIGNIN_INTENT_KEY, "1"); } catch (_) {}
}
function takeSignInIntent() {
  try {
    const v = sessionStorage.getItem(SIGNIN_INTENT_KEY);
    sessionStorage.removeItem(SIGNIN_INTENT_KEY);
    return v === "1";
  } catch (_) { return false; }
}

async function login() {
  markSignInIntent();
  if (popupIsHopeless()) {
    try {
      await signInWithRedirect(auth, provider);
    } catch (err) {
      console.error("Sign-in redirect failed:", err);
      notify(signInErrorMessage(err));
    }
    return;
  }
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    console.error("Sign-in failed:", err);
    if (POPUP_UNAVAILABLE.has(err.code)) {
      // Might have been a real cancel, might have been a blocked popup — the
      // codes are indistinguishable. The redirect costs a page load and works
      // either way, which beats leaving someone stuck on a button that does
      // nothing.
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirectErr) {
        console.error("Sign-in redirect failed:", redirectErr);
        notify(signInErrorMessage(redirectErr));
        return;
      }
    }
    notify(signInErrorMessage(err));
  }
}

// Collect the result when the redirect above brings the browser back, so a
// failure there is reported instead of looking like another no-op. The session
// itself is picked up by onAuthStateChanged regardless.
getRedirectResult(auth).catch((err) => {
  if (err && err.code !== "auth/no-auth-event") {
    console.error("Sign-in (redirect) failed:", err);
    notify(signInErrorMessage(err));
  }
});

function logout() {
  signOut(auth).catch((e) => console.error("Sign-out failed:", e));
}

/* The home page's signed-out line has a "Sign in" of its own. It's the same
 * control, not a second code path — script.js's data-action="signin" calls
 * this. Queued like the menu's item, so it can't start a second sign-in for
 * someone whose session simply hadn't landed yet. */
window.startSignIn = () => whenAccountResolved(() => { if (!currentUser) login(); });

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
  // What the page is ALREADY painted with — auth-boot.js put these up from the
  // session snapshot before this module could run. In the normal case (the same
  // account, still signed in) every one of them is already correct, and then
  // there is nothing here to repaint: re-rendering a grid or reopening a profile
  // to arrive at the identical result is exactly the "scratch" a returning user
  // sees on a site that has, in fact, never lost their session.
  const painted = {
    uid: window.__myUid || null,
    isAdmin: !!window.__isAdmin,
    projectId: window.__myProjectId || null,
    studentKey: window.__myStudentKey || null,
    handle: window.__myHandle || null,
  };
  // Anything the account menu was asked to do waits until this run finishes —
  // the profile lookup below is what decides "My profile" vs "Create profile".
  __accountResolved = false;
  isAdmin = !!user && user.email === ADMIN_EMAIL;
  window.__isAdmin = isAdmin; // so script.js can render admin-only controls
  window.__myUid = user ? user.uid : null; // so script.js can show the owner's Edit on the full profile
  // The one project this account is allowed to edit, taken from FIRESTORE (the
  // student card's denormalized graduationProject, and/or sync-membership's
  // answer) — never from the R2 shard. script.js's viewerCanEditProject falls
  // back to it precisely because the shard's memberUids can be up to a publish
  // cycle behind a student who just claimed their card. Cleared on every auth
  // change so it can't leak across a sign-out.
  window.__myProjectId = null;
  // Which student card this account owns, by id and by @handle. script.js reads
  // both to recognise the owner's own profile before ownerUid can be known
  // (viewerOwnsStudent), and they ride in the session snapshot so the next load
  // knows it too. Cleared here with the rest so nothing leaks across a sign-out.
  window.__myStudentKey = null;
  window.__myHandle = null;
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
  // Re-render the yearbook so admin delete buttons appear/disappear — but ONLY
  // if admin-ness actually changed from what the grid was drawn with. For the
  // admin's own reload the snapshot already said "admin", so the buttons are
  // there and rebuilding 34 cards would just be a visible hiccup.
  // No entrance animation — this is a silent in-place refresh, not a navigation.
  let renderedAdmin = painted.isAdmin;
  const syncAdminGrids = () => {
    if (renderedAdmin === isAdmin) return;
    renderedAdmin = isAdmin;
    if (typeof window.applyFilters === "function" && document.body.dataset.mode === "yearbook") {
      window.applyFilters(false);
    }
  };
  syncAdminGrids();
  // Set by any lookup below that could not answer "does this account have a
  // card?" — a rules rejection, an offline read, a half-finished claim. The
  // onboarding nudge treats "don't know" as "has one": pushing an existing
  // student into a blank create form would have them submit a duplicate.
  let cardLookupFailed = false;
  if (user) {
    // Load this account's profile pointer. The new schema's profiles/{uid}
    // is just {uid, studentId, isAdmin?} — the rich record lives on
    // students/{studentId} (see lib/schema.ts's Student doc comment: the old
    // /students + /profiles merge now happens once, at migration time).
    // Set when profiles/{uid} points at a card whose ownerUid is NOT this
    // account — the half-link the old two-write claim could leave behind.
    // myProfile IS populated in that state (the card reads fine), so the
    // `!myProfile` guard on the self-claim below would skip the repair and
    // the account would sit there forever: it looks linked, but ownerUid is
    // what /api/projects/sync-membership keys on, so "Edit project" never
    // appears. Repairing it needs a round-trip that re-proves the claim by
    // email — see /api/students/self-claim, which does exactly that rather
    // than trusting this pointer.
    let needsClaimRepair = false;
    try {
      const psnap = await getDoc(doc(db, "profiles", user.uid));
      if (psnap.exists()) {
        const pointer = psnap.data();
        if (pointer.isAdmin) { isAdmin = true; window.__isAdmin = true; }
        if (pointer.studentId) {
          const ssnap = await getDoc(doc(db, "students", pointer.studentId));
          if (ssnap.exists()) {
            myProfile = { ...ssnap.data(), status: "live", email: user.email, uid: user.uid, claimKey: pointer.studentId };
            setMyProjectId(ssnap.data());
            if (ssnap.data().ownerUid !== user.uid) needsClaimRepair = true;
          }
        }
      }
    } catch (e) {
      console.warn("Could not load profile:", e.message);
      cardLookupFailed = true;
    }
    // No live profile? Maybe they have a PENDING submission. Load it so the
    // owner still sees their own pending data (form prefilled, "pending"
    // badge) instead of a blank create form.
    if (!myProfile) {
      try {
        const pendingSnap = await getDocs(query(
          collection(db, "pending"),
          where("submittedByUid", "==", user.uid),
          where("type", "==", "student"),
          where("status", "==", "pending")
        ));
        const pendingDoc = pendingSnap.docs[0];
        if (pendingDoc) {
          const p = pendingDoc.data();
          if (p && p.payload) {
            myProfile = { ...p.payload, status: "pending", uid: user.uid, _pendingId: pendingDoc.id, createdAt: p.createdAt };
          }
        }
      } catch (_) {
        /* pending read is owner/admin only; ignore otherwise */
        cardLookupFailed = true; // an unreadable queue may already hold their submission
      }
    }
    // No /profiles entry yet? If an existing yearbook card carries this user's
    // Gmail (assigned by the admin), adopt it SILENTLY as their live profile —
    // as if they'd registered it themselves — and persist the link so it
    // sticks. Brand-new users just create a profile.
    //
    // Done server-side (/api/students/self-claim) as ONE atomic batch — the
    // old version did this as two independent client writes (stamp ownerUid
    // on students/{id}, then setDoc profiles/{uid}); if the first one failed
    // (rules not published yet, a network blip) the code still went on to
    // write the second one, so the account looked "linked" in its own
    // browser while students/{id}.ownerUid — the field
    // /api/projects/sync-membership actually keys on — was never set. That
    // silent half-link was the single most-reported "I can't edit my
    // project" report this site got. The route also normalizes email
    // (trim+lowercase) on both sides of the comparison, which the old direct
    // Firestore query (`where("email","==",user.email)`) never did.
    // `needsClaimRepair` is the second entry point: an account that already
    // has a profile pointer but whose card was never stamped. Same route,
    // same email re-check — it just finishes a claim that stopped halfway.
    if (!myProfile || needsClaimRepair) {
      try {
        const res = await fetch("/api/students/self-claim", { method: "POST", headers: await apiAuthHeaders() });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          console.warn("Self-claim failed:", (json && json.error) || res.status);
          cardLookupFailed = true; // they may DO have a card; treat "don't know" as "has one"
        } else if (json && json.claimed && json.studentId) {
          const card = json.student || {};
          myProfile = { ...profileFromLegacy(card), status: "live", email: user.email, uid: user.uid, claimKey: json.studentId };
          setMyProjectId(card);
          if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
        }
        // json.claimed === false: genuinely nothing to claim, not a failure.
      } catch (e) {
        console.warn("Self-claim request failed:", e.message);
        cardLookupFailed = true;
      }
    }
    // Fire-and-forget: make sure this account's uid is stamped into its
    // project (team entry + memberUids). Runs AFTER the claim above so a
    // freshly stamped ownerUid is already in /students for the server to see.
    ensureProjectMembership(user);
  }
  // The lookup is done: publish this account's card identity (claimKey is the
  // /students doc id on the signed-in user's own copy) before updateAuthUI
  // saves the snapshot that the next load paints from.
  if (cardLookupFailed) {
    // The read never answered, so it is not evidence of anything. Put back what
    // the snapshot was painting — wiping it here would pull the owner's own
    // controls off the page they are already looking at.
    window.__myStudentKey = painted.studentKey;
    window.__myHandle = painted.handle;
    window.__myProjectId = painted.projectId;
  } else {
    window.__myStudentKey = (myProfile && (myProfile.claimKey || myProfile._key || myProfile.id)) || null;
    window.__myHandle = (myProfile && (myProfile.username || myProfile.slug)) || null;
  }
  /* `profileKnown` means the lookup ANSWERED, not that it ran. A read that was
   * rejected, went offline, or was cut off by the user reloading again before it
   * came back leaves myProfile null — which is indistinguishable from "this
   * account has no card" unless we look at cardLookupFailed. Saying "known"
   * there wrote hasProfile:false and a null card id into the snapshot, so the
   * NEXT load painted "Create your profile" and dropped the owner's Edit button:
   * the reason the lag came and went instead of being simply fixed or simply
   * broken, and why reloading fast several times in a row is what reproduces it.
   * "Don't know" keeps the last good answer — the same rule the onboarding nudge
   * already follows for the same reason. */
  updateAuthUI({ profileKnown: !cardLookupFailed });
  syncAdminGrids();   // the /profiles pointer can promote this account to admin
  // Everything the menu's actions depend on (currentUser, isAdmin, myProfile)
  // is now known — run whatever was pressed while it wasn't.
  flushAccountWaiters();
  // Did any of this actually differ from what the page was already showing? On
  // an ordinary reload of a live session the answer is no, and then the views
  // below must be left completely alone.
  const authChanged =
    painted.uid !== (user ? user.uid : null) ||
    painted.isAdmin !== isAdmin ||
    painted.projectId !== (window.__myProjectId || null) ||
    painted.studentKey !== (window.__myStudentKey || null);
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
  // reopened it before auth resolved). Re-run openFullProfile for the SAME
  // student so the owner's "Edit profile" button appears and the project-edit
  // controls unlock — but only when this callback actually told us something
  // new. The snapshot normally got it right, and re-opening the profile the
  // user is already reading, to redraw it identically, is pure flicker.
  if (authChanged && document.body.dataset.mode === "profile" &&
      typeof window.refreshOpenProfileAuth === "function") {
    window.refreshOpenProfileAuth();
  }

  // Same idea for an open project card: its Edit / history buttons render by
  // auth state, which may resolve after a /project/<key> deep link already put
  // the card on screen. No-op when no card is open.
  if (authChanged && typeof window.refreshOpenProjectAuth === "function") {
    window.refreshOpenProjectAuth();
  }

  // Mark auth as resolved so the UI can stop showing the "checking session"
  // state. The very first callback is the real, restored session — there is no
  // separate "signed out then in" flash once we gate the UI on this flag.
  document.body.classList.add("auth-ready");
  document.body.classList.toggle("is-authed", !!user);

  // Everything above knows whether this account has a card. If it doesn't,
  // walk them into making one instead of leaving them on a page that looks
  // finished. Signing out clears the once-per-session guard so the next
  // account to sign in on this browser gets its own nudge.
  const justSignedIn = takeSignInIntent();
  if (!user) { try { sessionStorage.removeItem(ONBOARD_NUDGE_KEY); } catch (_) {} }
  else afterInitialRoute(() => maybeOnboardNewAccount(user, { justSignedIn, cardLookupFailed }));
});

/* — First-run onboarding —
 *
 * Fifteen accounts signed in, saw a site that looked complete, and left without
 * ever making a card: "Create your page" lived behind the account dropdown, so
 * the one thing a new member has to do was the one thing nothing pointed at.
 * Sign-in is the moment they're already thinking about themselves — open the
 * create editor right there rather than hoping they find the menu.
 *
 * Deliberately NOT a trap. It is the ordinary create editor: Cancel leaves for
 * the yearbook, and the guard below keeps it to once per browser session, so
 * someone who wants to browse first can. A returning account with still no card
 * gets nudged again next session — which is what pulls the fifteen back in.
 */
const ONBOARD_NUDGE_KEY = "eece-onboard-nudged";

/** Run `fn` once the URL has been resolved to a view (see script.js). */
function afterInitialRoute(fn) {
  if (window.__routed) fn();
  else window.addEventListener("eece:routed", fn, { once: true });
}

function maybeOnboardNewAccount(user, { justSignedIn, cardLookupFailed }) {
  if (!user || myProfile || cardLookupFailed) return;
  if (isAdmin) return;                    // the admin runs the site, not a card
  if (typeof window.openCreateProfileInline !== "function") return;
  // Don't hijack a shared link — /profile/<id>, /project/<key> and /student are
  // someone else's page the visitor came here to read. They still get the nudge
  // on their next visit to a normal view.
  if (/^\/(profile|project|student)(\/|$)/.test(location.pathname)) return;
  const mode = document.body.dataset.mode;
  if (mode === "admin" || mode === "submit") return; // already on a form
  // A deliberate sign-in always earns the nudge; a session Firebase merely
  // restored gets one per browser session, so a refresh doesn't reopen it.
  if (!justSignedIn) {
    try { if (sessionStorage.getItem(ONBOARD_NUDGE_KEY) === user.uid) return; } catch (_) {}
  }
  try { sessionStorage.setItem(ONBOARD_NUDGE_KEY, user.uid); } catch (_) {}
  window.openCreateProfileInline();
}

/** Remember which project this account owns a seat on, from a Firestore
 *  student record. Only ever widens from null → an id: the two callers read
 *  the same card by different routes (profile pointer vs. self-claim), and a
 *  card with no denormalized graduationProject must not erase an id that
 *  sync-membership already established. */
function setMyProjectId(rec) {
  const id = rec && rec.graduationProject && rec.graduationProject.id;
  if (id) window.__myProjectId = id;
}

/**
 * Link a signed-in account into its graduation project: stamp the uid on the
 * team entry that carries this student's id, and add the uid to memberUids.
 * The project create/update routes already stamp members who claimed BEFORE
 * the save; this covers the opposite order — a card claimed AFTER the project
 * existed used to stay a "half member" (project visible on the profile, Edit
 * locked) until the project was next saved. Runs on every sign-in and
 * self-heals quietly via /api/projects/sync-membership, which only touches
 * the one project this account's OWN claimed student record belongs to.
 */
async function ensureProjectMembership(user) {
  if (!user) return;
  try {
    const res = await fetch("/api/projects/sync-membership", {
      method: "POST",
      headers: await apiAuthHeaders(),
    });
    const data = await res.json().catch(() => null);
    if (!data) return;
    // The server just told us, from Firestore, which project this account is a
    // member of — the most authoritative answer there is, and the one that
    // covers a card whose graduationProject was never denormalized.
    if (data.projectId) window.__myProjectId = data.projectId;
    // `published: true` means the route rebuilt this cohort's shard inline, so
    // a refetch now returns memberUids WITH this uid. Ask for it `fresh`: the
    // manifest carries the rev the shard URLs are keyed on, and its 60s
    // Cache-Control would otherwise hand back the pre-publish rev and refetch
    // exactly the stale shard we are trying to get away from.
    if (data.updated && typeof window.fetchFirebaseData === "function") {
      window.fetchFirebaseData({ fresh: !!data.published });
    }
    // Whatever the shard says, the views already on screen were drawn before
    // __myProjectId existed. Re-run them so the owner's Edit appears now
    // instead of on their next navigation.
    if (data.projectId) {
      if (typeof window.refreshOpenProjectAuth === "function") window.refreshOpenProjectAuth();
      if (typeof window.refreshOpenProfileAuth === "function") window.refreshOpenProfileAuth();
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
    if (btnLabel) btnLabel.innerHTML = `${ico("plus")} Add student (live)`;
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
    if (btnLabel) btnLabel.innerHTML = `${ico("save")} Save (live)`;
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
    if (btnLabel) btnLabel.innerHTML = live ? `${ico("save")} Save changes` : `${ico("save")} Update submission`;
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
    // Not a literal: this subtitle is one of the two strings applyApprovalCopy
    // owns, and hardcoding it here re-promised admin approval on every entry
    // into create mode even with auto-approve on (whichever ran last won).
    applyApprovalCopy(!!window.__autoApprove);
    if (btnLabel) btnLabel.innerHTML = `${ico("plus")} Create profile`;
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
  const myKey = (myProfile && (myProfile.claimKey || myProfile._key || myProfile.id)) || "";
  // Team entries carry the card id as `studentId` now; `key` is the RTDB-era
  // name for the same thing (window.memberStudentId reads either).
  const teamKeyOf = window.memberStudentId || ((m) => (m && (m.studentId || m.key)) || "");
  const projects = Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : [];
  const found = projects.filter((p) => {
    // Truthy, not === true: a self-stamped membership briefly holds the team
    // entry key (see ensureProjectMembership) before it's normalised to true.
    if (myUid && p.memberUids && p.memberUids[myUid]) return true;
    if (myKey && Array.isArray(p.memberStudentIds) && p.memberStudentIds.includes(myKey)) return true;
    const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
    return team.some((m) =>
      (m.uid && myUid && m.uid === myUid) ||
      (teamKeyOf(m) && myKey && teamKeyOf(m) === myKey));
  });
  if (!found.length) { wrap.style.display = "none"; return; }
  wrap.style.display = "";
  list.innerHTML = found.map((p) => {
    const team = Array.isArray(p.team) ? p.team : Object.values(p.team || {});
    const mates = team.map((m) => esc(m.name) + (m.leader ? " ★" : "")).join(", ");
    return `<div class="my-project-item">
      <div class="my-project-head">${projIconHtml(p.category, "my-project-icon")} <strong>${esc(p.category || "Project")}</strong>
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
  // Prefer the record the rest of the app already shares (same object identity
  // as the yearbook grid's), so "My profile" and /profile/<id> render from ONE
  // shape. myProfile is a standalone copy of the Firestore doc: it carries the
  // student-card id as `claimKey`, not as `_key`/`id`, and script.js keys the
  // graduation-project membership test on the card id (project team[].studentId)
  // — so a keyless copy made the owner's own profile look project-less while
  // everyone else's view of that same profile showed the project.
  const cardId = p._key || p.id || p.claimKey || "";
  // Overlay onto the shared yearbook record when there is one: it may already
  // be enriched (skips a Firestore read) and carries the fields the shard adds
  // (slug/gender/classYear). myProfile's own values still win — it IS the doc.
  const shared = cardId && Array.isArray(window.STUDENTS)
    ? window.STUDENTS.find((s) => s && (s._key === cardId || s.id === cardId))
    : null;
  return {
    ...(shared || {}),
    ...p,
    _key: cardId,
    id: cardId,
    tracks: p.tracks || [],
    skills: p.skills || [],
    social: p.social || {},
    ownerUid: p.ownerUid || p.uid || (currentUser && currentUser.uid) || "",
  };
}

/** script.js owns the avatar palette (one definition, so a person's colour is
 * the same on their card, in the team strip and here). It loads first, but
 * keep a neutral fallback rather than throwing if that ever stops being true. */
function avatarColorOf(record) {
  if (typeof window.avatarColor === "function") return window.avatarColor(record);
  return (record && record.color) || "var(--gradient-2)";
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
      // Same deterministic palette the yearbook cards use (script.js
      // avatarColor) — a photo-less profile shouldn't be a bare ring, and it
      // shouldn't be a different colour here than it is on its own card.
      av.style.background = avatarColorOf(p);
      av.textContent = initials;
    }
  }
  setText("pvName", p.name || "");
  const metaBits = [deptShort(p.department), p.university, p.classYear ? `Class of ${p.classYear}` : ""].filter(Boolean);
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
function updateAuthUI({ profileKnown = false } = {}) {
  /* init() calls this once at page load, BEFORE Firebase has said anything —
   * and at that point currentUser is null because the answer is unknown, not
   * because nobody is signed in. Everything that treats null as "signed out"
   * therefore waits for __authResolved.
   *
   * This is what was really behind the flicker. The startup call used to clear
   * eece-auth-hint on every single load, so the optimistic paint had nothing
   * left to read on the NEXT one and the header genuinely did paint signed-out
   * first, then swap — the cache was being deleted by the very function that
   * fills it. */
  if (__authResolved) {
    // The session is now known for certain, so nothing downstream is guessing
    // any more (auth-boot.js sets this while it paints the snapshot).
    window.__authProvisional = false;

    /* Save the resolved state so the NEXT load can paint it before Firebase
     * exists — this snapshot is the entire reason a reload no longer looks
     * signed out (auth-boot.js reads it). Cleared on sign-out.
     *
     * uid / isAdmin / projectId are here because they are what decides an
     * owner's "Edit profile" button, the project-edit controls and the admin
     * controls: identity, not decoration. Without them the header could paint
     * instantly while your own profile still opened as a stranger's.
     *
     * The profile-dependent fields are only OVERWRITTEN once the lookup has
     * actually run. This function is also called the moment auth resolves, one
     * network round-trip BEFORE we know whether this account has a card — and
     * writing `hasProfile: false` there would leave a member whose tab is
     * closed in that window with a snapshot that says "Create profile". */
    try {
      if (currentUser) {
        const prev = readAuthHint() || {};
        const sameAccount = prev.signedIn && prev.uid === currentUser.uid;
        writeAuthHint({
          signedIn: true,
          uid: currentUser.uid,
          photo: currentUser.photoURL || "",
          name: currentUser.displayName || currentUser.email || "Account",
          email: currentUser.email || "",
          isAdmin: !!isAdmin,
          hasProfile: profileKnown ? !!myProfile : (sameAccount ? !!prev.hasProfile : false),
          projectId: profileKnown
            ? (window.__myProjectId || "")
            : (sameAccount ? (prev.projectId || "") : ""),
          studentKey: profileKnown
            ? (window.__myStudentKey || "")
            : (sameAccount ? (prev.studentKey || "") : ""),
          handle: profileKnown
            ? (window.__myHandle || "")
            : (sameAccount ? (prev.handle || "") : ""),
        });
      } else {
        writeAuthHint(null);
      }
    } catch (_) {}

    // Admin-only menu items. Inside the resolved guard on purpose: init() also
    // calls this at page load, where isAdmin is false because nobody has
    // answered yet — painting from that would pull the admin's own items back
    // down a frame after the snapshot put them up, which is the flicker in
    // miniature. Unresolved means "leave what's there".
    paintAdminItems(isAdmin);

    if (currentUser) {
      paintAccount({
        name: currentUser.displayName || currentUser.email || "Account",
        email: currentUser.email || "",
        photo: currentUser.photoURL || "",
      });
      setAuthMenuState("in");
    } else {
      // The chip itself stays exactly where it is — only the menu's contents
      // change. An open menu is left open on purpose: when a stale hint gets
      // corrected under the user's cursor, swapping the contents in place beats
      // the menu vanishing. A deliberate sign-out closes it from its own handler.
      paintAccount({});
      setAuthMenuState("out");
      // If a signed-out user was sitting on a portal page, send them home.
      if (typeof window.switchMode === "function" &&
          (document.body.dataset.mode === "submit" || document.body.dataset.mode === "admin")) {
        window.switchMode("home");
      }
    }
  }


  // Dropdown profile item: "Create profile" (no profile yet) → "My profile",
  // and the home CTA says the same thing. Both only once the profile lookup has
  // actually run — the early call fires before it, and repainting from a
  // not-yet-loaded myProfile would rename the item to "Create profile" under a
  // member who has had a card for months (it is also exactly what auth-boot.js
  // has already painted from the snapshot, so there is nothing to correct).
  // A resolved signed-OUT state is the one case that must repaint immediately:
  // there is no lookup coming, and the snapshot may have painted "My profile".
  const knowsProfile = profileKnown || (__authResolved && !currentUser);
  if (knowsProfile) {
    paintProfileEntry(!!myProfile);
    paintHomeCta(!!currentUser, !!myProfile);
  }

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
  // No colour is stamped on a profile any more. This used to be a hardcoded
  // gradient that every save wrote to students/{id}.color — and since no
  // colour picker was ever built, nothing could change it, so every account
  // created through this form got the SAME red. (15 of the 27 live records
  // still carry it.) An avatar colour that is identical for everyone is not an
  // avatar colour. The palette is derived from the record's own id instead —
  // script.js avatarColor() — which needs no storage and is distinct per
  // account. `color` stays in the schema for a real picker to write later.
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
        <button type="button" class="btn-remove btn-remove-member" title="Remove member">${ico("x", { size: 14 })}</button>`;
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
      // Clear the colour first — it and backgroundImage are the same shorthand,
      // so a leftover gradient would paint over the photo.
      editAvatar.style.background = "";
      editAvatar.style.backgroundImage = `url("${src}")`;
      editAvatar.classList.add("has-photo");
      if (editAvatarInitials) editAvatarInitials.textContent = "";
    } else {
      editAvatar.style.backgroundImage = "";
      // Colour the empty avatar the same way the live card will, so the editor
      // previews the result rather than showing a grey stand-in. Keyed off the
      // account, which exists before the student record does.
      editAvatar.style.background = avatarColorOf(
        myProfile || (currentUser && currentUser.uid) || ""
      );
      editAvatar.classList.remove("has-photo");
      if (editAvatarInitials) editAvatarInitials.textContent = currentInitials();
    }
  }
  function currentInitials() {
    const nm = ($("inputName") && $("inputName").value) || (currentUser && currentUser.displayName) || "";
    return nm.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  }

  async function applyPhoto(rawFile) {
    if (!rawFile || !rawFile.type.startsWith("image/")) return;
    if (rawFile.size > 5 * 1024 * 1024) {
      showValidation(["Photo must be under 5 MB."]);
      return;
    }
    // Crop to the circle the card and the profile actually draw, with the user
    // choosing which part survives. Cancelling (null) keeps the current photo.
    const file = typeof window.cropImageForUpload === "function"
      ? await window.cropImageForUpload(rawFile, "avatar")
      : rawFile;
    if (!file) return;
    formState.photoFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      photoPreview.src = e.target.result;
      photoFileName.textContent = file.name;
      photoPathDisplay.textContent = "Path will be generated using your first name";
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
      if (typeof window.clearDefaultCover === "function") window.clearDefaultCover(editCover);
    } else {
      editCover.style.backgroundImage = "";
      editCover.classList.remove("has-cover");
      paintEditDefaultCover();
    }
  }

  // With no cover picked, the edit header shows the banner the profile will
  // actually wear — built from what is typed into the form right now, not from
  // the saved record, so someone creating their first profile watches it fill
  // in. Falls back to the plain gradient until there is a name to put on it.
  function paintEditDefaultCover() {
    if (!editCover || typeof window.renderDefaultCover !== "function") return;
    if (formState.coverFile || formState.coverPath) return;
    const otherYear = $("inputClassYearOther");
    const yearSel = $("inputClassYear");
    const year = yearSel && yearSel.value === "__other"
      ? (otherYear ? otherYear.value.trim() : "")
      : (yearSel ? yearSel.value : "");
    const painted = window.renderDefaultCover(editCover, window.defaultCoverData({
      username: myProfile ? (myProfile.username || myProfile.slug) : "",
      name: $("inputName") ? $("inputName").value.trim() : "",
      department: $("inputDepartment") ? $("inputDepartment").value : "",
      classYear: year,
    }));
    if (!painted && typeof window.clearDefaultCover === "function") window.clearDefaultCover(editCover);
  }
  async function applyCover(rawFile) {
    if (!rawFile || !rawFile.type.startsWith("image/")) return;
    if (rawFile.size > 5 * 1024 * 1024) {
      showValidation(["Cover photo must be under 5 MB."]);
      return;
    }
    // Same LinkedIn 4:1 frame the banner is rendered at, so the part the user
    // frames here is the part the profile shows. Cancelling keeps the old one.
    const file = typeof window.cropImageForUpload === "function"
      ? await window.cropImageForUpload(rawFile, "cover")
      : rawFile;
    if (!file) return;
    formState.coverFile = file;
    const reader = new FileReader();
    reader.onload = (e) => setEditCoverImage(e.target.result);
    reader.readAsDataURL(file);
  }

  dropZone.addEventListener("click", () => photoInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") photoInput.click();
  });
  photoInput.addEventListener("change", async () => {
    if (!photoInput.files.length) return;
    const file = photoInput.files[0];
    // Clear the input before the (awaited) cropper runs: the pending file lives
    // in formState from here on, and a stale selection would stop the SAME file
    // being re-picked after a cancel — the picker would just look dead.
    photoInput.value = "";
    await applyPhoto(file);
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
  if (coverInput) coverInput.addEventListener("change", async () => {
    if (!coverInput.files.length) return;
    const file = coverInput.files[0];
    coverInput.value = "";   // same reason as photoInput above
    await applyCover(file);
  });
  // Keep avatar initials current as the name is typed (before a photo is set).
  if ($("inputName")) $("inputName").addEventListener("input", () => {
    if (editAvatar && !editAvatar.classList.contains("has-photo")) setEditAvatarImage("");
    paintEditDefaultCover();
  });
  // The generated banner is made of these three fields, so it follows them
  // while the form is being filled in rather than only on open.
  ["inputDepartment", "inputClassYear", "inputClassYearOther"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("change", paintEditDefaultCover);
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
  const selectedTracks = new Set();
  const trackSelectBtn = $("trackSelectBtn");
  const trackMenu = $("trackMenu");
  const trackSearch = $("trackSearch");
  const trackOtherAdd = $("trackOtherAdd");

  function getSelectedTracks() {
    return Array.from(selectedTracks);
  }

  // The department-grouped catalogue plus any track already in use on the site,
  // so a track someone added via "Other" becomes selectable for everyone else.
  // Anything outside the catalogue lands under "Other" — same shape the skills
  // menu uses, which is what lets both render through one grouped renderer.
  function collectKnownTracks() {
    const cats = {};
    Object.entries(TRACK_CATEGORIES).forEach(([k, v]) => { cats[k] = [...v]; });
    const extras = new Set();
    if (Array.isArray(window.STUDENTS)) {
      window.STUDENTS.forEach((s) => {
        (s.tracks || []).forEach((x) => { if (x) extras.add(x); });
      });
    }
    // Always include whatever's currently selected (e.g. a just-added custom one).
    selectedTracks.forEach((x) => extras.add(x));
    const builtins = new Set(window.TRACK_POOL.map((x) => x.toLowerCase()));
    const otherList = [...extras].filter((x) => !builtins.has(x.toLowerCase()));
    if (otherList.length) cats["Other"] = otherList.sort((a, b) => a.localeCompare(b));
    return cats;
  }

  // `filter` is the search box's text. With ~150 tracks across nine departments,
  // scrolling the whole catalogue to find one is the slow path — typing two
  // letters is the fast one. An empty query renders every group.
  function renderTrackMenu(filter = "") {
    if (!trackMenu) return;
    const search = trackMenu.querySelector(".track-menu-search");
    const otherRow = trackMenu.querySelector(".track-menu-other");
    trackMenu.querySelectorAll(".track-group").forEach((el) => el.remove());
    trackMenu.querySelectorAll(".track-empty").forEach((el) => el.remove());
    const q = filter.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    let shown = 0;
    Object.entries(collectKnownTracks()).forEach(([cat, list]) => {
      // A query that names the department ("civil", "urban", "EECE") keeps the
      // whole group — see window.trackGroupOf.
      const groupHit = !!q && cat.toLowerCase().includes(q);
      const matches = list.filter((t) => !q || groupHit || t.toLowerCase().includes(q));
      if (!matches.length) return;
      shown += matches.length;
      const group = document.createElement("div");
      group.className = "track-group";
      group.innerHTML = `<div class="track-group-title">${esc(cat)}</div>`;
      matches.forEach((t) => {
        const row = document.createElement("label");
        row.className = "track-option";
        const checked = selectedTracks.has(t) ? "checked" : "";
        row.innerHTML = `<input type="checkbox" value="${esc(t)}" ${checked}> <span>${esc(t)}</span>`;
        row.querySelector("input").addEventListener("change", (e) => {
          if (e.target.checked) selectedTracks.add(t); else selectedTracks.delete(t);
          renderTrackChips();
          updateTrackBtnLabel();
        });
        group.appendChild(row);
      });
      frag.appendChild(group);
    });
    // A search that matches nothing must say so — otherwise the menu looks
    // broken, and the "Add another track…" row below is exactly what you want
    // next when your track genuinely isn't in the list.
    if (!shown) {
      const empty = document.createElement("p");
      empty.className = "track-empty";
      empty.textContent = q ? `No track matches “${filter.trim()}”. Add it below.` : "No tracks yet.";
      frag.appendChild(empty);
    }
    trackMenu.insertBefore(frag, otherRow);
    if (search && !trackMenu.contains(search)) trackMenu.insertBefore(search, trackMenu.firstChild);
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
      c.innerHTML = `<span>${esc(t)}</span><button type="button" class="chip-x" aria-label="Remove ${esc(t)}">${ico("x", { size: 13 })}</button>`;
      c.querySelector(".chip-x").addEventListener("click", () => {
        selectedTracks.delete(t);
        renderTrackChips();
        // Keep whatever the user has typed — removing a chip shouldn't throw
        // them back to the top of a 150-entry list.
        renderTrackMenu(trackSearch ? trackSearch.value : "");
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
      if (open) { renderTrackMenu(); if (trackSearch) { trackSearch.value = ""; trackSearch.focus(); } }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#trackSelect")) {
        trackMenu.classList.remove("open");
        trackSelectBtn.setAttribute("aria-expanded", "false");
      }
    });
  }
  if (trackSearch) trackSearch.addEventListener("input", () => renderTrackMenu(trackSearch.value));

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
      // Same rule as the track menu: naming the category ("networking",
      // "programming") keeps the whole group.
      const groupHit = !!q && cat.toLowerCase().includes(q);
      const matches = list.filter((s) => !q || groupHit || s.toLowerCase().includes(q));
      if (!matches.length) return;
      const group = document.createElement("div");
      group.className = "track-group";
      group.innerHTML = `<div class="track-group-title">${esc(cat)}</div>`;
      matches.forEach((s) => {
        const row = document.createElement("label");
        row.className = "track-option";
        row.innerHTML = `<input type="checkbox" value="${esc(s)}" ${selectedSkills.has(s) ? "checked" : ""}> <span>${esc(s)}</span>`;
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
      c.innerHTML = `<span>${esc(s)}</span><button type="button" class="chip-x" aria-label="Remove ${esc(s)}">${ico("x", { size: 13 })}</button>`;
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
    const req = (el, msg) => {
      if (!el.value.trim()) {
        errors.push(msg);
        el.classList.add("invalid");
      } else el.classList.remove("invalid");
    };

    if (formState.submissionType === "student") {
      req(inputName, "Full Name is required.");
      req(inputGender, "Please select a gender.");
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
      // No icon field any more: a project's icon is derived from its
      // category (projIconHtml), so there is nothing here to ask for.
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
    // Escaped even though today's messages are all developer-written literals:
    // one of them already interpolates a caught error's `.message` (the save
    // handler's "Save failed" path), which is server text, and the next one
    // added won't come with a reminder.
    validationErrors.innerHTML = `<ul>${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`;
    validationErrors.classList.remove("hidden");
  }

  /* — Progress helpers — */
  const setProgress = (pct) => (progressBar.style.width = `${Math.min(pct, 100)}%`);
  function markStep(stepEl, statusEl, ok) {
    stepEl.classList.add(ok ? "step-done" : "step-error");
    statusEl.textContent = ok ? "✓" : "✕";
  }

  /* — Upload photo to R2 via serverless —
   * Returns the key the SERVER assigned. /api/upload no longer lets the caller
   * name the object it writes (that was how any signed-in account could
   * overwrite manifest.json or another student's photo), so the key isn't
   * knowable until the response lands and the record must store what comes
   * back — not the local guess we used to send. */
  async function uploadPhoto(file, kind) {
    setProgress(20);
    const fileBase64 = await fileToBase64(file);
    setProgress(35);
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ fileBase64, kind }),
    });
    let json;
    try {
      json = await res.json();
    } catch {
      throw new Error(`Upload server error (${res.status}). Check R2 env vars on Vercel.`);
    }
    if (!res.ok || !json.success) throw new Error(json?.error || `Upload error ${res.status}`);
    setProgress(65);
    return json.fileName;
  }

  /* — Project submissions are not a thing any more —
     A graduation project is created by an ADMIN, who also picks the team
     (content-plan.md §4.7); /api/admin/approve only resolves `type: "student"`
     submissions, so a project queued here could never be approved. The old
     body of this function still spoke RTDB (push/ref/set), which no longer
     exists in this module — i.e. it threw a ReferenceError instead of doing
     anything. Fail loudly and honestly instead. */
  async function submitToPending(data) {
    throw new Error(
      "Graduation projects are added by an admin, not submitted here. " +
        "Ask them to add it and you'll be able to edit it yourself."
    );
  }

  /* — Shape the form data into a /profiles/{uid} object — */
  function buildProfileObject(data) {
    return {
      uid: currentUser.uid,
      email: currentUser.email || "",
      name: data.name,
      // Whatever the SERVER settled on, never what was typed — it normalises
      // ("Ahmed Ali" → "ahmed-ali") and may hand out a different handle
      // entirely when the requested one is spoken for. An in-memory copy of
      // the request would show the student a handle they do not have.
      username: data.username || "",
      gender: data.gender,
      photo: data.photo || "",
      cover: data.cover || "",
      tracks: data.tracks || [],
      skills: data.skills || [],
      // Whatever the record already carries, or nothing — never a stamped
      // default. An unset colour is derived per-account at render time
      // (script.js avatarColor), which is what makes them differ at all.
      color: data.color || "",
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
   * Save the student's own profile — one call, whichever mode the site is in.
   *
   * All three of the old branches (write a `pending` doc, revise an existing
   * `pending` doc, updateDoc a live students/{id}) are now
   * /api/students/self-submit, which reads settings/site itself and decides
   * between the review queue and a live card. Two things came with the move:
   *
   *   • The decision is the server's. A client that picked the path would be
   *     claiming the right to publish itself, and its copy of the flag can be
   *     up to 30s stale (the GET is CDN-cached), so even an honest one could
   *     pick wrong.
   *   • A live self-edit now PUBLISHES. The direct updateDoc only marked the
   *     cohort dirty, so a student's own edit sat unseen until the cron —
   *     once a day on Vercel Hobby — while the admin's identical edit to the
   *     same card appeared at once.
   *
   * Returns { live, studentId, offerProject }. `offerProject` is true when
   * this save just produced a live card for someone who has no graduation
   * project yet and is allowed to pick one — the caller opens the chooser
   * once its own re-render has settled.
   */
  /* An API error that remembers WHICH field it is about, so the editor can put
   * the message under that input and focus it instead of dropping every
   * failure into one status line at the bottom of the form. */
  function saveError(json, status) {
    const err = new Error((json && json.error) || `Save failed (${status})`);
    if (json && json.field) err.field = json.field;
    return err;
  }

  async function saveStudentProfile(data) {
    if (!currentUser) throw new Error("You must sign in first.");

    // Admin adding OR editing someone else directly → routed server-side
    // (/api/admin/students/save) rather than a direct students/{id} write.
    // The direct write computed `slug` from the name with no uniqueness
    // check — two students sharing a name got the identical profile URL,
    // and findStudentById's slug lookup silently resolved to whichever one
    // it hit first — and stored the email exactly as typed, with no
    // normalization, which is what let an admin's casing typo silently break
    // that student's auto-claim on sign-in. The route fixes both and
    // publishes the cohort inline itself, so the client no longer needs its
    // own follow-up publishNowScope call.
    if ((adminAddMode || adminEditTarget) && isAdmin) {
      const res = await fetch("/api/admin/students/save", {
        method: "POST",
        headers: await apiAuthHeaders(),
        body: JSON.stringify({
          studentId: adminEditTarget ? adminEditTarget._key : undefined,
          name: data.name,
          username: data.username || "",
          gender: data.gender,
          classYear: data.classYear,
          department: data.department,
          tracks: data.tracks || [],
          photo: data.photo || "",
          cover: data.cover || "",
          skills: data.skills || [],
          social: {
            linkedin: data.linkedin || "",
            github: data.github || "",
            whatsapp: data.whatsapp || "",
            facebook: data.facebook || "",
          },
          email: data.email || (adminEditTarget && adminEditTarget.email) || "",
          ownerUid: data.ownerUid || (adminEditTarget && adminEditTarget.ownerUid) || "",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.success) throw saveError(json, res.status);
      // The server owns the handle it settled on — carry it back so the caller
      // renders the stored value rather than the requested one.
      if (json.student && json.student.username) data.username = json.student.username;
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: json.published });
      // Say which of the two actually happened. A saved-but-not-yet-published
      // card is fine; an admin staring at a yearbook that doesn't have it and
      // being told nothing is not.
      notify(json.published
        ? "Saved — it's on the yearbook now."
        : "Saved. It appears on the yearbook once the next publish runs.");
      return { live: true };
    }

    const uid = currentUser.uid;
    const hadCard = !!(myProfile && myProfile.status === "live");
    const base = buildProfileObject(data);
    const now = Date.now();

    const res = await fetch("/api/students/self-submit", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({
        name: data.name,
        username: data.username || "",
        // Sent even for an existing card, and ignored by the route in that
        // case — scope is admin-only once a record exists (firestore.rules
        // pins it, and the route applies the same list).
        gender: data.gender,
        department: data.department,
        classYear: data.classYear,
        tracks: data.tracks || [],
        skills: data.skills || [],
        social: base.social,
        photo: data.photo || "",
        cover: data.cover || "",
        color: data.color || "",
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) throw saveError(json, res.status);
    // Whatever handle the server settled on is the one that exists — a
    // requested handle that was taken comes back as a different one. `base`
    // was built from the REQUEST before the fetch, so it has to be corrected
    // here or the in-memory profile below shows a handle nobody owns.
    const savedHandle = (json.student && json.student.username) || json.username || "";
    if (savedHandle) {
      data.username = savedHandle;
      base.username = savedHandle;
    }

    if (json.live) {
      myProfile = {
        ...base,
        status: "live",
        uid,
        claimKey: json.studentId,
        createdAt: (myProfile && myProfile.createdAt) || now,
        updatedAt: now,
      };
      if (json.student) setMyProjectId(json.student);
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: !!json.published });
      // The chooser is only for someone who has just BECOME a live student and
      // has nowhere to put a project yet. An edit to an existing card, or a
      // student already on a team, gets nothing — they'd only have to dismiss
      // it every time they fixed a typo.
      const hasProject = !!(json.student && json.student.graduationProject && json.student.graduationProject.id)
        || !!window.__myProjectId;
      return {
        live: true,
        studentId: json.studentId,
        offerProject: !hadCard && !hasProject && !isAdmin && !!window.__autoApprove,
      };
    }

    // Queued for review. Keep an in-memory copy so the form and the profile
    // page reflect the submission immediately, even though nothing public was
    // written — `_pendingId` is what a later edit revises in place.
    myProfile = {
      ...base,
      status: "pending",
      uid,
      _pendingId: json.pendingId,
      createdAt: (myProfile && myProfile.createdAt) || now,
      updatedAt: now,
    };
    // Tell the admin a new profile is waiting (best-effort email).
    notifyAdmin({ type: "submission", name: data.name, kind: "student profile" });
    return { live: false };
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
    // content-plan.md §4.8: say what to do, not what went wrong.
    if (!cleanText(f.name)) return { ok: false, error: "Add your full name." };
    if (!(f.gender === "male" || f.gender === "female")) return { ok: false, error: "Pick the campus — Boys or Girls." };
    if (!f.department) return { ok: false, error: "Pick your department." };
    if (!isValidClassYear(year)) return { ok: false, error: "Class year should be four digits — 2026, not 26." };
    if (!(Array.isArray(f.tracks) && f.tracks.length)) return { ok: false, error: "Pick at least one track." };

    // Admin add/edit routes through the same editor: the record being written
    // is the TARGET student's (adminEditTarget or a brand-new card), never the
    // admin's own profile, and the email comes from the editor's Gmail field.
    const adminManaged = isAdmin && (adminAddMode || adminEditTarget);
    const base = adminManaged ? (adminEditTarget || {}) : (myProfile || {});
    const data = {
      type: "student",
      name: cleanText(f.name),
      // Passed through untouched — validation and normalisation are the
      // server's (lib/students/username.server.ts), and a second copy of those
      // rules here is a second thing to keep in sync. Falls back to the stored
      // handle so a save from a form WITHOUT the field (the submission form)
      // can't blank it.
      username: f.username != null ? String(f.username) : (base.username || ""),
      // Normalized (not just cleaned) for the admin-typed case — the
      // auto-claim match against a signed-in account's email is exact, so a
      // casing mismatch here would silently break that student's claim.
      email: adminManaged
        ? cleanText(f.email != null ? f.email : (base.email || "")).toLowerCase()
        : (base.email || currentUser.email || ""),
      gender: f.gender || base.gender || "",
      // Keep existing photo/cover unless the inline editor provided new paths.
      photo: f.photo != null ? f.photo : (base.photo || ""),
      cover: f.cover != null ? f.cover : (base.cover || ""),
      color: base.color || "",
      tracks: canonTracks(f.tracks),
      skills: Array.isArray(f.skills) ? f.skills : (base.skills || []),
      department: cleanText(f.department), // fixed id (deptSelOpts in script.js), not free text
      classYear: year,
      linkedin: (f.social && f.social.linkedin) || "",
      github: (f.social && f.social.github) || "",
      whatsapp: (f.social && f.social.whatsapp) || "",
      facebook: (f.social && f.social.facebook) || "",
    };
    // Admin edit must target the student's existing card (write in place) and
    // keep their account link intact. The card's own Firestore doc id (never
    // a name-derived key) is what /api/admin/students/save targets.
    if (adminManaged && adminEditTarget) {
      data.ownerUid = adminEditTarget.ownerUid || "";
    }
    try {
      const saved = await saveStudentProfile(data);
      const live = !!saved.live;
      if (adminManaged) {
        // Done with the target — release the flags so the admin's next save
        // (their own profile) can't land on this record.
        adminAddMode = false;
        adminEditTarget = null;
      } else {
        // Refresh the in-memory profile + the public site so the page
        // re-renders with the saved values immediately. `claimKey` is what a
        // later self-edit and the project chooser both address the card by,
        // so carry it across a spread that would otherwise drop it.
        myProfile = {
          ...(myProfile || {}),
          ...buildProfileObject(data),
          status: live ? "live" : "pending",
          ...(saved.studentId ? { claimKey: saved.studentId } : {}),
        };
      }
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
      return {
        ok: true,
        live,
        profile: adminManaged ? null : myProfile,
        studentId: saved.studentId || (myProfile && myProfile.claimKey) || "",
        // The caller opens the graduation-project chooser AFTER it has
        // re-rendered the saved profile, so the two don't fight over the
        // screen — see script.js's save handler.
        offerProject: !!saved.offerProject,
      };
    } catch (err) {
      // `field` lets the editor point at the input that was rejected instead
      // of dropping "That username is taken" into a status line the person has
      // already scrolled past.
      return { ok: false, error: err.message || "Save failed.", field: err.field || "" };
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
      // A NEW upload has no path yet: /api/upload derives the key from the
      // signed-in uid and returns it, so photoPath/coverPath are filled in
      // from the upload response further down rather than guessed here. Only
      // the "what am I replacing" bookkeeping can be settled at this point.
      if (formState.photoFile) {
        formState._replacedPhoto = (existing && existing.photo && !String(existing.photo).startsWith("http")) ? existing.photo : "";
      } else if (existing && existing.photo) {
        formState.photoPath = existing.photo;
      }
      // Cover photo: same deal — the key arrives with the upload response.
      if (formState.coverFile) {
        formState._replacedCover = (existing && existing.cover && !String(existing.cover).startsWith("http")) ? existing.cover : "";
      } else if (existing && existing.cover) {
        formState.coverPath = formState.coverPath || existing.cover;
      }
      data = {
        type: "student",
        name: cleanText(inputName.value),
        // Normalized here (not just trimmed) because this is admin-typed, free
        // text — the auto-claim match against a signed-in account's email is
        // exact, so a casing mismatch here would silently break that
        // student's claim with no error shown to anyone.
        email: ($("inputEmail") && (adminAddMode || adminEditTarget)) ? $("inputEmail").value.trim().toLowerCase() : (existing && existing.email) || "",
        gender: $("inputGender").value,
        photo: formState.photoPath,
        cover: formState.coverPath || "",
        // Canonicalise tracks against the known pool so case/space variants merge.
        tracks: canonTracks(getSelectedTracks()),
        skills: getSelectedSkills(),
        // Preserve an existing colour; never invent one (see formState).
        color: (existing && existing.color) || "",
        // No canonValue/knownValues here: department is now a fixed id from
        // fillDepartmentSelect (window.DEPARTMENTS_MAP), not free text.
        department: readSelectWithOther("inputDepartment"),
        classYear: cleanText(readSelectWithOther("inputClassYear")),
        linkedin: $("inputLinkedin").value.trim(),
        github: $("inputGithub").value.trim(),
        whatsapp: $("inputWhatsapp").value.trim(),
        facebook: $("inputFacebook").value.trim(),
      };
      // Admin editing someone else's record: keep their ownerUid so the
      // sign-in link survives (the record's own Firestore doc id — never a
      // name-derived key — is what /api/admin/students/save targets).
      if (adminEditTarget) {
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
        team,
        department: readSelectWithOther("pjDepartment"), // fixed id, not free text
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
      // The server names the object, so the key it returns is what the record
      // has to carry — `data` was assembled before the upload ran, so both it
      // and formState are updated here.
      if (formState.submissionType === "student" && formState.photoFile) {
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Compressing…";
        const compressed = await compressImage(formState.photoFile);
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Uploading…";
        formState.photoPath = await uploadPhoto(compressed, "photo");
        data.photo = formState.photoPath;
      }
      if (formState.submissionType === "student" && formState.coverFile) {
        btnGenerate.querySelector(".btn-label").textContent = "⏳ Uploading cover…";
        // Covers are wide banners — keep more width than the square avatar.
        const compressedCover = await compressImage(formState.coverFile, 1600, 0.82);
        formState.coverPath = await uploadPhoto(compressedCover, "cover");
        data.cover = formState.coverPath;
      }
      markStep($("step-photo"), stepPhotoStatus, true);

      // B — Save. Students = profile (create→pending / edit→live-direct);
      //         Projects = pending queue (admin approves).
      btnGenerate.querySelector(".btn-label").textContent = "⏳ Saving…";
      let savedLive = false;
      let offerProject = false;
      if (data.type === "student") {
        const saved = await saveStudentProfile(data);
        savedLive = !!saved.live;
        offerProject = !!saved.offerProject;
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
      // Auto-approve just put a brand-new card on the yearbook. The one thing
      // still missing from it is the graduation project, and this is the
      // moment they're thinking about it — ask now rather than hoping they
      // find the tab later.
      if (offerProject) setTimeout(() => openGpChooser(), 700);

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
      showValidation([`Save failed: ${err.message}`]);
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
  // Same themed dropdown as the track/skill pickers on this form, so campus,
  // department, class year and category all open the same way.
  enhanceSelectsIn($("mode-submit"));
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
async function uploadProfileImage(file, { cover = false } = {}) {
  const compressed = cover
    ? await compressImage(file, 1600, 0.82)   // wide banner
    : await compressImage(file, 800, 0.8);    // square-ish avatar
  const fileBase64 = await fileToBase64(compressed);
  const res = await fetch("/api/upload", {
    method: "POST",
    headers: await apiAuthHeaders(),
    body: JSON.stringify({ fileBase64, kind: cover ? "cover" : "photo" }),
  });
  let json; try { json = await res.json(); } catch { throw new Error(`Upload server error (${res.status}).`); }
  if (!res.ok || !json.success) throw new Error(json?.error || `Upload error ${res.status}`);
  // The key is the server's to choose (see app/api/upload/route.ts) — return
  // what it actually wrote, not what the caller hoped for.
  return json.fileName;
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

// window.profileImagePath used to build the R2 key here, from the student's
// first name plus a timestamp. It is gone because the key is no longer the
// client's to choose — /api/upload derives it from the verified uid and
// returns it, which is what closed the "any signed-in account can overwrite
// any object in the bucket" hole. Callers read the key off the response.

/* ════════════════════════════════════════════
   § 4 — ADMIN APPROVALS
════════════════════════════════════════════ */

// Project documents waiting on the admin. Read straight from /projects rather
// than from window.GRADUATION_PROJECTS: that cache is hydrated for the public
// grid and can be minutes old, and this is the one screen where acting on a
// stale status means publishing something twice or approving a rejected file.
async function loadDocQueue() {
  if (!isAdmin || !window.Thesis) return;
  const host = $("thesisQueue");
  if (!host) return;
  try {
    const snap = await getDocs(collection(db, "projects"));
    const projects = snap.docs.map((d) => ({ ...d.data(), _key: d.id }));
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
    // Unlike the old RTDB /pending (removed on approve/reject), the new
    // schema's pending docs stay forever with status flipped — only show
    // the ones still actually awaiting a decision.
    const snap = await getDocs(query(collection(db, "pending"), where("status", "==", "pending")));
    pendingCache = {};
    snap.docs.forEach((d) => { pendingCache[d.id] = d.data(); });
    renderPending();
  } catch (err) {
    console.error("Load pending failed:", err);
    list.innerHTML = `<p class="pending-loading">Failed to load: ${esc(err.message)}</p>`;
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
      // The submission type lives on the pending ENTRY (lib/schema.ts Pending),
      // not inside `payload` — saveStudentProfile writes an explicit payload
      // subset with no `type` in it. Reading only `payload.type` made every
      // student submission render as a "🚀 Project" card, so the admin reviewed
      // people with the wrong template: no photo, no department, no tracks and
      // no "View full profile" button. Fall back to the payload's copy for the
      // RTDB-era docs the migration carried over.
      const kind = e.type || d.type || "student";
      const submitter = `${esc(e.submittedByName || "—")} <span class="pc-email">${esc(e.submittedByEmail || "")}</span>`;
      let body = "";
      if (kind === "student") {
        const photo = d.photo ? `${R2_BASE}/${esc(d.photo)}` : "";
        const trackList = d.tracks || d.track || [];
        const tracks = trackList.map((t) => `<span class="chip">${esc(t)}</span>`).join("");
        // The payload stores links under `social` (lib/schema.ts SocialLinks) —
        // reading only the flat keys meant the review card showed no contact
        // links at all for anything submitted since the rewrite. The flat
        // fallback is for RTDB-era docs the migration carried over.
        const soc = d.social || {};
        const socials = ["linkedin", "github", "whatsapp", "facebook", "instagram"]
          .map((k) => [k, soc[k] || d[k]])
          .filter(([, v]) => v)
          .map(([k, v]) => `<a href="${esc(v)}" target="_blank" rel="noopener">${k}</a>`)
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
          ? `<div class="student-photo-wrap"><img class="student-photo" src="${photo}" alt="" data-fallback="hide"></div>`
          : `<div class="student-photo-wrap"><div class="student-avatar" style="background:${esc(d.color || "var(--gradient-2)")}">${esc(ini)}</div></div>`;
        const previewTracks = trackList.map((t) => `<span class="student-track">${esc(t)}</span>`).join("");
        const cardPreview = `
          <div class="pc-preview">
            <div class="pc-preview-label">Yearbook card preview</div>
            <div class="student-card pc-card-sample">
              ${avatar}
              <p class="student-name">${esc(d.name || "")}</p>
              <p class="student-uni">${esc(deptName(d.department) || "Al-Azhar University")}</p>
              ${previewTracks ? `<div class="student-track-container">${previewTracks}</div>` : ""}
            </div>
          </div>`;
        body = `
          <div class="pc-student">
            ${photo ? `<img class="pc-photo" src="${photo}" alt="" data-fallback="hide">` : ""}
            <div class="pc-fields">
              <div class="pc-name">${esc(d.name)}</div>
              <div class="pc-meta">${esc([
                d.gender === "female" ? "Girls" : d.gender === "male" ? "Boys" : "",
                deptShort(d.department),
                d.classYear ? "Class of " + d.classYear : "",
              ].filter(Boolean).join(" · "))}</div>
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
            <div class="pc-name">${projIconHtml(d.category, "pc-icon")} ${esc(d.name || d.category)}</div>
            <div class="pc-meta">${esc(d.category)}${d.name ? ` · /project/${projectKeyFromName(d.name)}` : ""}</div>
            <div class="chip-container">${team}</div>
          </div>`;
      }
      return `
        <div class="pending-card" data-id="${id}">
          <div class="pc-head">
            <span class="pc-type pc-type-${esc(kind)}">${kind === "student" ? `${ico("user", { size: 13 })} Student` : `${ico("cap", { size: 13 })} Project`}</span>
            <span class="pc-by">by ${submitter}</span>
          </div>
          ${body}
          <div class="pc-actions">
            ${kind === "student" ? `<button class="pc-btn pc-view" data-act="view" data-id="${id}">${ico("eye", { size: 14 })} View full profile</button>` : ""}
            <button class="pc-btn pc-approve" data-act="approve" data-id="${id}">${ico("check", { size: 14 })} Approve</button>
            <button class="pc-btn pc-reject" data-act="reject" data-id="${id}">${ico("x", { size: 14 })} Reject</button>
          </div>
        </div>`;
    })
    .join("");

  // Fold overflowing track badges into "+N more" exactly like the live card
  // (script.js) — the preview is only useful if it clips the same way.
  if (typeof window.packCardTracks === "function") {
    list.querySelectorAll(".pc-card-sample").forEach((c) => window.packCardTracks(c));
  }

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
// Problems the admin should see BEFORE approving — these are exactly the
// conditions /api/admin/approve now rejects, so surfacing them here keeps a
// pointless round-trip (and a confusing error toast) off the happy path.
// University/faculty aren't fields any more (Faculty-scope-spec.md §1), so
// their absence is not a problem to report.
function pendingMetaIssues(d) {
  const out = [];
  if (!d) return out;
  if (d.gender !== "male" && d.gender !== "female") out.push("No campus");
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
  if (!entry || !entry.payload) return;
  if ((entry.type || entry.payload.type || "student") !== "student") return;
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
    email: d.email || entry.submittedByEmail || "",
    // Same shape mismatch as the review card above: `social` is where the
    // links actually live, the flat keys are the RTDB-era spelling.
    social: Object.assign(
      { linkedin: d.linkedin || "", github: d.github || "", whatsapp: d.whatsapp || "", facebook: d.facebook || "" },
      d.social || {}
    ),
    _preview: true,
  };
  if (typeof window.openFullProfile === "function") {
    window.openFullProfile(student, { returnMode: "admin" });
  }
}

// The new backend's approve route always creates a BRAND NEW students/{id}
// doc keyed by the pending doc's own id (app/api/admin/approve/route.ts) —
// it doesn't search for an existing unclaimed card by name/email the way the
// old RTDB approve() did. That's fine: the common case (a matching Gmail) is
// already handled at sign-in by the auto-claim in onAuthStateChanged; this
// button just has to trigger the already-built, already-tested server logic
// (photo copy-from-staging, profiles pointer, mark-dirty) correctly.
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
    const res = await fetch("/api/admin/approve", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ pendingId: id }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Approve failed (${res.status})`);
    delete pendingCache[id];
    renderPending();

    // /api/admin/approve writes the student and marks their cohort dirty, but
    // the public grid reads R2 shards — it does not change until a publisher
    // run rebuilds them, and on Vercel Hobby the cron is once a DAY. Approving
    // therefore used to do nothing visible: the admin approved someone, looked
    // at the yearbook, and the person was not there. (One card sat approved-
    // but-unpublished for hours that way.) Telling them to go press "Publish
    // now" was not a fix — every OTHER admin action here (add a student,
    // delete a student, save a project) already publishes its own cohort
    // inline, and approval is the one people actually use.
    const p = entry.payload;
    const scope = { gender: p.gender, classYear: p.classYear, department: p.department };
    const published = await publishNowScope(scope);
    notify(published
      ? "Approved — they're on the yearbook now."
      : "Approved. They appear on the yearbook once the next publish runs.");
    // Refresh the live site data so the new record shows immediately. Past the
    // manifest cache only when the shard really was rebuilt.
    if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: published });
  } catch (err) {
    console.error("Approve failed:", err);
    notify("Approve failed: " + err.message);
    btn.disabled = false;
    btn.innerHTML = `${ico("check", { size: 14 })} Approve`;
  }
}

async function reject(id, btn) {
  // The new backend marks the pending doc rejected rather than deleting it
  // (app/api/admin/reject/route.ts) — an audit trail of what was turned down.
  if (!confirm("Reject this submission?")) return;
  btn.disabled = true;
  try {
    const res = await fetch("/api/admin/reject", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ pendingId: id }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Reject failed (${res.status})`);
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
    // students/{id} is keyed by the real Firestore doc id, captured as `_key`
    // by the shard/enrichment path — never the name or the uid.
    const studentId = student._key;

    // One server call, not three client writes.
    //
    // This used to delete profiles/{ownerUid} and students/{id} from here and
    // republish. It could not do the part that actually matters: taking the
    // person off the graduation project teams they were on. That left a dead
    // studentId in the project's `team`, so the public card drew a member with
    // no photo and a profile link to nowhere — and it BROKE the project for
    // its own team, because the next save batched an update() onto a card that
    // no longer existed and Firestore failed the batch.
    //
    // /api/admin/students/delete does all of it against the stored documents,
    // reassigns the leadership if the deleted student held it, writes an audit
    // entry per project, and republishes every cohort it touched — including a
    // project filed in a different one.
    const res = await fetch("/api/admin/students/delete", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ studentId }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Delete failed (${res.status})`);

    // A team the delete emptied is a project only an admin can open again —
    // say so now rather than letting it be discovered later.
    if (json.emptiedProjects && json.emptiedProjects.length) {
      notify(`"${json.emptiedProjects.join('", "')}" now has no team members left.`);
    }
    // The route publishes every affected cohort itself, so the refetch must
    // bypass the manifest's 60s browser cache.
    if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: true });
  } catch (err) {
    console.error("Delete failed:", err);
    notify("Delete failed: " + err.message);
  }
}
window.adminDeleteStudent = adminDeleteStudent;

/*
 * Admin-only: remove a graduation project, via the server.
 *
 * This used to delete the document straight from here, with the audit entry
 * written from the browser too. It worked, and it was unrecoverable: the
 * client held the only copy of the record, so the instant deleteDoc() resolved
 * there was nothing left to restore from — the same click, whether it came
 * from the owner or from someone who had got into an admin session.
 *
 * /api/admin/projects/delete copies the project into the trash first, rate
 * limits how fast deletions can happen at all, and emails the admin that one
 * occurred. firestore.rules now deny client deletes on /projects outright
 * (`allow delete: if false`), so this route is the ONLY way a project can be
 * removed — a deleteDoc() from here would simply be rejected.
 *
 * Uploaded documents (book/proposal on Zenodo or the Internet Archive) are NOT
 * withdrawn — those are published, citable deposits with their own lifecycle.
 * Only the site's record of the project goes away.
 */
async function adminDeleteProject(project) {
  if (!isAdmin || !project) return false;
  const key = project._key;
  if (!key) return false;
  if (!confirm(`Delete the project "${project.name || key}"?\n\nIt can be restored for 60 days.`)) return false;
  try {
    // The route resolves the cohort from the STORED document and republishes
    // it, so nothing here has to guess the scope off an R2-rendered card.
    const res = await fetch("/api/admin/projects/delete", {
      method: "POST",
      headers: await apiAuthHeaders(),
      body: JSON.stringify({ projectId: key }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Delete failed (${res.status})`);

    if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: true });
    notify("Project deleted. It stays recoverable for 60 days.");
    return true;
  } catch (err) {
    console.error("Project delete failed:", err);
    notify("Delete failed: " + err.message);
    return false;
  }
}
window.adminDeleteProject = adminDeleteProject;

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
        <h3>Edit a graduation project</h3>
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
        ${projIconHtml(p.category, "admin-picker-av")}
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


/* ════════════════════════════════════════════
   § 6b — GRADUATION-PROJECT SELF SERVICE

   Only reachable while settings/site.autoApprove is on. With it off, a
   graduation project is the admin's to create and this whole section stays
   dark — /api/projects/create and /api/projects/[id]/join both answer 403,
   and nothing below is ever drawn.

   The shape of it comes from what actually goes wrong when four people
   graduate together: the first one adds the project, and the other three
   have no idea it exists. So "join the one that's already there" is the
   FIRST option, not a fallback — and even the create form keeps watching the
   name field for a project that already matches, because the person who
   missed it in the search is exactly the person about to type its name.
════════════════════════════════════════════ */

const CAMPUS_WORD = { male: "Boys", female: "Girls" };

/** The cohort a self-service action is scoped to. `rec` is the student's own
 *  record in any of the shapes this site passes around — the signed-in user's
 *  myProfile (`claimKey`), a shard card (`_key`), or an enriched one (`id`). */
function selfCohort(rec) {
  const r = rec || myProfile || {};
  return {
    studentId: r._key || r.claimKey || r.id || "",
    name: r.name || "",
    gender: r.gender || "",
    department: r.department || "",
    classYear: String(r.classYear || ""),
  };
}

function cohortIsComplete(c) {
  return !!(c && c.studentId && c.gender && c.department && c.classYear);
}

function cohortLabel(c) {
  const s = c || {};
  // Each part drops out on its own when absent — a half-known cohort must read
  // as a shorter label, never as "class of undefined".
  return [CAMPUS_WORD[s.gender] || s.gender, deptName(s.department) || s.department, s.classYear ? `class of ${s.classYear}` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** Every published project in this exact cohort — the only ones a student may
 *  join (Faculty-scope-spec.md §5; /api/projects/[id]/join re-checks it). */
function cohortProjects(c) {
  const all = Array.isArray(window.GRADUATION_PROJECTS) ? window.GRADUATION_PROJECTS : [];
  return all.filter((p) =>
    p &&
    p.gender === c.gender &&
    String(p.department || "") === String(c.department) &&
    String(p.classYear || "") === String(c.classYear)
  );
}

function projectTeamOf(p) {
  return Array.isArray(p.team) ? p.team : Object.values((p && p.team) || {});
}

/* ── Name matching ───────────────────────────────────────────────────────
 *
 * Two people naming the same project rarely type the same string: "Smart
 * Irrigation System" vs "smart irrigation using IoT". A plain substring test
 * misses both directions of that, which is precisely the near-miss this is
 * here to catch, so the comparison is token-based and ignores the words that
 * carry no information in a project title.
 *
 * Unicode-aware (\p{L}) rather than [a-z0-9]: half these titles are Arabic,
 * and stripping non-ASCII would reduce them to the empty string — every
 * Arabic-named project would then look identical to every other. */
const NAME_STOPWORDS = new Set([
  "a", "an", "the", "of", "for", "and", "with", "using", "based", "via", "on", "in", "to",
  "system", "project", "graduation", "design", "smart", "new",
  "نظام", "مشروع", "تخرج", "باستخدام", "على", "في", "من",
]);

function normProjectName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "") // Arabic tashkeel + tatweel
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function nameTokens(s) {
  return normProjectName(s).split(" ").filter((w) => w.length > 1 && !NAME_STOPWORDS.has(w));
}

/** 0 → nothing alike, 1 → the same name. Threshold for "warn about this" is
 *  0.5, chosen so two shared meaningful words out of three or four match. */
function nameSimilarity(a, b) {
  const na = normProjectName(a);
  const nb = normProjectName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.9;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  let hits = 0;
  ta.forEach((t) => {
    if (tb.some((x) => x === t || x.startsWith(t) || t.startsWith(x))) hits++;
  });
  return hits / Math.max(ta.length, tb.length);
}

/** Cohort projects whose name looks like `typed`, best first, same category
 *  promoted. Returns [] below three characters — one letter matches half the
 *  yearbook and the suggestion strip would just flicker. */
function similarCohortProjects(typed, c, { category = "", limit = 4 } = {}) {
  const q = String(typed || "").trim();
  if (normProjectName(q).length < 3) return [];
  return cohortProjects(c)
    .map((p) => ({ p, score: nameSimilarity(q, p.name) }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => {
      const catA = category && dedupeKey(a.p.category || "") === dedupeKey(category) ? 1 : 0;
      const catB = category && dedupeKey(b.p.category || "") === dedupeKey(category) ? 1 : 0;
      return catB - catA || b.score - a.score;
    })
    .slice(0, limit)
    .map((x) => x.p);
}

/** One project row, shared by the join list and the duplicate-name strip. */
function gpProjectRowHtml(p, idx) {
  const team = projectTeamOf(p);
  const leader = team.find((m) => m.leader) || team[0] || {};
  const others = team.length > 1 ? ` +${team.length - 1}` : "";
  const meta = [p.category, leader.name ? `${leader.name}${others}` : `${team.length} member${team.length === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" · ");
  return `<button type="button" class="admin-picker-row gp-row" data-i="${idx}">
    ${projIconHtml(p.category, "admin-picker-av gp-row-av")}
    <span class="admin-picker-meta">
      <span class="admin-picker-name">${esc(p.name || "Untitled project")}</span>
      <span class="admin-picker-dept">${esc(meta)}</span>
    </span>
  </button>`;
}

/**
 * Add the signed-in student to an existing project. The request carries the
 * project id and nothing else — who is joining comes from the verified token
 * server-side, so there is no field here to get wrong or to forge.
 */
async function joinProject(projectId) {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/join`, {
    method: "POST",
    headers: await apiAuthHeaders(),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || !json.success) {
    throw new Error((json && json.error) || `Couldn't join the project (${res.status})`);
  }
  window.__myProjectId = projectId;
  // `fresh` when the route republished the cohort inline: the manifest is
  // cached for 60s, so without it the refetch would hand back the pre-join
  // shard — the exact one that doesn't list this student yet.
  if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: !!json.published });
  return json;
}
window.joinProject = joinProject;

/**
 * The fork in the road, shown once a student has a live card and no project:
 * join the one their team already added, or start a new one.
 *
 * Opened from two places — straight after a first registration (the moment
 * they are already thinking about it) and from the profile's own project tab
 * (for everyone who skipped it then).
 */
function openGpChooser(opts = {}) {
  if (!currentUser) return;
  if (!window.__autoApprove) return; // projects are the admin's while the queue is on
  const c = selfCohort(opts.student);
  if (!cohortIsComplete(c)) return;

  let overlay = document.getElementById("gpChooser");
  if (overlay) overlay.remove();
  overlay = document.createElement("div");
  overlay.id = "gpChooser";
  overlay.className = "admin-picker-overlay";
  overlay.innerHTML = `
    <div class="admin-picker glass-panel gp-chooser" role="dialog" aria-modal="true" aria-label="Add your graduation project">
      <div class="admin-picker-head">
        <h3>Your graduation project</h3>
        <button type="button" class="admin-picker-close" aria-label="Close">&times;</button>
      </div>
      <div class="gp-body">
        <p class="gp-scope">${esc(cohortLabel(c))}</p>
        <div class="gp-modes">
          <button type="button" class="gp-mode" data-mode="join">
            <span class="gp-mode-icon">${ico("users", { size: 26 })}</span>
            <span class="gp-mode-title">Add me to an existing project</span>
            <span class="gp-mode-sub">Someone on your team already added it.</span>
          </button>
          <button type="button" class="gp-mode" data-mode="create">
            <span class="gp-mode-icon">${ico("sparkle", { size: 26 })}</span>
            <span class="gp-mode-title">Create a new project</span>
            <span class="gp-mode-sub">Nobody has added it yet — you're first.</span>
          </button>
        </div>
        <div class="gp-join" hidden>
          <input type="search" class="field-input gp-search" placeholder="Search your cohort's projects…" autocomplete="off" />
          <div class="gp-results admin-picker-list"></div>
        </div>
      </div>
      <div class="gp-actions" hidden>
        <button type="button" class="btn-secondary gp-back">Back</button>
        <button type="button" class="btn-primary gp-confirm" disabled>Add me to this project</button>
      </div>
      <p class="gp-status" hidden></p>
    </div>`;
  document.body.appendChild(overlay);

  const modesEl = overlay.querySelector(".gp-modes");
  const joinEl = overlay.querySelector(".gp-join");
  const searchEl = overlay.querySelector(".gp-search");
  const resultsEl = overlay.querySelector(".gp-results");
  const actionsEl = overlay.querySelector(".gp-actions");
  const confirmEl = overlay.querySelector(".gp-confirm");
  const statusEl = overlay.querySelector(".gp-status");

  let rows = [];
  let picked = null;

  const setStatus = (msg, isError) => {
    statusEl.hidden = !msg;
    statusEl.textContent = msg || "";
    statusEl.className = "gp-status" + (isError ? " is-error" : "");
  };

  // Back-button support, same contract as the project editor: opening pushes
  // an entry so the phone's Back closes the dialog instead of leaving the site.
  //
  // `keepEntry` is for the hand-off to the project editor. Stepping the entry
  // off here and letting the editor push its own does NOT work: history.back()
  // is queued, the editor's synchronous pushState lands first, and the queued
  // pop then closes the editor the instant it opened. So the entry is left
  // standing, relabelled, and the editor adopts it (opts.historyOwned).
  let _closed = false;
  history.pushState({ gpChooser: true }, "", location.href);
  const onPop = () => close(true);
  window.addEventListener("popstate", onPop);
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  function close(fromPop = false, keepEntry = false) {
    if (_closed) return;
    _closed = true;
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("keydown", onKey);
    overlay.remove();
    if (!fromPop && !keepEntry && history.state && history.state.gpChooser) history.back();
  }

  const renderResults = (q = "") => {
    const all = cohortProjects(c);
    const nq = normProjectName(q);
    rows = nq
      ? all
          .map((p) => ({ p, score: Math.max(nameSimilarity(q, p.name), normProjectName(p.name).includes(nq) ? 0.8 : 0) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((x) => x.p)
      : all;
    picked = null;
    confirmEl.disabled = true;
    confirmEl.textContent = "Add me to this project";
    resultsEl.innerHTML =
      rows.map(gpProjectRowHtml).join("") ||
      `<p class="admin-picker-empty">${
        !all.length
          ? "No project has been added for your cohort yet — create the first one."
          : `Nothing matches “${esc(String(q).trim())}”. If it isn't here, create it.`
      }</p>`;
    resultsEl.querySelectorAll(".gp-row").forEach((btn) => {
      btn.addEventListener("click", () => {
        resultsEl.querySelectorAll(".gp-row").forEach((b) => b.classList.remove("is-picked"));
        btn.classList.add("is-picked");
        picked = rows[+btn.dataset.i];
        confirmEl.disabled = false;
        confirmEl.textContent = `Add me to “${picked.name || "this project"}”`;
        setStatus("");
      });
    });
  };

  overlay.querySelectorAll(".gp-mode").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.mode === "create") {
        // Hand the pushed history entry over to the editor (see close()).
        try { history.replaceState({ projectEditor: true }, "", location.href); } catch (_) {}
        close(false, true);
        openProjectEditor(
          {
            gender: c.gender,
            department: c.department,
            classYear: c.classYear,
            team: [{ name: c.name, leader: true, studentId: c.studentId, uid: currentUser.uid }],
          },
          { isNew: true, selfServe: true, cohort: c, historyOwned: true }
        );
        return;
      }
      modesEl.hidden = true;
      joinEl.hidden = false;
      actionsEl.hidden = false;
      renderResults("");
      setTimeout(() => searchEl.focus(), 50);
    });
  });

  overlay.querySelector(".gp-back").addEventListener("click", () => {
    modesEl.hidden = false;
    joinEl.hidden = true;
    actionsEl.hidden = true;
    setStatus("");
  });

  searchEl.addEventListener("input", () => renderResults(searchEl.value));

  confirmEl.addEventListener("click", async () => {
    if (!picked) return;
    confirmEl.disabled = true;
    setStatus("Adding you to the team…");
    try {
      await joinProject(picked._key || picked.id);
      setStatus("Done — you're on the team ✓");
      notify(`You're on “${picked.name}”. You can edit it from your profile.`);
      setTimeout(() => {
        close();
        // Redraw whatever is already on screen: the profile that sent us here
        // was rendered before this membership existed.
        if (typeof window.refreshOpenProfileAuth === "function") window.refreshOpenProfileAuth();
        if (typeof window.refreshOpenProjectAuth === "function") window.refreshOpenProjectAuth();
      }, 700);
    } catch (e) {
      confirmEl.disabled = false;
      setStatus(e.message || "Couldn't join the project.", true);
    }
  });

  overlay.querySelector(".admin-picker-close").addEventListener("click", () => close());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });

  // The list is drawn from the shards this tab loaded, which may predate a
  // teammate's project by minutes. Refresh in the background and redraw if
  // the join view is open by the time it lands.
  if (typeof window.fetchFirebaseData === "function") {
    Promise.resolve(window.fetchFirebaseData({ fresh: true })).then(() => {
      if (!_closed && !joinEl.hidden) renderResults(searchEl.value);
    }).catch(() => {});
  }
}
window.openGpChooser = openGpChooser;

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
  // Who may create a project at all:
  //   • the admin, always;
  //   • a student, only through the self-service flow and only while
  //     settings/site.autoApprove is on — /api/projects/create re-checks both,
  //     so this is about not drawing a form whose save would 403.
  // Editing is unchanged: members edit the projects they are already on.
  const selfServe = !!opts.selfServe && !isAdmin;
  if (isNew && !isAdmin && !(opts.selfServe && window.__autoApprove)) return;
  project = project || {};
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  // Working copy of the team. Each member carries the explicit yearbook links
  // captured when they were picked — `key` (the /students card key) and `uid`
  // (their account) — so membership never falls back to a name match.
  // `key` here is the students/{id} link. Firestore + the R2 shard cards call
  // that field `studentId`; only RTDB-era records called it `key`. Reading just
  // `key` silently emptied the roster on every save ("Every team member must be
  // linked to a yearbook card"), so read both.
  let team = (Array.isArray(project.team) ? project.team : Object.values(project.team || {}))
    .map((m) => ({ name: m.name, leader: !!m.leader, key: m.studentId || m.key || "", uid: m.uid || "" }));

  // Campus / department / class year are the admin's alone — on an edit as
  // much as on a create, because /api/projects/[id]/update only applies those
  // three for an admin caller and silently drops them from anyone else. Three
  // live selects the server ignores are worse than none, so a locked scope is
  // STATED instead of asked for. The selects stay in the DOM, hidden: they are
  // still what the save reads.
  const scopeLocked = selfServe || !isAdmin;
  // One source for that fact. The stated label used to come from opts.cohort
  // while the hidden selects came from `project`, so a caller that set one and
  // not the other got a form promising a cohort it would then refuse to save
  // ("Pick the campus"). Fold the fallback into `project` up front and let
  // everything downstream — label, selects, save — read the same fields.
  if (scopeLocked) {
    const fb = (isNew ? (opts.cohort || selfCohort() || {}) : {});
    project = Object.assign({}, project, {
      gender: project.gender || fb.gender || "",
      department: project.department || fb.department || "",
      classYear: project.classYear || fb.classYear || "",
    });
  }
  const lockedCohort = {
    gender: project.gender, department: project.department, classYear: project.classYear,
  };

  // Defaults for the hierarchy fields — everyone here is Al-Azhar Engineering,
  // but department and class year are never assumed: a blank value leaves the
  // select on its "Select…" placeholder so a new project across ANY department
  // has to be picked explicitly, not silently defaulted to one.
  const dDep = project.department || "";
  const dYear = project.classYear || "";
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
    // The full faculty catalogue, so a project from any department can be
    // tagged without someone re-typing a track that already has a canonical
    // spelling three metres away in the profile picker.
    (window.TRACK_POOL || []).forEach((t) => set.add(t));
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
        <h3>${isNew ? "Add Graduation Project" : "Edit Graduation Project"}</h3>
        <button type="button" class="admin-picker-close" aria-label="Close">&times;</button>
      </div>
      <div class="proj-editor-body">
        <label class="field-label">Project name</label>
        <input type="text" class="field-input pe-name" value="${esc(project.name || project.title || "")}" placeholder="e.g. Autonomous Delivery Robot" />
        <!-- Live duplicate check on the name (isNew only). The person most
             likely to create a second copy of a project is the one who just
             failed to find the first in the search — so the name field keeps
             looking on their behalf while they type. -->
        <div class="pe-similar" hidden></div>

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
            <div class="track-menu-search">
              <input type="text" class="track-other-input pe-track-search" placeholder="Search tracks…" />
            </div>
            <div class="track-menu-other">
              <input type="text" class="track-other-input pe-track-other" placeholder="Add another track…" />
              <button type="button" class="track-other-add pe-track-other-add">Add</button>
            </div>
          </div>
        </div>
        <div class="pe-tracks-selected"></div>

        <label class="field-label">Description <span class="field-hint" style="display:inline; margin-left:5px;">(Markdown supported)</span></label>
        <textarea class="field-input pe-desc" rows="6" placeholder="What does the project do?&#10;&#10;Supports **bold**, *italic*, # headings, - lists, \`code\`, and [links](url)">${esc(project.description || "")}</textarea>
        <p class="field-hint">You can use Markdown: <code>**bold**</code>, <code>*italic*</code>, <code># heading</code>, <code>- list</code>, <code>\`code\`</code>, <code>[text](url)</code></p>

        <!-- The project's own scope. University and Faculty are gone
             (Faculty-scope-spec.md §1: the university is a constant and the
             faculty is derived from the campus). These three fields are not
             decoration — they are what the member picker below filters
             against (§5), and what buckets the project's R2 shard. -->
        <!-- A self-service project inherits its creator's cohort and cannot be
             filed anywhere else (/api/projects/create overwrites these three
             from the caller's own card whatever the request says), so the
             student is shown the scope instead of being asked for it. The
             selects stay in the DOM, hidden: they are what the save reads. -->
        ${scopeLocked ? `<p class="pe-scope-fixed">This project is filed under ${isNew ? "your cohort" : "the cohort"} — <strong>${esc(cohortLabel(lockedCohort))}</strong>.${isAdmin ? "" : " Only an admin can move it."}</p>` : ""}
        <div class="pe-grid pe-grid-scope"${scopeLocked ? " hidden" : ""}>
          <div>
            <label class="field-label">Campus <span class="required" aria-hidden="true">*</span></label>
            <select id="peGenderSel" class="field-input pe-gender">
              <option value="" disabled ${project.gender ? "" : "selected"}>Select…</option>
              <option value="male" ${project.gender === "male" ? "selected" : ""}>Boys</option>
              <option value="female" ${project.gender === "female" ? "selected" : ""}>Girls</option>
            </select>
          </div>
          <div>
            <label class="field-label">Department <span class="required" aria-hidden="true">*</span></label>
            <select id="peDepartmentSel" class="field-input pe-department"></select>
          </div>
          <div>
            <label class="field-label">Class year <span class="required" aria-hidden="true">*</span></label>
            <select id="peClassYearSel" class="field-input pe-classyear" data-other="peClassYearOther"></select>
            <input type="text" id="peClassYearOther" class="field-input hidden" style="margin-top:0.5rem;" placeholder="4-digit year" inputmode="numeric" maxlength="4" />
          </div>
        </div>

        <label class="field-label">Supervisor</label>
        <input type="text" class="field-input pe-supervisor" value="${esc(project.supervisor || "")}" placeholder="e.g. Dr. Ahmed Mohamed" />

        <!-- Project links. One row was the whole field until teams that split
             their work across repositories (app / backend / hardware) had
             nowhere to put the second one — and once there were several rows,
             what went in them stopped being only code: the demo video, the
             dataset, the deployed site, the poster in Drive. The card draws an
             icon per link from its host (LINK_KINDS in script.js), so the
             field is no longer described as a repository field.
             The name beside each link is what the card shows in place of the
             default, and it stays OPTIONAL. -->
        <label class="field-label">Project links</label>
        <p class="field-hint">Code, a demo video, a dataset, the live site — anything that belongs to the project.</p>
        <div class="pe-repos"></div>
        <button type="button" class="pe-repo-add">${ico("plus", { size: 16 })} Add another link</button>

        ${window.Thesis ? window.Thesis.nudgeHtml(project) : ""}
        <!-- Uploading a document needs a project id to attach it to, and a
             project being created for the first time does not have one yet:
             /api/thesis/sign takes a projectId and checks membership on it.
             So the slot is SHOWN on create (it is part of the form, and
             hiding it made people think their project could never carry a
             book) but it is inert, and the save below reopens the editor on
             the real project with these boxes live. That reopen is the whole
             reason this can be honest rather than a dead promise.
             This used to render live drop zones for the admin's add flow —
             they looked usable and every drop failed. -->
        ${window.Thesis && !isNew ? window.Thesis.renderSection(project, { isAdmin }) : ""}
        ${isNew ? `
        <label class="field-label" style="margin-top:0.6rem;">Documents</label>
        <div class="pe-docs-later">
          ${ico("folder", { size: 20 })}
          <div>
            <strong>Book, proposal and presentation</strong>
            <span>They attach to the project itself, so they open as soon as it exists. Hit <em>Create project</em> and the upload boxes appear right here.</span>
          </div>
        </div>` : ""}

        <label class="field-label" style="margin-top:0.6rem;">Team</label>
        <div class="pe-team"></div>

        <label class="field-label" style="margin-top:0.6rem;">Add a member (from the yearbook)</label>
        <!-- Faculty-scope-spec.md §5: the candidate pool is exactly the project's
             own cohort — same campus, same class year, same department. All
             three are a hard lock; there is no override to widen the pool. -->
        <div class="pe-scope-note" hidden></div>
        <input type="search" class="field-input pe-search" placeholder="Search students by name…" autocomplete="off" />
        <div class="pe-results admin-picker-list"></div>
      </div>
      <div class="proj-editor-actions">
        <button type="button" class="btn-secondary pe-cancel">Cancel</button>
        <button type="button" class="btn-primary pe-save">${isNew ? `${ico("plus")} Create project` : `${ico("save")} Save project`}</button>
      </div>
      <div class="pe-status" style="display:none;"></div>
    </div>`;
  document.body.appendChild(overlay);

  // ── Document upload sections (book + proposal/presentation) ───────────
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
  const applyFreshDocs = window.Thesis?.bindSection(overlay, thCtx);
  window.Thesis?.bindNudge(overlay, project._key || "");

  /* …with one exception, and it is the reason the sentence above says "the
   * sections render from it" rather than "it is the truth". That snapshot came
   * off the R2 shard, which publishes a document only once it is actually
   * published — so a book whose Zenodo publish failed reads here as no book at
   * all, and the team is offered an empty upload box over a file that is
   * already staged (see Thesis.bindSection's applyDocs).
   *
   * So: draw the editor instantly from the snapshot, then correct the document
   * blocks from the real record. Deliberately NOT awaited before opening — a
   * Firestore round trip in front of the editor would make every edit feel
   * slow to fix a state most projects are never in. If it fails, or the editor
   * is already gone, nothing happens and we are no worse off than before.
   *
   * Read directly rather than through a route: firestore.rules already allows
   * it, and this is the same "one document, on demand" read the profile and
   * project cards make. */
  if (!isNew && project._key && applyFreshDocs) {
    getDoc(doc(db, "projects", project._key))
      .then((snap) => {
        if (!snap.exists()) return;
        // The editor may have been closed, or replaced by another one, while
        // this was in the air — only touch the overlay this call created.
        if (!overlay.isConnected) return;
        applyFreshDocs(snap.data());
      })
      .catch(() => { /* offline or denied — the snapshot stands */ });
  }

  const teamEl = overlay.querySelector(".pe-team");
  const searchEl = overlay.querySelector(".pe-search");
  const resultsEl = overlay.querySelector(".pe-results");
  const scopeNoteEl = overlay.querySelector(".pe-scope-note");
  const genderEl = overlay.querySelector(".pe-gender");
  const statusEl = overlay.querySelector(".pe-status");
  const trackSelEl = overlay.querySelector(".pe-tracks-selected");
  const trackBtnEl = overlay.querySelector(".pe-track-btn");
  const trackMenuEl = overlay.querySelector(".pe-track-menu");
  const trackOtherEl = overlay.querySelector(".pe-track-other");
  const trackOtherAddEl = overlay.querySelector(".pe-track-other-add");

  /* ── Code links ───────────────────────────────────────────────────────
   * A list of {url, label} rows rather than the single field this used to be.
   * The name is optional everywhere it appears — it replaces "GitHub" on the
   * card when it's there, and changes nothing when it isn't — so nobody who
   * only has one repository is asked a new question.
   *
   * Rows are read off the DOM at save time (there is no separate array to keep
   * in step), blank ones are dropped there, and the block always keeps one row
   * so it reads as a field instead of an empty state. The × on a lone row
   * clears it rather than removing it: an empty block with the Add button
   * below it looks like the field is gone. */
  const reposEl = overlay.querySelector(".pe-repos");
  const repoRowHtml = (r) => `<div class="pe-repo-row">
      <input type="url" class="field-input pe-repo-url" value="${esc(r.url || "")}" placeholder="https://… (repo, video, dataset, site)" />
      <input type="text" class="field-input pe-repo-label" value="${esc(r.label || "")}" maxlength="60"
             placeholder="Name it — optional, e.g. Demo video" />
      <button type="button" class="pe-repo-del" aria-label="Remove this link" title="Remove this link">${ico("x", { size: 16 })}</button>
    </div>`;
  if (reposEl) {
    // Projects saved before this field was a list carry the single `repo`.
    const startRepos = (Array.isArray(project.repos) && project.repos.length)
      ? project.repos
      : (project.repo ? [{ url: project.repo }] : []);
    reposEl.innerHTML = (startRepos.length ? startRepos : [{}]).map(repoRowHtml).join("");
    overlay.querySelector(".pe-repo-add")?.addEventListener("click", () => {
      reposEl.insertAdjacentHTML("beforeend", repoRowHtml({}));
      reposEl.querySelector(".pe-repo-row:last-child .pe-repo-url")?.focus();
    });
    reposEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".pe-repo-del");
      if (!btn) return;
      const row = btn.closest(".pe-repo-row");
      if (reposEl.querySelectorAll(".pe-repo-row").length > 1) row.remove();
      else row.querySelectorAll("input").forEach((i) => { i.value = ""; });
    });
  }

  // ── Back-button support ──────────────────────────────────────────────
  // Push a history entry when the editor opens so the browser/phone Back
  // button (and the Backspace key) closes the editor instead of navigating
  // away from the page. close() tears down the overlay and, when the back
  // wasn't triggered by popstate itself, steps the pushed entry off the stack.
  // `historyOwned` means an entry was already pushed for this editor by
  // whoever opened it (the chooser's "create", or a previous editor swapping
  // itself out). Pushing a second one there would leave a dead Back press
  // behind — and, if the opener had stepped its own entry off first, the
  // queued pop would close this editor the moment it appeared.
  let _closed = false;
  if (!opts.historyOwned) history.pushState({ projectEditor: true }, "", location.href);
  const onPop = () => { close(true); };
  window.addEventListener("popstate", onPop);
  // `keepEntry` hands the pushed entry to a replacement overlay instead of
  // popping it — the create → "now upload the book" swap. Popping here would
  // be worse than untidy: history.back() is QUEUED, so the replacement's own
  // pushState lands first and the queued pop then closes it on sight.
  const close = (fromPop = false, keepEntry = false) => {
    if (_closed) return;
    _closed = true;
    if (thCtx.abortAll) thCtx.abortAll(); // don't leave an XHR running into a dead UI
    window.removeEventListener("popstate", onPop);
    overlay.remove();
    // If we still own the pushed entry (button/ESC close, not a real back),
    // pop it so history stays clean.
    if (!fromPop && !keepEntry && history.state && history.state.projectEditor) history.back();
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

  // On a self-service create, the student's own row has no Remove button: the
  // server puts them back on the team regardless (they are the one creating
  // it), so offering the control would only produce a save that quietly
  // disagreed with the form.
  const selfKey = selfServe && isNew ? (opts.cohort || selfCohort()).studentId : "";

  const renderTeam = () => {
    const byName = studentByName();
    teamEl.innerHTML = team.map((m, i) => {
      // Id first: display names are not unique (three Abdallahs in this faculty).
      const rec = (m.key && getStudents().find((s) => s._key === m.key)) || byName.get(norm(m.name));
      const off = scopeMismatch(m);
      const isSelf = !!selfKey && m.key === selfKey;
      return `<div class="pe-member${off ? " is-off-scope" : ""}">
        ${avatarHtml(rec, m.name)}
        <span class="pe-member-name">${esc(m.name)}${isSelf ? ` <span class="pe-member-you">you</span>` : ""}</span>
        ${off ? `<span class="pe-member-warn" title="Outside this project's scope — remove them or change the scope back">⚠ ${esc(off)}</span>` : ""}
        <label class="pe-leader"><input type="radio" name="peLeader" ${m.leader ? "checked" : ""} data-i="${i}"> Leader</label>
        ${isSelf ? "" : `<button type="button" class="pe-remove" data-i="${i}" aria-label="Remove">${ico("x", { size: 14 })}</button>`}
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

  // The project's scope, read live off the three selects — not off the record it
  // opened with, so picking a campus/department/year immediately re-scopes the
  // picker below without a save.
  const currentScope = () => ({
    gender: genderEl ? genderEl.value : "",
    department: readSelectWithOther("peDepartmentSel") || "",
    classYear: cleanText(readSelectWithOther("peClassYearSel") || ""),
  });
  const CAMPUS_LABEL = { male: "Boys", female: "Girls" };

  // Faculty-scope-spec.md §5. Gender, class year and department are ALL a hard
  // lock — never overridable, not even for the admin: boys and girls are
  // separate faculties and a mixed team is not a real thing, and a project's
  // team is exactly one department and one class year.
  const candidatePool = () => {
    const { gender, department, classYear } = currentScope();
    return getStudents().filter((s) => {
      if (s.gender !== gender) return false;
      if (String(s.classYear || "") !== String(classYear)) return false;
      if (String(s.department || "") !== String(department)) return false;
      return true;
    });
  };

  // What is missing before the picker can mean anything. The list comes FROM the
  // cohort, so an unanswered scope is not an empty search result — it is a
  // question the form has to ask first.
  const missingScope = () => {
    const { gender, department, classYear } = currentScope();
    const out = [];
    if (!gender) out.push("campus");
    if (!department) out.push("department");
    if (!classYear) out.push("class year");
    return out;
  };

  const updateScopeNote = () => {
    const missing = missingScope();
    const { gender, department, classYear } = currentScope();
    if (!scopeNoteEl) return;
    if (missing.length) {
      const list = missing.length === 1 ? missing[0]
        : missing.slice(0, -1).join(", ") + " and " + missing[missing.length - 1];
      scopeNoteEl.hidden = false;
      scopeNoteEl.className = "pe-scope-note is-blocked";
      scopeNoteEl.textContent = `Pick the ${list} above first — the team is chosen from that cohort.`;
      if (searchEl) { searchEl.disabled = true; searchEl.value = ""; }
      resultsEl.innerHTML = "";
      return;
    }
    if (searchEl) searchEl.disabled = false;
    const bits = [CAMPUS_LABEL[gender] || gender, deptName(department) || department, `class of ${classYear}`];
    scopeNoteEl.hidden = false;
    scopeNoteEl.className = "pe-scope-note";
    scopeNoteEl.textContent = `Searching ${bits.join(" · ")} — ${candidatePool().length} student${candidatePool().length === 1 ? "" : "s"}.`;
  };

  /* ── "This might already exist" ────────────────────────────────────────
   *
   * A team of four graduates together and one of them adds the project. The
   * other three open this form, type the same title, and create three more
   * copies of it — that is the actual failure this catches, and it catches it
   * at the one moment the person is demonstrably thinking of the right name.
   *
   * Scoped to the same cohort as the picker below, because that is the only
   * set a duplicate can meaningfully be in (and, for a student, the only set
   * they are allowed to join). Suggestions are advice: nothing here blocks a
   * save, since two teams may legitimately pick similar titles.
   */
  const similarEl = overlay.querySelector(".pe-similar");
  const renderSimilar = () => {
    if (!similarEl || !isNew) return;
    const { gender, department, classYear } = currentScope();
    if (!gender || !department || !classYear) { similarEl.hidden = true; return; }
    const typed = (overlay.querySelector(".pe-name") || {}).value || "";
    const matches = similarCohortProjects(typed, { gender, department, classYear }, {
      category: readSelectWithOther("peCategorySel") || "",
    });
    if (!matches.length) { similarEl.hidden = true; similarEl.innerHTML = ""; return; }
    similarEl.hidden = false;
    similarEl.innerHTML = `
      <p class="pe-similar-head">${matches.length === 1 ? "A project with a very similar name already exists in your cohort:" : "Projects with a similar name already exist in your cohort:"}</p>
      <div class="pe-similar-list">${matches.map(gpProjectRowHtml).join("")}</div>
      <p class="pe-similar-foot">${selfServe
        ? "If one of these is yours, pick it — you'll be added to that team instead of starting a second copy."
        : "Pick one to open it instead of creating a second copy."}</p>`;
    similarEl.querySelectorAll(".gp-row").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const p = matches[+btn.dataset.i];
        if (!p) return;
        if (!selfServe) {
          // Admin: this is a duplicate warning, not a join offer — swap the
          // editor over to the project that already exists. close(true) tears
          // down without stepping history, and the replacement adopts the
          // entry this editor already owns.
          close(true);
          openProjectEditor(p, { historyOwned: true });
          return;
        }
        btn.disabled = true;
        statusEl.style.display = "";
        statusEl.textContent = `Adding you to “${p.name}”…`;
        try {
          await joinProject(p._key || p.id);
          statusEl.textContent = "Done — you're on the team ✓";
          notify(`You're on “${p.name}”. You can edit it from your profile.`);
          setTimeout(() => {
            close();
            if (typeof window.refreshOpenProfileAuth === "function") window.refreshOpenProfileAuth();
          }, 700);
        } catch (e) {
          btn.disabled = false;
          statusEl.textContent = e.message || "Couldn't join that project.";
        }
      });
    });
  };

  // A member who no longer matches the project's scope is FLAGGED, never
  // silently dropped (Faculty-scope-spec.md §4): editing a project's department
  // must not quietly delete people from its team.
  const scopeMismatch = (m) => {
    const rec = m.key ? getStudents().find((s) => s._key === m.key) : null;
    if (!rec) return "";
    const { gender, department, classYear } = currentScope();
    if (gender && rec.gender !== gender) return `${CAMPUS_LABEL[rec.gender] || rec.gender} campus`;
    const bits = [];
    if (department && String(rec.department || "") !== String(department)) bits.push(deptName(rec.department) || rec.department);
    if (classYear && String(rec.classYear || "") !== String(classYear)) bits.push(`class of ${rec.classYear}`);
    return bits.join(", ");
  };

  const renderResults = (q = "") => {
    if (missingScope().length) { resultsEl.innerHTML = ""; return; }
    const nq = foldName(q);
    if (!nq) { resultsEl.innerHTML = ""; return; }
    const students = getStudents();
    const pool = candidatePool();
    // Who is already on the team, by CARD ID — never by name. This faculty has
    // students who share a full name (three Abdallahs), and a name-keyed check
    // made the second of any such pair impossible to add: you picked one, then
    // searched for the other and the picker answered "Already on the team."
    // about a different person entirely, with no way past it. Ids are what the
    // save sends and what the server resolves, so they are what this must ask.
    // A legacy entry with no id can't hide anyone (and can't be saved either —
    // the payload drops keyless members).
    const onTeam = new Set(team.map((m) => m.key).filter(Boolean));
    // Match on name first, THEN drop those already on this team. Keeping the two
    // steps apart lets the empty state say WHY nobody is listed: still loading,
    // everyone matched is already a member, nobody in this cohort by that name,
    // or a match that exists only outside the scope. (There is no
    // one-project-per-student limit — a student can be on many projects.)
    const matches = pool.filter((s) => s.name && foldName(s.name).includes(nq));
    const rows = matches.filter((s) => !onTeam.has(s._key)).slice(0, 12);
    const allOnTeam = matches.length > 0 && rows.length === 0;
    // Students of that name who exist but sit OUTSIDE this cohort. Reported
    // even when `matches` is non-empty: two accounts sharing a name across two
    // cohorts used to render "Already on the team." with no hint that a second
    // one existed at all, which reads as the search being broken. Say where
    // they are instead — the cohort lock is deliberate, so it can be explained.
    const inPool = new Set(pool.map((s) => s._key || s.name));
    const elsewhere = students.filter((s) =>
      s.name && foldName(s.name).includes(nq) && !inPool.has(s._key || s.name));
    const whereBits = (s) => [
      CAMPUS_LABEL[s.gender] || s.gender,
      deptName(s.department) || s.department,
      s.classYear ? `class of ${s.classYear}` : "",
    ].filter(Boolean).join(" · ");
    const elsewhereNote = elsewhere.length === 1
      ? `${esc(elsewhere[0].name)} is in ${esc(whereBits(elsewhere[0]))}, not this project's cohort.`
      : `${elsewhere.length} other students by that name are in different cohorts.`;
    resultsEl.innerHTML = rows.map((s, i) => `<button type="button" class="admin-picker-row" data-i="${i}">
      ${avatarHtml(s, s.name)}
      <span class="admin-picker-meta">
        <span class="admin-picker-name">${esc(s.name)}</span>
        <span class="admin-picker-dept" title="${esc(deptName(s.department) || "")}">${esc(deptShort(s.department) || s.department || "")}</span>
      </span>
    </button>`).join("")
      || `<p class="admin-picker-empty">${
           !students.length ? "Loading the yearbook…"
           : allOnTeam && elsewhere.length ? `Already on the team. ${elsewhereNote} A project can only include students from its own cohort.`
           : allOnTeam ? "Already on the team."
           : elsewhere.length ? `${elsewhereNote} A project can only include students from its own cohort.`
           : "No student in this cohort matches that name."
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
            <button type="button" class="pe-track-remove" data-i="${i}" aria-label="Remove track">${ico("x", { size: 13 })}</button>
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

  // The pool spans the whole faculty catalogue plus every track already in the
  // data, so it runs to well over a hundred entries — `filter` is the search
  // box's text, and is what makes that list usable.
  const renderTrackMenu = (filter = "") => {
    const otherRow = trackMenuEl.querySelector(".track-menu-other");
    trackMenuEl.querySelectorAll(".track-option").forEach((el) => el.remove());
    trackMenuEl.querySelectorAll(".track-empty").forEach((el) => el.remove());
    const q = String(filter).trim().toLowerCase();
    const frag = document.createDocumentFragment();
    // Matches the track name OR its department, so "civil" finds the Civil
    // tracks even though no track carries that word (see window.trackGroupOf).
    const matches = trackPool().filter((t) => !q
      || t.toLowerCase().includes(q)
      || window.trackGroupOf(t).toLowerCase().includes(q));
    matches.forEach((t) => {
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
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "track-empty";
      empty.textContent = q ? `No track matches “${String(filter).trim()}”. Add it below.` : "No tracks yet.";
      frag.appendChild(empty);
    }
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

  const trackSearchEl = overlay.querySelector(".pe-track-search");
  if (trackSearchEl) trackSearchEl.addEventListener("input", () => renderTrackMenu(trackSearchEl.value));

  trackBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = trackMenuEl.classList.toggle("open");
    trackBtnEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { renderTrackMenu(); if (trackSearchEl) { trackSearchEl.value = ""; trackSearchEl.focus(); } }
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
  fillDepartmentSelect("peDepartmentSel", { selected: cleanText(dDep), gender: project.gender || "" });
  fillSelectWithOther("peClassYearSel", yearOptions, { selected: cleanText(dYear) });
  // Every dropdown in this editor opens the same way — the category list is 48
  // entries and used to open as a bare system menu with no way to search it.
  enhanceSelectsIn(overlay);

  // The scope drives the picker, so every change to it re-scopes the pool, the
  // notice and the out-of-scope flags on the team already listed — and the
  // duplicate-name check, which only means anything within one cohort.
  const onScopeChange = () => { updateScopeNote(); renderTeam(); renderResults(searchEl.value); renderSimilar(); };
  if (genderEl) genderEl.addEventListener("change", () => {
    // A campus that doesn't offer the selected department must not keep it
    // selected — fillDepartmentSelect drops it, which is exactly the prompt the
    // admin needs to pick a real one.
    fillDepartmentSelect("peDepartmentSel", { selected: readSelectWithOther("peDepartmentSel") || "", gender: genderEl.value });
    onScopeChange();
  });
  ["peDepartmentSel", "peClassYearSel", "peClassYearOther"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener(el.tagName === "SELECT" ? "change" : "input", onScopeChange);
  });
  updateScopeNote();

  // Watch the name (and the category, which only re-ranks) for a project that
  // already exists. Debounced so a fast typist runs the scan once, not once
  // per keystroke.
  if (isNew) {
    const nameEl = overlay.querySelector(".pe-name");
    let similarTimer = 0;
    if (nameEl) {
      nameEl.addEventListener("input", () => {
        clearTimeout(similarTimer);
        similarTimer = setTimeout(renderSimilar, 200);
      });
    }
    const catSel = $("peCategorySel");
    if (catSel) catSel.addEventListener("change", renderSimilar);
    renderSimilar();
  }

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
    // Blank rows are dropped here — the row is the input, so an untouched one
    // is simply a row the team didn't use. A name with no URL goes with it:
    // the card can only render a link.
    const repos = [...overlay.querySelectorAll(".pe-repo-row")]
      .map((row) => ({
        url: (row.querySelector(".pe-repo-url")?.value || "").trim(),
        label: (row.querySelector(".pe-repo-label")?.value || "").trim(),
      }))
      .filter((r) => r.url);
    const gender = genderEl ? genderEl.value : "";
    const department = readSelectWithOther("peDepartmentSel"); // fixed id, not free text
    const classYear = cleanText(readSelectWithOther("peClassYearSel"));
    const supervisor = val(".pe-supervisor");
    const fail = (msg) => { statusEl.style.display = ""; statusEl.textContent = msg; };
    if (!name) return fail("Project name is required."); // it titles the card and addresses the page
    if (!category) return fail("Category is required.");
    if (!tracks.length) return fail("Add at least one track.");
    // The scope is what shards the project on R2 and what scopes its member
    // picker — it is never inferred. It used to fall back to "male" when the
    // leader's record didn't resolve, which silently filed girls' projects on
    // the boys' campus.
    if (!gender) return fail("Pick the campus — Boys or Girls.");
    if (!department) return fail("Pick the department.");
    if (!classYear) return fail("Pick the class year.");
    if (!/^\d{4}$/.test(classYear)) return fail("Class year should be four digits — 2026, not 26.");
    if (!team.length) return fail("Add at least one team member.");
    if (!team.some((m) => m.leader)) team[0].leader = true; // ensure a leader

    // Sort leader-first — the flat array below is what's actually sent.
    const sorted = [...team].sort((a, b) => (b.leader - a.leader) || a.name.localeCompare(b.name));

    // Who may edit this project from now on is now computed SERVER-SIDE from
    // the team's current ownerUids (lib/projects/team-sync.server.ts,
    // resolveMemberUids) whenever the save below lands — not built here.

    // Firestore's ProjectTeamMember shape is a flat array, not the RTDB
    // ordered-key object — and only a member linked to a real yearbook card
    // (m.key = their students/{id}) can be a team entry at all.
    const teamArr = sorted
      .map((m) => ({ studentId: m.key || "", name: m.name, leader: !!m.leader, ...(m.uid ? { uid: m.uid } : {}) }))
      .filter((m) => m.studentId);
    if (!teamArr.length) return fail("Every team member must be linked to a yearbook card.");

    const payload = {
      name,
      category,
      tracks,
      description,
      repos,
      supervisor,
      gender,
      department,
      classYear,
      team: teamArr,
    };

    // ── Edit trail ──────────────────────────────────────────────────────────
    // The entry is appended SERVER-side, by the same route that performs the
    // save (lib/projects/audit.server.ts, called from /api/projects/create and
    // /api/projects/[id]/update). It lands in a separate, append-only
    // collection — projectAudit/{pid}/entries — never inside the project doc,
    // which is rewritten wholesale on every save and so could silently drop or
    // rewrite a log stored in it. firestore.rules makes it tamper-evident:
    // create-only, `uid` pinned to the writer's token, admin-only read.
    //
    // The field-level diff used to be computed HERE and pushed as a second,
    // client-written entry. That is gone: the server computes the same diff
    // from the before/after it already holds, and it can also record who the
    // editor IS — name, email, admin-or-member — which a client write can
    // only claim, not prove.

    statusEl.style.display = ""; statusEl.textContent = "Saving…";
    try {
      // create/update already do everything the old direct RTDB write did by
      // hand — team-sync denormalization, memberUids recompute, mark-dirty,
      // and their own (team-composition-only) audit entry — see
      // app/api/projects/create and app/api/projects/[id]/update.
      const endpoint = isNew ? "/api/projects/create" : `/api/projects/${project._key}/update`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: await apiAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Save failed (${res.status})`);
      // NOTE: no audit write here. /api/projects/[id]/update runs the same
      // field-level diff server-side (lib/projects/audit.server.ts
      // diffProject) and appends ONE entry that also carries the editor's
      // name, email and role — none of which a client write can be trusted
      // for. This used to append a second, client-written row per save, so
      // every edit showed up twice in the pane and the client's copy rendered
      // as a nameless "Account 0Fqru1 edited" with no diff under it (it wrote
      // the changes as `to.changes`, which the reader didn't read, and no
      // identity at all). The server entry is strictly better on both counts.

      statusEl.textContent = isNew ? "Created ✓" : "Saved ✓";
      // Both create and update now publish the cohort inline themselves and
      // report it back, which is the only way a STUDENT's project ever
      // reaches the grid — /api/admin/publish-now is admin-only, so the
      // fallback below is a no-op for them by design. It stays for the admin
      // because an older deploy of the route may not answer `published`.
      const published = !!json.published || (await publishNowScope({ gender, classYear, department }));
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData({ fresh: published });
      // A student who just created their project should land looking at it
      // with Edit unlocked, not at the empty tab they started from. Only for
      // the creator: __myProjectId means "the project THIS account is on", and
      // an admin filing someone else's project is not on it.
      if (isNew && selfServe && json.projectId) {
        window.__myProjectId = json.projectId;
        if (typeof window.refreshOpenProfileAuth === "function") {
          setTimeout(() => window.refreshOpenProfileAuth(), 700);
        }
      }
      // The other half of the .pe-docs-later promise: the project now has an
      // id, so reopen the SAME editor on it in edit mode, where the document
      // sections are real. Built from the payload we just sent rather than
      // from a refetch — the R2 projection is eventually consistent and a
      // lookup here would race it — and with no documents, which is exactly
      // true of a project one request old. `historyOwned` because this overlay
      // already owns the history entry; the replacement inherits it instead of
      // pushing a second one (see close()'s keepEntry).
      if (isNew && json.projectId) {
        const created = Object.assign({}, payload, { _key: json.projectId, id: json.projectId });
        setTimeout(() => {
          close(false, true);
          openProjectEditor(created, { focusDoc: "thesis", historyOwned: true });
        }, 600);
        return;
      }
      setTimeout(close, 600);
    } catch (e) {
      statusEl.textContent = "Save failed: " + e.message;
    }
  });
}
window.openProjectEditor = openProjectEditor;
window.apiAuthHeaders = apiAuthHeaders;

/**
 * Turn one stored audit row into the shape the history pane renders, whatever
 * era wrote it. Three generations of writer are in the trail at once:
 *
 *   RTDB (pre-rewrite)  {uid, action:"thesis_uploaded"}          — no diff
 *   early rewrite       {uid, action:"edit", to:{changes:[…]}}   — diff nested
 *   server (current)    {uid, name, email, role, changes:[…]}    — complete
 *
 * The renderer only ever understood the third, so the first two drew as a bare
 * "edited" with no diff under them. Normalising on READ is what makes the
 * entries that are ALREADY in the database readable — nothing can go back and
 * add a name to a row written weeks ago.
 */
function normalizeAuditEntry(e) {
  const out = { ...e };

  // The diff used to be buried in `to.changes`.
  if (!Array.isArray(out.changes) && out.to && Array.isArray(out.to.changes)) {
    out.changes = out.to.changes;
  }

  // The RTDB era spelled actions "<kind>_<pasttense>"; the schema spells them
  // "<kind>-<verb>" (lib/schema.ts ProjectAuditAction).
  const LEGACY_ACTION = {
    updated: "edit",
    created: "create",
    thesis_uploaded: "thesis-upload",
    thesis_published: "thesis-publish",
    thesis_rejected: "thesis-reject",
    thesis_removed: "thesis-remove",
    proposal_uploaded: "proposal-upload",
    proposal_published: "proposal-publish",
    proposal_rejected: "proposal-reject",
    proposal_removed: "proposal-remove",
    presentation_uploaded: "presentation-upload",
    presentation_published: "presentation-publish",
    presentation_rejected: "presentation-reject",
    presentation_removed: "presentation-remove",
  };
  if (LEGACY_ACTION[out.action]) out.action = LEGACY_ACTION[out.action];

  return out;
}

/**
 * Resolve "who is uid X" for the history pane, once per uid per open.
 *
 * Only the newest entries carry a name — the server started recording one
 * after the rewrite. Every entry has ALWAYS carried a uid, though (the rules
 * pin it to the writer's own token), so the name can be looked up through the
 * same claim pointer the rest of the site uses: profiles/{uid}.studentId →
 * students/{id}.name. Both collections are world-readable, so this costs the
 * admin two reads per distinct editor and nothing for anyone else.
 *
 * This is also why a stored name is preferred when present: it is what the
 * person was called AT THE TIME, and the card may have been renamed or
 * deleted since.
 */
const _auditActorCache = new Map();
async function resolveAuditActor(uid) {
  if (!uid) return null;
  if (_auditActorCache.has(uid)) return _auditActorCache.get(uid);

  const lookup = (async () => {
    try {
      const psnap = await getDoc(doc(db, "profiles", uid));
      if (!psnap.exists()) return null;
      const pointer = psnap.data() || {};
      const actor = { isAdmin: pointer.isAdmin === true, name: "", email: "" };
      if (pointer.studentId) {
        const ssnap = await getDoc(doc(db, "students", pointer.studentId));
        if (ssnap.exists()) {
          const s = ssnap.data() || {};
          actor.name = s.name || "";
          actor.email = s.email || "";
        }
      }
      // The owner account is an admin by EMAIL, not by the isAdmin flag —
      // same dual check firestore.rules' isAdmin() makes. Reading only the
      // flag would label every edit the site owner has ever made "Member".
      if (actor.email && actor.email.toLowerCase() === ADMIN_EMAIL) actor.isAdmin = true;
      return actor;
    } catch (e) {
      // A name is a nicety; never let its lookup fail the whole pane.
      console.warn("Audit actor lookup failed for", uid, e.message);
      return null;
    }
  })();

  _auditActorCache.set(uid, lookup);
  return lookup;
}

// Admin-only reader for the tamper-evident audit trail. script.js (not a module,
// no Firebase handle) calls this when an admin opens a project's Edit history.
// Returns entries newest-first; resolves to [] for non-admins (the rules deny
// the read) or on any error, so the pane just shows "no history".
async function fetchProjectAudit(pid) {
  if (!pid || !isAdmin) return [];
  let entries;
  try {
    const snap = await getDocs(collection(db, "projectAudit", pid, "entries"));
    entries = snap.docs
      .map((d) => d.data())
      .filter((e) => e && typeof e === "object")
      .map(normalizeAuditEntry)
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  } catch (e) {
    console.warn("Audit read failed:", e.message);
    return null; // distinct from [] → the pane can flag a read error
  }

  // Fill in the identity the older writers never recorded. Resolved per
  // DISTINCT uid, so a project with 40 edits by 3 people costs 6 reads.
  const uids = [...new Set(entries.filter((e) => !e.name && e.uid).map((e) => e.uid))];
  const actors = new Map();
  await Promise.all(
    uids.map(async (uid) => { actors.set(uid, await resolveAuditActor(uid)); })
  );
  for (const e of entries) {
    const actor = actors.get(e.uid);
    if (!actor) continue;
    if (!e.name) e.name = actor.name || "";
    if (!e.email) e.email = actor.email || "";
    // `role` is what the writer WAS at the time; only infer it when the entry
    // never recorded one, and mark it so the pane can say the difference.
    if (!e.role && actor.isAdmin) { e.role = "admin"; e.roleInferred = true; }
  }
  return entries;
}
window.fetchProjectAudit = fetchProjectAudit;


/* ════════════════════════════════════════════
   § 5 — WIRE UP
════════════════════════════════════════════ */
function init() {
  // Sign-in buttons on the two page gates — those only render once auth has
  // resolved, so they can call login() directly.
  ["gateLoginBtn", "adminGateLoginBtn"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("click", login);
  });
  // The account menu's own Sign-in item can be pressed on an optimistic guess,
  // so it goes through the queue: if the session turns out to be alive after
  // all, the menu has already swapped to that account and there is nothing to do.
  const menuSignInBtn = $("menuSignInBtn");
  if (menuSignInBtn) {
    menuSignInBtn.addEventListener("click", () => {
      whenAccountResolved(() => {
        if (currentUser) return;
        closeUserMenu();
        login();
      });
    });
  }
  const logoutBtn = $("logoutBtn");
  if (logoutBtn) logoutBtn.addEventListener("click", () => {
    whenAccountResolved(() => { closeUserMenu(); logout(); });
  });

  // Account dropdown: chip toggles it; clicking outside / Esc closes it.
  const chip = $("userChip");
  if (chip) {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      // Signed out the chip IS the Sign in button (style.css, "the chip is an
      // account when there is one"), so it must do that and not open a menu
      // whose only item repeats the word under the cursor. `data-auth` is the
      // same attribute the stylesheet reads, so the label and the action can
      // never disagree — including during a restore, where it reads "in" from
      // the snapshot and this correctly opens the account menu.
      if (document.documentElement.dataset.auth !== "in") {
        window.startSignIn();
        return;
      }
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
  /*
   * "My profile" pressed before Firebase has answered.
   *
   * It used to queue: the menu greyed out, "Restoring your session…" spun, and
   * the profile opened when the session and the /profiles lookup had both come
   * back. That wait was the last place the site admitted it was still checking
   * who you are — and it was the one the owner actually pressed.
   *
   * It doesn't have to wait. The snapshot knows this account has a card and
   * what its @handle is, that profile is public data already sitting in the
   * loaded shard, and its owner-only controls come from the same snapshot. So
   * open it now, exactly as the resolved path would. Anything else — no card
   * yet (the create editor needs the Google identity), a handle this browser
   * hasn't loaded, or a session that has already resolved — falls back to the
   * queue, which is still correct, just no longer the common case.
   */
  function openProfileNow() {
    if (__accountResolved) return false;          // the real answer is in — use it
    const hint = readAuthHint();
    if (!hint || !hint.signedIn || !hint.hasProfile || !hint.handle) return false;
    if (typeof window.openProfileByHandle !== "function") return false;
    const base = document.body.dataset.mode || "yearbook";
    const returnMode = (base === "submit" || base === "admin") ? "yearbook" : base;
    if (!window.openProfileByHandle(hint.handle, { returnMode })) return false;
    closeUserMenu();
    return true;
  }
  const menuSubmit = $("menuSubmitBtn");
  if (menuSubmit) menuSubmit.addEventListener("click", () => {
    if (!openProfileNow()) whenAccountResolved(openProfileEntry);
  });
  const homeCtaBtn = $("homeProfileCta");
  if (homeCtaBtn) homeCtaBtn.addEventListener("click", () => {
    if (openProfileNow()) return;
    whenAccountResolved(() => {
      if (!currentUser) { if (typeof window.switchMode === "function") window.switchMode("submit"); return; }
      openProfileEntry();
    });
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

  // "Publish now" — flush the dirty cohorts to R2 immediately instead of waiting
  // for the scheduled publisher (Rewrite-architecture-plan.md §5.5). Without it
  // an approval is invisible until the next cron run, which on Vercel Hobby is
  // once a day.
  const publishBtn = $("adminPublishBtn");
  if (publishBtn) publishBtn.addEventListener("click", async () => {
    if (!isAdmin) return;
    const status = $("adminPublishStatus");
    const say = (msg, isError = false) => {
      if (!status) return;
      status.hidden = false;
      status.textContent = msg;
      status.classList.toggle("is-error", !!isError);
    };
    publishBtn.disabled = true;
    say("Publishing…");
    try {
      const res = await fetch("/api/admin/publish-now", {
        method: "POST",
        headers: await apiAuthHeaders(),
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error((json && json.error) || `Publish failed (${res.status})`);
      const n = (json && json.processed) || 0;
      say(n === 0
        ? "Nothing was waiting — the site is already up to date."
        : `Published ${n} cohort${n === 1 ? "" : "s"}. The site shows them now.`);
      if (typeof window.fetchFirebaseData === "function") window.fetchFirebaseData();
    } catch (e) {
      say(e.message || "Publish failed.", true);
    } finally {
      publishBtn.disabled = false;
    }
  });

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

  wireAutoApproveToggle();

  initSubmissionForm();
  updateAuthUI();
  // One request, once per page load, for the flag that decides which
  // registration flow this site is running (see loadSiteSettings). Kicked off
  // last so it never delays anything above it — every consumer reads
  // window.__autoApprove at the moment it needs it, not at load.
  loadSiteSettings();
}

/**
 * The admin's auto-approve switch.
 *
 * Reads with a cache-buster: everyone else may see a 30-second-old value off
 * the CDN, but the person holding the switch has to be looking at its real
 * position. The write is /api/settings (admin-only, Admin SDK) — firestore.
 * rules deny the document to every client, so there is exactly one way to
 * move it.
 */
function wireAutoApproveToggle() {
  const box = $("adminAutoApprove");
  const note = $("adminAutoApproveNote");
  if (!box) return;

  const NOTE_ON =
    "ON — a student's profile goes live the moment they save it, and they can add their own graduation project (join their team's, or create it).";
  const NOTE_OFF =
    "OFF — every new profile waits here for your approval, and graduation projects are added by you alone.";

  const paint = (on, { busy = false, error = "" } = {}) => {
    box.checked = !!on;
    box.disabled = busy;
    if (note) {
      note.textContent = error || (busy ? "Saving…" : on ? NOTE_ON : NOTE_OFF);
      note.classList.toggle("is-error", !!error);
    }
  };

  paint(!!window.__autoApprove);
  loadSiteSettings({ fresh: true }).then((on) => paint(on));

  box.addEventListener("change", async () => {
    if (!isAdmin) { paint(!!window.__autoApprove); return; }
    const next = box.checked;
    paint(next, { busy: true });
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: await apiAuthHeaders(),
        body: JSON.stringify({ autoApprove: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.success) throw new Error((json && json.error) || `Couldn't save (${res.status})`);
      // Re-read rather than trusting the echo, and refresh every derived bit
      // of copy on the page with it.
      const on = await loadSiteSettings({ fresh: true });
      paint(on);
      notify(on
        ? "Auto-approve is ON — new profiles publish themselves."
        : "Auto-approve is OFF — new profiles wait for your approval.");
    } catch (e) {
      // Snap back to what the server actually holds; a switch that stays
      // where the user put it while the value didn't move is a lie.
      const on = await loadSiteSettings({ fresh: true });
      paint(on, { error: e.message || "Couldn't change the setting." });
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
