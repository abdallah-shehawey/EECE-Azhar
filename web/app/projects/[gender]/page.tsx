import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GENDER_SLUGS, genderFromSlug, genderLabel } from "@/lib/site";
import { COPY } from "@/lib/copy";
import { ProjectsClient } from "@/components/projects/ProjectsClient";
import { PublicHeader } from "@/components/layout/PublicHeader";

export function generateStaticParams() {
  return GENDER_SLUGS.map((gender) => ({ gender }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gender: string }>;
}): Promise<Metadata> {
  const { gender: slug } = await params;
  const gender = genderFromSlug(slug);
  if (!gender) return {};
  const title = COPY.meta.projectsTitle(genderLabel(gender));
  return {
    title,
    openGraph: { title },
    twitter: { title },
    alternates: { canonical: `/projects/${slug}` },
  };
}

export default async function ProjectsPage({
  params,
}: {
  params: Promise<{ gender: string }>;
}) {
  const { gender: slug } = await params;
  const gender = genderFromSlug(slug);
  if (!gender) notFound();

  return (
    <>
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-6 py-10">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-50">{COPY.projects.title}</h1>
          <p className="mt-1 text-sm text-zinc-500">{COPY.projects.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>}>
          <ProjectsClient gender={gender} />
        </Suspense>
      </main>
    </>
  );
}
