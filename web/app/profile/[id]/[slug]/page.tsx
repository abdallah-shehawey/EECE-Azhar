import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadProfilePageData } from "@/lib/data/detail.server";
import { ProfileView } from "@/components/profile/ProfileView";
import { COPY } from "@/lib/copy";

// The slug segment is decorative and ignored on read (Rewrite-architecture-
// plan.md §4.2) — this exists only so a shared link with the person's name
// in it keeps working after they rename, without a redirect or a second
// lookup table.
export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; slug: string }>;
}): Promise<Metadata> {
  const { id, slug } = await params;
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
    alternates: { canonical: `/profile/${id}/${slug}` },
  };
}

export default async function ProfileSlugPage({ params }: { params: Promise<{ id: string; slug: string }> }) {
  const { id } = await params;
  const data = await loadProfilePageData(id);
  if (!data) notFound();
  return <ProfileView student={data.profile} project={data.project} />;
}
