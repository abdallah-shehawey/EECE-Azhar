"use client";

// The thesis/proposal section — THESIS_UPLOAD_SPEC.md §5, folded into the
// project detail page (and, in the editor, the project-edit page). Chains
// sign -> XHR PUT -> commit -> publish(zenodo) -> publish(ia) itself; there
// is no separate admin approval step (the shipped design lets a team publish
// its own work — see app/api/thesis/publish/route.ts's comment).
import { useEffect, useRef, useState, type DragEvent } from "react";
import { doc as fsDoc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/hooks/useAuth";
import { COPY } from "@/lib/copy";
import type { ProjectDocument } from "@/lib/schema";

type Kind = "thesis" | "proposal";
type LocalPhase = "idle" | "uploading" | "publishing";

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  return res.json().catch(() => ({}));
}

export function ThesisDocumentPanel({
  projectId,
  kind,
  doc: initialDoc,
  canEdit,
  isNewProject,
}: {
  projectId: string;
  kind: Kind;
  doc?: ProjectDocument;
  canEdit: boolean;
  isNewProject: boolean;
}) {
  const { user } = useAuth();
  const [doc, setDocState] = useState<ProjectDocument | undefined>(initialDoc);
  const [phase, setPhase] = useState<LocalPhase>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const pendingKeyRef = useRef<string | null>(null);

  useEffect(() => {
    return onSnapshot(fsDoc(db, "projects", projectId), (snap) => {
      const data = snap.data();
      if (data) setDocState(data[kind] as ProjectDocument | undefined);
    });
  }, [projectId, kind]);

  const status = doc?.status || "";
  const label = COPY.thesis.label[kind];

  async function authedFetch(path: string, body: unknown): Promise<Record<string, unknown>> {
    if (!user) throw new Error(COPY.errors.signInRequired);
    const token = await user.getIdToken();
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const json = await parseJson(res);
    if (!res.ok) throw new Error((json.error as string) || COPY.errors.generic);
    return json;
  }

  async function publishBoth() {
    setPhase("publishing");
    try {
      await authedFetch("/api/thesis/publish", { projectId, kind, target: "zenodo" });
    } catch (e) {
      setError(e instanceof Error ? e.message : COPY.errors.generic);
      setPhase("idle");
      return;
    }
    // IA is a mirror — its failure leaves status "partial" server-side,
    // which already has its own Retry affordance, so it isn't fatal here.
    await authedFetch("/api/thesis/publish", { projectId, kind, target: "ia" }).catch(() => {});
    setPhase("idle");
  }

  async function retry(target: "zenodo" | "ia") {
    setError(null);
    setPhase("publishing");
    try {
      await authedFetch("/api/thesis/publish", { projectId, kind, target });
    } catch (e) {
      setError(e instanceof Error ? e.message : COPY.errors.generic);
    }
    setPhase("idle");
  }

  async function upload(file: File) {
    setError(null);
    if (!/\.pdf$/i.test(file.name)) {
      setError(`The ${label} must be a PDF file.`);
      return;
    }
    if (file.size > 30 * 1024 * 1024) setError(COPY.thesis.sizeWarning); // non-blocking

    setPhase("uploading");
    setProgress(0);
    try {
      const signed = await authedFetch("/api/thesis/sign", {
        projectId,
        kind,
        fileName: file.name,
        size: file.size,
      });
      const uploadUrl = signed.uploadUrl as string;
      const r2Key = signed.r2Key as string;
      pendingKeyRef.current = r2Key;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open("PUT", uploadUrl);
        xhr.setRequestHeader("Content-Type", "application/pdf");
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Upload failed")));
        xhr.onerror = () => reject(new Error("Upload failed"));
        xhr.onabort = () => reject(new Error("cancelled"));
        xhr.send(file);
      });

      await authedFetch("/api/thesis/commit", { projectId, kind, r2Key, fileName: file.name });
      pendingKeyRef.current = null;
      setProgress(null);
      void publishBoth();
    } catch (e) {
      setProgress(null);
      setPhase("idle");
      const message = e instanceof Error ? e.message : COPY.errors.generic;
      if (message !== "cancelled") setError(message);
      if (pendingKeyRef.current) {
        const key = pendingKeyRef.current;
        pendingKeyRef.current = null;
        void authedFetch("/api/thesis/abort", { projectId, kind, r2Key: key }).catch(() => {});
      }
    }
  }

  function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void upload(file);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) void upload(file);
  }

  // A stranger sees the section only once it has something to show.
  if (!canEdit && status !== "published" && status !== "partial") return null;

  return (
    <div className="rounded-xl border border-zinc-800 p-5">
      <h2 className="mb-3 text-xs font-medium tracking-wide text-zinc-500 uppercase">{label}</h2>

      {error && <p className="mb-3 text-xs text-amber-400">{error}</p>}

      {phase === "uploading" && (
        <div className="flex flex-col gap-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full bg-cyan-500 transition-all" style={{ width: `${progress ?? 0}%` }} />
          </div>
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>{COPY.thesis.uploading} {progress ?? 0}%</span>
            <button type="button" onClick={() => xhrRef.current?.abort()} className="text-zinc-400 hover:text-zinc-200">
              {COPY.thesis.cancel}
            </button>
          </div>
        </div>
      )}

      {phase !== "uploading" && (status === "publishing" || phase === "publishing") && (
        <Chip color="amber">{COPY.thesis.publishing}</Chip>
      )}

      {phase === "idle" && status !== "publishing" && (status === "published" || status === "partial") && (
        <div className="flex flex-col gap-2">
          <Chip color={status === "published" ? "green" : "amber"}>
            {status === "published" ? COPY.thesis.published : COPY.thesis.partial}
          </Chip>
          <p className="text-sm text-zinc-300">{doc?.fileName}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {doc?.zenodoUrl && (
              <a href={doc.zenodoUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:text-cyan-300">
                Read on Zenodo{doc.doi ? ` · ${doc.doi}` : ""}
              </a>
            )}
            {doc?.archiveUrl && (
              <a href={doc.archiveUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:text-cyan-300">
                Mirror on Internet Archive
              </a>
            )}
            {doc?.downloadUrl && (
              <a href={doc.downloadUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-400 hover:text-cyan-300">
                Download PDF
              </a>
            )}
          </div>
          {status === "partial" && canEdit && (
            <button type="button" onClick={() => retry("ia")} className="w-fit text-xs text-zinc-400 hover:text-zinc-200">
              {COPY.admin.documents.retry} the archive.org mirror
            </button>
          )}
          {canEdit && <FilePicker onChange={onFileChosen} label={COPY.thesis.replace} />}
        </div>
      )}

      {phase === "idle" && status === "failed" && canEdit && (
        <div className="flex flex-col gap-2">
          <Chip color="red">{COPY.thesis.failed}</Chip>
          {doc?.error && <p className="text-xs text-red-400">{doc.error}</p>}
          <button
            type="button"
            onClick={() => retry(doc?.doi ? "ia" : "zenodo")}
            className="w-fit rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500"
          >
            {COPY.admin.documents.retry}
          </button>
        </div>
      )}

      {phase === "idle" && status === "pending" && <Chip color="amber">{COPY.thesis.pending}</Chip>}

      {phase === "idle" && !status && canEdit && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-zinc-700 p-6 text-center"
        >
          <span className="text-2xl" aria-hidden>
            📕
          </span>
          <p className="text-sm text-zinc-300">{COPY.thesis.none.title}</p>
          <p className="text-xs text-zinc-500">{COPY.thesis.none.hint}</p>
          <FilePicker onChange={onFileChosen} label={COPY.thesis.none.browse} />
          {isNewProject && <p className="text-xs text-zinc-600">{COPY.thesis.none.newProjectHint}</p>}
        </div>
      )}
    </div>
  );
}

function Chip({ color, children }: { color: "green" | "amber" | "red"; children: React.ReactNode }) {
  const colors = {
    green: "bg-emerald-500/10 text-emerald-300",
    amber: "bg-amber-500/10 text-amber-300",
    red: "bg-red-500/10 text-red-300",
  } as const;
  return <span className={`w-fit rounded-full px-2.5 py-1 text-xs ${colors[color]}`}>{children}</span>;
}

function FilePicker({ onChange, label }: { onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; label: string }) {
  return (
    <label className="w-fit cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300">
      {label}
      <input type="file" accept="application/pdf" className="hidden" onChange={onChange} />
    </label>
  );
}
