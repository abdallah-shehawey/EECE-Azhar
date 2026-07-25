import Link from "next/link";
import { SITE_NAME } from "@/lib/site";
import { COPY } from "@/lib/copy";
import { PublicHeader } from "@/components/layout/PublicHeader";

const SCOPES = [
  { slug: "boys", label: COPY.yearbook.campusTabs.boys },
  { slug: "girls", label: COPY.yearbook.campusTabs.girls },
] as const;

const CARDS = [COPY.home.cards.yearbook, COPY.home.cards.projects, COPY.home.cards.profile];

export default function Home() {
  return (
    <>
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center gap-12 px-6 py-20 text-center">
      <div>
        <p className="mb-3 text-sm font-medium tracking-wide text-cyan-400 uppercase">{SITE_NAME}</p>
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">{COPY.home.heroTitle}</h1>
        <p className="mx-auto mt-4 max-w-xl text-zinc-400">{COPY.home.heroSubtitle}</p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/yearbook/boys"
            className="rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-cyan-400"
          >
            {COPY.home.ctaYearbook}
          </Link>
          <Link
            href="/projects/boys"
            className="rounded-lg border border-zinc-700 px-5 py-2.5 text-sm text-zinc-200 transition-colors hover:border-cyan-500 hover:text-cyan-300"
          >
            {COPY.home.ctaProjects}
          </Link>
        </div>

        {/* content-plan.md §4.2 — the one sentence that tells a past graduate
            this site is about them, not just this year's class. Links to
            /portal rather than checking auth state here, so the home page
            never needs the Firebase client SDK (see PublicHeader.tsx). */}
        <Link href="/portal" prefetch={false} className="mt-6 block text-sm text-zinc-500 hover:text-zinc-300">
          {COPY.home.signedOutLine}
        </Link>
      </div>

      <div className="grid w-full gap-4 sm:grid-cols-3">
        {CARDS.map((card) => (
          <div key={card.title} className="flex flex-col gap-2 rounded-xl border border-zinc-800 p-5 text-left">
            <span className="text-2xl" aria-hidden>
              {card.icon}
            </span>
            <h2 className="text-base font-medium text-zinc-100">{card.title}</h2>
            <p className="text-sm text-zinc-400">{card.body}</p>
          </div>
        ))}
      </div>

      <div className="grid w-full gap-6 sm:grid-cols-2">
        {SCOPES.map((scope) => (
          <div key={scope.slug} className="flex flex-col gap-3 rounded-xl border border-zinc-800 p-6 text-left">
            <h2 className="text-lg font-medium text-zinc-100">{scope.label}</h2>
            <Link
              href={`/yearbook/${scope.slug}`}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 transition-colors hover:border-cyan-500 hover:text-cyan-300"
            >
              {COPY.home.ctaYearbook}
            </Link>
            <Link
              href={`/projects/${scope.slug}`}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 transition-colors hover:border-cyan-500 hover:text-cyan-300"
            >
              {COPY.home.ctaProjects}
            </Link>
          </div>
        ))}
      </div>

      <div className="w-full rounded-xl border border-zinc-800 p-6 text-left">
        <h2 className="text-base font-medium text-zinc-100">{COPY.home.howItWorks.title}</h2>
        <ol className="mt-3 flex flex-col gap-2 text-sm text-zinc-400">
          {COPY.home.howItWorks.steps.map((step, i) => (
            <li key={step} className="flex gap-3">
              <span className="text-zinc-600">{i + 1}.</span>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </main>
    </>
  );
}
