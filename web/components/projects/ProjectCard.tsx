import Link from "next/link";
import type { ProjectCard as ProjectCardData } from "@/lib/manifest";
import { COPY } from "@/lib/copy";

export function ProjectCard({ project }: { project: ProjectCardData }) {
  return (
    <Link
      href={`/project/${project.id}`}
      // See StudentCard.tsx's comment — default prefetch would pull the
      // Firebase-carrying project-detail bundle for every visible card.
      prefetch={false}
      className="group flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition-colors hover:border-zinc-700"
    >
      <div className="flex items-center gap-3">
        <span className="text-2xl" aria-hidden>
          {project.icon || "🎓"}
        </span>
        <div>
          <p className="font-medium text-zinc-100 group-hover:text-cyan-300">{project.name}</p>
          <p className="text-xs text-zinc-500">{project.category}</p>
        </div>
      </div>
      {project.tracks.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {project.tracks.slice(0, 3).map((t) => (
            <span key={t} className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-500">
          {project.memberCount} member{project.memberCount === 1 ? "" : "s"}
        </p>
        {/* content-plan.md §4.6 — render nothing at all when there's no book:
            no badge, no gap, no placeholder. */}
        {project.hasThesis && (
          <span className="rounded-full bg-cyan-500/10 px-2 py-0.5 text-xs text-cyan-300">
            {COPY.projects.thesisBadge}
          </span>
        )}
      </div>
    </Link>
  );
}
