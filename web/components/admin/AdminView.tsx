"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/hooks/useAuth";
import { COPY } from "@/lib/copy";
import type { Pending } from "@/lib/schema";

interface DocRow {
  id: string;
  name: string;
  kind: "thesis" | "proposal";
  status: string;
  error?: string;
}

const DOC_STATUSES = ["pending", "publishing", "partial", "failed"];

export function AdminView() {
  const { user, isAdmin, loading } = useAuth();
  const [pendingList, setPendingList] = useState<(Pending & { id: string })[]>([]);
  const [docsList, setDocsList] = useState<DocRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    const q = query(collection(db, "pending"), where("status", "==", "pending"));
    return onSnapshot(q, (snap) => setPendingList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Pending) }))));
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    const rows = new Map<string, DocRow[]>();
    const unsubs = (["thesis", "proposal"] as const).map((kind) => {
      const q = query(collection(db, "projects"), where(`${kind}.status`, "in", DOC_STATUSES));
      return onSnapshot(q, (snap) => {
        rows.set(
          kind,
          snap.docs.map((d) => {
            const p = d.data();
            const doc = p[kind] as { status?: string; error?: string } | undefined;
            return { id: d.id, name: (p.name as string) ?? d.id, kind, status: doc?.status ?? "", error: doc?.error };
          })
        );
        setDocsList([...(rows.get("thesis") ?? []), ...(rows.get("proposal") ?? [])]);
      });
    });
    return () => unsubs.forEach((u) => u());
  }, [isAdmin]);

  async function authedFetch(path: string, body: unknown): Promise<Record<string, unknown>> {
    const token = await user!.getIdToken();
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((json.error as string) || "Failed");
    return json;
  }

  async function approve(id: string) {
    setBusyId(id);
    setMessage(null);
    try {
      await authedFetch("/api/admin/approve", { pendingId: id });
      setMessage(COPY.admin.approveConfirmation);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : COPY.errors.generic);
    } finally {
      setBusyId(null);
    }
  }

  async function reject(id: string) {
    setBusyId(id);
    setMessage(null);
    try {
      await authedFetch("/api/admin/reject", { pendingId: id });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : COPY.errors.generic);
    } finally {
      setBusyId(null);
    }
  }

  async function publishNow() {
    setMessage(null);
    try {
      await authedFetch("/api/admin/publish-now", {});
      setMessage("Published.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : COPY.errors.generic);
    }
  }

  async function retryDoc(id: string, kind: "thesis" | "proposal", target: "zenodo" | "ia") {
    setBusyId(`${id}-${kind}`);
    try {
      await authedFetch("/api/thesis/publish", { projectId: id, kind, target });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : COPY.errors.generic);
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <p className="p-10 text-sm text-zinc-500">{COPY.yearbook.empty.loading}</p>;
  if (!isAdmin) return <p className="p-10 text-sm text-zinc-500">Admins only.</p>;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-zinc-50">{COPY.admin.panelTitle}</h1>
        <button
          type="button"
          onClick={() => void publishNow()}
          className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 hover:text-cyan-300"
        >
          Publish now
        </button>
      </div>

      {message && <p className="text-sm text-cyan-300">{message}</p>}

      <section className="flex flex-col gap-3">
        {pendingList.length === 0 && <p className="text-sm text-zinc-500">{COPY.admin.empty}</p>}
        {pendingList.map((p) => {
          const payload = p.payload as { name?: string; department?: string; classYear?: string };
          return (
            <div key={p.id} className="flex items-center justify-between rounded-xl border border-zinc-800 p-4">
              <div>
                <p className="text-sm text-zinc-100">{payload.name ?? "—"}</p>
                <p className="text-xs text-zinc-500">
                  {p.submittedByName || p.submittedByEmail} · {payload.department} · {payload.classYear}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => void approve(p.id)}
                  className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {COPY.admin.approve}
                </button>
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => void reject(p.id)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-red-500 hover:text-red-300 disabled:opacity-50"
                >
                  {COPY.admin.reject}
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-zinc-100">{COPY.admin.documents.panelTitle}</h2>
        {docsList.length === 0 && <p className="text-sm text-zinc-500">{COPY.admin.empty}</p>}
        {docsList.map((d) => (
          <div key={`${d.id}-${d.kind}`} className="flex items-center justify-between rounded-xl border border-zinc-800 p-4">
            <div>
              <p className="text-sm text-zinc-100">
                {d.name} · {d.kind}
              </p>
              <p className="text-xs text-zinc-500">
                {d.status}
                {d.error ? ` — ${d.error}` : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={busyId === `${d.id}-${d.kind}`}
              onClick={() => void retryDoc(d.id, d.kind, d.status === "partial" ? "ia" : "zenodo")}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-cyan-500 disabled:opacity-50"
            >
              {COPY.admin.documents.retry}
            </button>
          </div>
        ))}
      </section>
    </main>
  );
}
