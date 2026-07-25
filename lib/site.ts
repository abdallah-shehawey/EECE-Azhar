// Faculty-scope-spec.md §8.4 — the product name drops the department and
// the year; per-scope titles are generated from the active scope, never
// baked into a template. Name and tagline are content-plan.md §4.1's final
// pick — Azhar Engineers, over "Yearbook" (undersells the projects half) or
// "Archive" (sounds like a filing cabinet).
import { COPY } from "./copy";
import type { Gender } from "./schema";

export const SITE_NAME = COPY.site.name;
export const UNIVERSITY_NAME = "Al-Azhar University";

// URLs use "boys" / "girls" (Faculty-scope-spec.md §2); Gender values stay
// "male" / "female" everywhere else (Firestore, R2 keys, the manifest).
// Keep the two vocabularies at this one boundary — nothing downstream of
// this file should need to know the URL spelling exists.
const SLUG_TO_GENDER: Record<string, Gender> = { boys: "male", girls: "female" };
const GENDER_TO_SLUG: Record<Gender, string> = { male: "boys", female: "girls" };

export function genderFromSlug(slug: string): Gender | null {
  return SLUG_TO_GENDER[slug] ?? null;
}

export function slugFromGender(gender: Gender): string {
  return GENDER_TO_SLUG[gender];
}

export const GENDER_SLUGS = Object.keys(SLUG_TO_GENDER) as (keyof typeof SLUG_TO_GENDER)[];

export function genderLabel(gender: Gender): string {
  return gender === "male" ? "Boys" : "Girls";
}
