import type { MetadataRoute } from "next";
import { GENDER_SLUGS } from "@/lib/site";
import { fetchManifest, fetchStudentShard, fetchProjectShard } from "@/lib/client/r2-fetch";
import type { Gender } from "@/lib/schema";

// Built from the SAME static R2 projection the public grid reads — no
// Firestore, consistent with Rewrite-architecture-plan.md §1.2. At real
// scale (thousands of students) this single sitemap file will exceed the
// 50,000-URL soft limit search engines expect; split it with Next's
// generateSitemaps() at that point. Not needed yet at this site's size.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  const entries: MetadataRoute.Sitemap = [{ url: siteUrl, changeFrequency: "weekly", priority: 1 }];

  let manifest;
  try {
    manifest = await fetchManifest();
  } catch {
    return entries; // a missing/unreachable manifest must never blank the sitemap
  }

  for (const slug of GENDER_SLUGS) {
    entries.push({ url: `${siteUrl}/yearbook/${slug}`, changeFrequency: "daily", priority: 0.8 });
    entries.push({ url: `${siteUrl}/projects/${slug}`, changeFrequency: "daily", priority: 0.8 });
  }

  for (const genderKey of Object.keys(manifest.cohorts) as Gender[]) {
    for (const classYear of Object.keys(manifest.cohorts[genderKey])) {
      for (const [department, entry] of Object.entries(manifest.cohorts[genderKey][classYear])) {
        if (entry.n === 0) continue;
        const [students, projects] = await Promise.all([
          fetchStudentShard(genderKey, classYear, department, entry.rev).catch(() => []),
          fetchProjectShard(genderKey, classYear, department, entry.rev).catch(() => []),
        ]);
        for (const s of students) {
          entries.push({ url: `${siteUrl}/profile/${s.id}/${s.slug}`, changeFrequency: "monthly", priority: 0.5 });
        }
        for (const p of projects) {
          entries.push({ url: `${siteUrl}/project/${p.id}/${p.slug}`, changeFrequency: "monthly", priority: 0.5 });
        }
      }
    }
  }

  return entries;
}
