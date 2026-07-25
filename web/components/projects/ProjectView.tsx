"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { COPY } from "@/lib/copy";
import { ThesisDocumentPanel } from "@/components/thesis/ThesisDocumentPanel";
import type { ProjectDocument } from "@/lib/schema";

export interface ProjectViewTeamMember {
  studentId: string;
  name: string;
  leader: boolean;
}

export interface ProjectViewData {
  id: string;
  name: string;
  category: string;
  icon?: string;
  departmentName: string;
  classYear: string;
  tracks: string[];
  description: string;
  repo?: string;
  supervisor?: string;
  team: ProjectViewTeamMember[];
  memberUids: Record<string, true>;
  thesis?: ProjectDocument;
  proposal?: ProjectDocument;
}

export function ProjectView({ project }: { project: ProjectViewData }) {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const canEdit = isAdmin || (!!user && project.memberUids?.[user.uid] === true);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-10">
      <button
        type="button"
        onClick={() => router.back()}
        className="w-fit text-sm text-zinc-500 hover:text-zinc-300"
      >
        ← {COPY.profile.back}
      </button>

      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-3xl" aria-hidden>
            {project.icon || "🎓"}
          </span>
          <div>
            <h1 className="text-xl font-semibold text-zinc-50">{project.name}</h1>
            <p className="text-sm text-zinc-500">
              {project.category} · {project.departmentName} · Class of {project.classYear}
            </p>
          </div>
        </div>
        {canEdit && (
          <Link
            href={`/portal/projects/${project.id}/edit`}
            className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300"
          >
            Edit project
          </Link>
        )}
      </div>

      {project.tracks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {project.tracks.map((t) => (
            <span key={t} className="rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-300">
              {t}
            </span>
          ))}
        </div>
      )}

      <p className="whitespace-pre-wrap text-sm text-zinc-300">{project.description}</p>

      {project.supervisor && (
        <p className="text-sm text-zinc-500">{COPY.projects.supervisor(project.supervisor)}</p>
      )}

      {project.repo && (
        <a
          href={project.repo}
          target="_blank"
          rel="noopener noreferrer"
          className="w-fit text-sm text-cyan-400 hover:text-cyan-300"
        >
          Repository ↗
        </a>
      )}

      <div>
        <h2 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">
          {project.team.length === 1 ? COPY.projects.teamLabelOne : COPY.projects.teamLabel}
        </h2>
        <div className="mt-2 flex flex-col gap-1">
          {project.team.map((m) => (
            <Link
              key={m.studentId}
              href={`/profile/${m.studentId}`}
              className="text-sm text-zinc-300 hover:text-cyan-300"
            >
              {m.name}
              {m.leader && <span className="ml-2 text-xs text-zinc-500">Team lead</span>}
            </Link>
          ))}
        </div>
      </div>

      <ThesisDocumentPanel
        projectId={project.id}
        kind="thesis"
        doc={project.thesis}
        canEdit={canEdit}
        isNewProject={false}
      />
      <ThesisDocumentPanel
        projectId={project.id}
        kind="proposal"
        doc={project.proposal}
        canEdit={canEdit}
        isNewProject={false}
      />
    </main>
  );
}
