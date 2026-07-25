import Link from "next/link";
import type { StudentCard as StudentCardData } from "@/lib/manifest";
import { r2PhotoUrl, initials } from "@/lib/photo-url";

export function StudentCard({ student }: { student: StudentCardData }) {
  const url = r2PhotoUrl(student.photo);
  return (
    <Link
      href={`/profile/${student.id}`}
      // Default Link prefetching would silently fetch every visible card's
      // profile bundle (which pulls in the Firebase client SDK via its
      // layout) in the background — dozens of them on one grid. That's
      // exactly the regression `npm run budget` caught: confirmed by hand,
      // the yearbook page was pulling in a 672 KB Firebase chunk purely from
      // prefetching cards' own destinations, never from anything the grid
      // itself needs.
      prefetch={false}
      className="group flex flex-col items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-center transition-colors hover:border-zinc-700"
    >
      <div
        className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full text-lg font-semibold text-white"
        style={{ background: student.color ?? "linear-gradient(135deg, #06b6d4, #0891b2)" }}
      >
        {url ? (
          // Plain <img>, not next/image: next/image routes through Vercel's
          // image optimizer by default, and R2 must be the only origin for
          // media (Rewrite-architecture-plan.md §1.2 invariant #2). The
          // publish pipeline's image step (phase 5) already serves
          // pre-sized WebP, so there's nothing for an optimizer to do here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={student.name} width={80} height={80} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          initials(student.name)
        )}
      </div>
      <div>
        <p className="font-medium text-zinc-100 group-hover:text-cyan-300">{student.name}</p>
        {student.tracks.length > 0 && (
          <p className="mt-1 text-xs text-zinc-400">{student.tracks.slice(0, 2).join(" · ")}</p>
        )}
      </div>
    </Link>
  );
}
