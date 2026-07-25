import { Suspense } from "react";
import type { Metadata } from "next";
import { ProjectEditor } from "@/components/projects/ProjectEditor";

export const metadata: Metadata = { title: "New project — Azhar Engineers", robots: { index: false } };

export default function NewProjectPage() {
  return (
    <Suspense fallback={<p className="p-10 text-sm text-zinc-500">Loading…</p>}>
      <ProjectEditor mode="create" />
    </Suspense>
  );
}
