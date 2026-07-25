import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadProfilePageData } from "@/lib/data/detail.server";
import { ProfileView } from "@/components/profile/ProfileView";
import { COPY } from "@/lib/copy";

// ISR — Rewrite-architecture-plan.md §3: one Firestore read on a cache miss,
// zero on every subsequent view for an hour. Not a static shell: `id` is one
// of potentially thousands of opaque doc ids, so there's no static param list.
export const revalidate = 3600;

async function load(id: string) {
  const data = await loadProfilePageData(id);
  if (!data) notFound();
  return data;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const data = await loadProfilePageData(id);
  if (!data) return {};
  const { profile } = data;
  const title = COPY.meta.profileTitle(profile.name, profile.departmentName, profile.classYear);
  const description = COPY.meta.profileOgDescription(profile.name, profile.departmentName, profile.classYear);
  return {
    title,
    description,
    openGraph: { title, description, type: "profile" },
    twitter: { title, description, card: "summary_large_image" },
    alternates: { canonical: `/profile/${id}` },
  };
}

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profile, project } = await load(id);
  return <ProfileView student={profile} project={project} />;
}
