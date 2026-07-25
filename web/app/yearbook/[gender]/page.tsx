import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { GENDER_SLUGS, genderFromSlug, genderLabel } from "@/lib/site";
import { COPY } from "@/lib/copy";
import { YearbookClient } from "@/components/yearbook/YearbookClient";
import { PublicHeader } from "@/components/layout/PublicHeader";

// Static shell — no Firestore, no per-request server work
// (Rewrite-architecture-plan.md §3). Only "boys" and "girls" ever exist, so
// this fully prerenders at build time.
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
  // content-plan.md §5 — the per-filter (dept/year) title is set client-side
  // once the filter is known; this static shell only carries the campus-level
  // title, generated from scope, never baked in (§2's scope rule).
  const campus = genderLabel(gender);
  const title = COPY.meta.yearbookTitle(campus);
  return {
    title,
    openGraph: { title },
    twitter: { title },
    alternates: { canonical: `/yearbook/${slug}` },
  };
}

export default async function YearbookPage({
  params,
}: {
  params: Promise<{ gender: string }>;
}) {
  const { gender: slug } = await params;
  const gender = genderFromSlug(slug);
  if (!gender) notFound();

  const campus = genderLabel(gender);

  return (
    <>
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-6 py-10">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-50">{COPY.yearbook.title({})}</h1>
          <p className="mt-1 text-sm text-zinc-500">{COPY.yearbook.subtitle(campus)}</p>
        </div>
        <Suspense fallback={<p className="text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>}>
          <YearbookClient gender={gender} />
        </Suspense>
      </main>
    </>
  );
}
