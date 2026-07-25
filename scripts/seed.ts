/**
 * Loads fixture data into the FIRESTORE EMULATOR — never production, by
 * construction: ./lib/force-emulator-env is imported first, forcing the
 * emulator env vars on before firebase-admin is ever imported, regardless
 * of what .env.local's USE_FIREBASE_EMULATOR says for the app itself.
 *
 *   npm run emu                 # in one terminal
 *   npm run seed                # small fixture: both genders, 3+ depts, 2+ years
 *   npm run seed:scale          # 5,000 synthetic students — §7.4's scale check
 *
 * A single-cohort fixture would let every gender-scoping and multi-select
 * bug through, so the default fixture deliberately spans more than one of
 * everything (§7.4).
 */
import "./lib/force-emulator-env";
import { adminDb } from "./lib/firebase-admin";
import { scriptEnv } from "./lib/env";
import type { Department, Project, Student } from "../lib/schema";

if (!scriptEnv.useFirebaseEmulator || !scriptEnv.firestoreEmulatorHost) {
  throw new Error(
    "Refusing to seed: not connected to the Firestore emulator. " +
      "This script must never write to production — see ./lib/force-emulator-env.",
  );
}

const SCALE = (() => {
  const arg = process.argv.find((a) => a.startsWith("--scale="));
  return arg ? parseInt(arg.slice("--scale=".length), 10) : 0;
})();

const DEPARTMENTS: Department[] = [
  { id: "ece", nameEn: "Electronics and Communications Engineering", nameAr: "هندسة الإلكترونيات والاتصالات", short: "EECE", group: "electrical", genders: ["male", "female"], tracks: ["Digital IC Design", "Embedded Systems", "AI"], active: true, order: 10 },
  { id: "epm", nameEn: "Electrical Power and Machines Engineering", nameAr: "هندسة القوى والآلات الكهربية", short: "EPM", group: "electrical", genders: ["male", "female"], tracks: [], active: true, order: 20 },
  { id: "cse", nameEn: "Systems and Computers Engineering", nameAr: "هندسة النظم والحاسبات", short: "CSE", genders: ["male", "female"], tracks: ["Software", "AI"], active: true, order: 30 },
  { id: "mech", nameEn: "Mechanical Engineering", nameAr: "الهندسة الميكانيكية", short: "ME", genders: ["male"], tracks: [], active: true, order: 70 },
];

const CLASS_YEARS = ["2025", "2026"];
const FIRST_NAMES = ["Ahmed", "Mohamed", "Omar", "Youssef", "Ali", "Mariam", "Sara", "Nour", "Fatma", "Yasmin"];
const LAST_NAMES = ["Hassan", "Ibrahim", "Mostafa", "Farouk", "Adel", "Saeed", "Kamal", "Nabil"];

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function smallFixtureStudents(): Omit<Student, never>[] {
  const students: Student[] = [];
  let sortOrder = 0;
  for (const gender of ["male", "female"] as const) {
    for (const dept of DEPARTMENTS.filter((d) => d.genders.includes(gender))) {
      for (const classYear of CLASS_YEARS) {
        for (let i = 0; i < 3; i++) {
          const name = `${FIRST_NAMES[(sortOrder + i) % FIRST_NAMES.length]} ${LAST_NAMES[(sortOrder + i * 3) % LAST_NAMES.length]}`;
          students.push({
            name,
            gender,
            classYear,
            department: dept.id,
            tracks: dept.tracks.slice(0, 1),
            sortOrder: sortOrder++,
            slug: slugify(name),
            claimed: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        }
      }
    }
  }
  return students;
}

function scaleFixtureStudents(count: number): Student[] {
  const students: Student[] = [];
  for (let i = 0; i < count; i++) {
    const gender: "male" | "female" = i % 2 === 0 ? "male" : "female";
    const eligible = DEPARTMENTS.filter((d) => d.genders.includes(gender));
    const dept = eligible[i % eligible.length];
    const classYear = CLASS_YEARS[i % CLASS_YEARS.length];
    const name = `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[i % LAST_NAMES.length]} ${i}`;
    students.push({
      name,
      gender,
      classYear,
      department: dept.id,
      tracks: dept.tracks.slice(0, 1),
      sortOrder: i,
      slug: slugify(name),
      claimed: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  return students;
}

function fixtureProjects(students: Student[], studentIds: string[]): Project[] {
  const projects: Project[] = [];
  const perGenderDept = new Map<string, string[]>(); // key -> student ids
  students.forEach((s, i) => {
    const key = `${s.gender}|${s.classYear}|${s.department}`;
    const list = perGenderDept.get(key) ?? [];
    list.push(studentIds[i]);
    perGenderDept.set(key, list);
  });

  let sortOrder = 0;
  for (const [key, ids] of perGenderDept) {
    if (ids.length < 2) continue;
    const [gender, classYear, department] = key.split("|") as ["male" | "female", string, string];
    projects.push({
      name: `Sample Project ${sortOrder}`,
      slug: `sample-project-${sortOrder}`,
      category: "Software",
      gender,
      classYear,
      department,
      tracks: [],
      sortOrder: sortOrder++,
      description: "Seeded fixture project.",
      team: ids.slice(0, 2).map((id, i) => ({ studentId: id, name: `Member ${i}`, leader: i === 0 })),
      memberUids: {},
      memberStudentIds: ids.slice(0, 2),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  return projects;
}

async function main() {
  console.log(`Seeding Firestore EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})...`);

  const students = SCALE > 0 ? scaleFixtureStudents(SCALE) : (smallFixtureStudents() as Student[]);
  console.log(`Writing ${DEPARTMENTS.length} departments and ${students.length} students...`);

  let batch = adminDb.batch();
  let ops = 0;
  const studentIds: string[] = [];
  const flush = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = adminDb.batch();
    ops = 0;
  };

  for (const d of DEPARTMENTS) {
    batch.set(adminDb.collection("departments").doc(d.id), d);
    ops++;
  }
  await flush();

  for (const s of students) {
    const ref = adminDb.collection("students").doc();
    studentIds.push(ref.id);
    batch.set(ref, s);
    ops++;
    if (ops >= 450) await flush();
  }
  await flush();

  const projects = fixtureProjects(students, studentIds);
  console.log(`Writing ${projects.length} projects...`);
  for (const p of projects) {
    batch.set(adminDb.collection("projects").doc(), p);
    ops++;
    if (ops >= 450) await flush();
  }
  await flush();

  console.log("Seed complete.");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exitCode = 1;
});
