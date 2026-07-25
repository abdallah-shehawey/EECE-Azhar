import { Suspense } from "react";
import type { Metadata } from "next";
import { ProjectEditor } from "@/components/projects/ProjectEditor";

export const metadata: Metadata = { title: "Edit project — Azhar Engineers", robots: { index: false } };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<p className="p-10 text-sm text-zinc-500">Loading…</p>}>
      <ProjectEditor mode="edit" projectId={id} />
    </Suspense>
  );
}
