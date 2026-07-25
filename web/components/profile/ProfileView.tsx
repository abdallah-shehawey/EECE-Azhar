"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { COPY } from "@/lib/copy";
import { r2PhotoUrl, initials } from "@/lib/photo-url";
import type { SocialLinks } from "@/lib/schema";

export interface ProfileProjectSummary {
  id: string;
  name: string;
  category: string;
  icon?: string;
}

export interface ProfileData {
  id: string;
  name: string;
  photo?: string;
  color?: string;
  departmentName: string;
  classYear: string;
  tracks: string[];
  skills?: string[];
  social?: SocialLinks;
  ownerUid?: string;
}

const SOCIAL_LABELS: Record<keyof SocialLinks, string> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  instagram: "Instagram",
};

export function ProfileView({
  student,
  project,
}: {
  student: ProfileData;
  project: ProfileProjectSummary | null;
}) {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const [tab, setTab] = useState<"about" | "project">("about");
  const isOwner = !!user && user.uid === student.ownerUid;
  const photo = r2PhotoUrl(student.photo);
  const socialEntries = (Object.entries(student.social ?? {}) as [keyof SocialLinks, string][]).filter(
    ([, v]) => !!v
  );

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-10">
      <button
        type="button"
        onClick={() => router.back()}
        className="w-fit text-sm text-zinc-500 hover:text-zinc-300"
      >
        ← {COPY.profile.back}
      </button>

      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-left">
        <div
          className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full text-2xl font-semibold text-white"
          style={{ background: student.color ?? "linear-gradient(135deg, #06b6d4, #0891b2)" }}
        >
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- R2 is the only media origin, §1.2
            <img src={photo} alt={student.name} width={96} height={96} className="h-full w-full object-cover" />
          ) : (
            initials(student.name)
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <h1 className="text-xl font-semibold text-zinc-50">{student.name}</h1>
          <p className="text-sm text-zinc-400">
            {student.departmentName} · Class of {student.classYear}
          </p>
          {isOwner && (
            <Link
              href="/portal"
              className="mt-2 w-fit rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300"
            >
              {COPY.profile.editMyPage}
            </Link>
          )}
        </div>
      </div>

      <div className="flex gap-2 border-b border-zinc-900">
        {(["about", "project"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`border-b-2 px-3 py-2 text-sm transition-colors ${
              tab === t ? "border-cyan-500 text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {t === "about" ? COPY.profile.tabs.about : COPY.profile.tabs.project}
          </button>
        ))}
      </div>

      {tab === "about" && (
        <div className="flex flex-col gap-5">
          {student.tracks.length > 0 && (
            <div>
              <h2 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Tracks</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {student.tracks.map((t) => (
                  <span key={t} className="rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-300">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}

          {student.skills && student.skills.length > 0 && (
            <div>
              <h2 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Skills</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {student.skills.map((s) => (
                  <span key={s} className="rounded-full border border-zinc-800 px-3 py-1 text-sm text-zinc-400">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          {socialEntries.length > 0 && (
            <div>
              <h2 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Links</h2>
              <div className="mt-2 flex flex-wrap gap-3">
                {socialEntries.map(([key, value]) => (
                  <a
                    key={key}
                    href={value}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-cyan-400 hover:text-cyan-300"
                  >
                    {SOCIAL_LABELS[key]}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "project" &&
        (project ? (
          <Link
            href={`/project/${project.id}`}
            className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition-colors hover:border-zinc-700"
          >
            <span className="text-2xl" aria-hidden>
              {project.icon || "🎓"}
            </span>
            <div>
              <p className="font-medium text-zinc-100">{project.name}</p>
              <p className="text-xs text-zinc-500">{project.category}</p>
            </div>
          </Link>
        ) : (
          <div className="rounded-xl border border-zinc-800 p-5 text-sm text-zinc-400">
            {isAdmin ? (
              <div className="flex flex-col gap-3">
                <p>{COPY.profile.noProjectAdmin(student.name)}</p>
                <Link
                  href={`/admin/projects/new?member=${student.id}`}
                  className="w-fit rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300"
                >
                  {COPY.profile.addProjectButton}
                </Link>
              </div>
            ) : isOwner ? (
              <p>{COPY.profile.noProjectOwner}</p>
            ) : (
              <p>{COPY.profile.noProjectStranger}</p>
            )}
          </div>
        ))}
    </main>
  );
}
