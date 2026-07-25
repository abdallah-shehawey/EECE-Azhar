import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadProjectPageData } from "@/lib/data/detail.server";
import { ProjectView } from "@/components/projects/ProjectView";
import { COPY } from "@/lib/copy";

// Slug is decorative and ignored on read, same as /profile/[id]/[slug].
export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; slug: string }>;
}): Promise<Metadata> {
  const { id, slug } = await params;
  const project = await loadProjectPageData(id);
  if (!project) return {};
  const title = COPY.meta.projectTitle(project.name, project.departmentName, project.classYear);
  const description = COPY.meta.projectOgDescription(
    project.name,
    project.team.length,
    project.departmentName,
    project.classYear
  );
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { title, description, card: "summary_large_image" },
    alternates: { canonical: `/project/${id}/${slug}` },
  };
}

export default async function ProjectSlugPage({ params }: { params: Promise<{ id: string; slug: string }> }) {
  const { id } = await params;
  const project = await loadProjectPageData(id);
  if (!project) notFound();
  return <ProjectView project={project} />;
}
