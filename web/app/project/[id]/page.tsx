import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadProjectPageData } from "@/lib/data/detail.server";
import { ProjectView } from "@/components/projects/ProjectView";
import { COPY } from "@/lib/copy";

export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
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
    alternates: { canonical: `/project/${id}` },
  };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await loadProjectPageData(id);
  if (!project) notFound();
  return <ProjectView project={project} />;
}
