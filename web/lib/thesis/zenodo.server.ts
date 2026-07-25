import "server-only";

// Zenodo deposition + publish — ported from api/_lib/zenodo.js.
//
// Zenodo is the PRIMARY destination: it mints a DOI, the single most
// valuable thing this feature produces. Internet Archive is the mirror
// (lib/thesis/archive.server.ts).
//
// ⚠️ A published Zenodo record CANNOT be deleted — only new versions can be
// added. env.zenodo.sandbox routes to sandbox.zenodo.org while testing;
// flipping it to production is permanent for anything published after.
import { env } from "@/lib/env.server";
import type { Project, ProjectDocument } from "@/lib/schema";

function site(): string {
  return env.zenodo.sandbox ? "https://sandbox.zenodo.org" : "https://zenodo.org";
}
function api(): string {
  return `${site()}/api`;
}
function token(): string {
  if (!env.zenodo.token) throw new Error("Missing ZENODO_TOKEN");
  return env.zenodo.token;
}

interface ZenodoDeposition {
  id: number;
  doi?: string;
  metadata?: { doi?: string };
  links?: { bucket?: string; record_html?: string; html?: string };
}

async function zfetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${api()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, ...(init.headers ?? {}) },
  });
  const text = await r.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page */
  }
  if (!r.ok) {
    const j = json as { errors?: { field: string; message: string }[]; message?: string } | null;
    const detail = j?.errors
      ? j.errors.map((e) => `${e.field}: ${e.message}`).join("; ")
      : (j?.message ?? text.slice(0, 200));
    throw new Error(`Zenodo ${r.status}: ${detail}`);
  }
  return json as T;
}

const LICENSE_ID: Record<string, string> = {
  "CC BY 4.0": "cc-by-4.0",
  "CC BY-NC 4.0": "cc-by-nc-4.0",
  "CC BY-SA 4.0": "cc-by-sa-4.0",
  "All rights reserved": "other-closed",
};

const PUBLICATION_TYPE: Record<string, string> = { thesis: "thesis", proposal: "proposal" };

function buildMetadata(project: Project, doc: ProjectDocument, kind: "thesis" | "proposal") {
  const creators = project.team
    .map((m) => m.name.trim())
    .filter(Boolean)
    .map((name) => ({ name, affiliation: "Al-Azhar University" }));
  if (creators.length === 0) {
    creators.push({ name: project.department || "Al-Azhar University", affiliation: "Al-Azhar University" });
  }

  const license = LICENSE_ID[doc.license ?? ""] ?? "cc-by-4.0";
  const closed = license === "other-closed";

  return {
    metadata: {
      upload_type: "publication",
      publication_type: PUBLICATION_TYPE[kind] ?? "thesis",
      title: kind === "proposal" ? `${project.name} — Project proposal` : project.name,
      description: (
        (kind === "proposal" ? "Project proposal. " : "") +
        (project.description || "Final year project, Faculty of Engineering, Al-Azhar University.")
      ).slice(0, 4000),
      creators,
      keywords: ["final year project", "graduation project", kind === "proposal" ? "proposal" : "thesis", project.department, ...(project.tracks ?? [])].filter(Boolean),
      // "closed" would make the file unreadable, defeating archival; the
      // licence governs reuse, not visibility, so even "all rights reserved" ships open-access.
      access_right: "open",
      license: closed ? "cc-by-nc-nd-4.0" : license,
      communities: env.zenodo.community ? [{ identifier: env.zenodo.community }] : undefined,
      contributors: project.supervisor
        ? [{ name: project.supervisor, type: "Supervisor", affiliation: "Al-Azhar University" }]
        : undefined,
      publication_date: new Date().toISOString().slice(0, 10),
      language: "eng",
    },
  };
}

export interface ZenodoPublishResult {
  doi: string;
  zenodoRecordId: string;
  zenodoUrl: string;
  downloadUrl: string;
}

export async function publishToZenodo(params: {
  project: Project;
  doc: ProjectDocument;
  kind: "thesis" | "proposal";
  stream: ReadableStream;
  size: number;
}): Promise<ZenodoPublishResult> {
  const { project, doc, kind, stream, size } = params;

  // 1. Empty deposition — gives us the bucket URL to PUT the file into.
  const dep = await zfetch<ZenodoDeposition>("/deposit/depositions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const bucket = dep.links?.bucket;
  if (!bucket) throw new Error("Zenodo did not return a bucket URL");

  // 2. File — a raw PUT, no multipart wrapper. Content-Type MUST be
  // application/octet-stream; Zenodo's bucket endpoint 415s on anything else,
  // even the honest application/pdf. The stored/served file is still a PDF —
  // this header only describes the transfer.
  const fileName = (doc.fileName ?? "thesis.pdf").replace(/[^\w.\- ]+/g, "_");
  const put = await fetch(`${bucket}/${encodeURIComponent(fileName)}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token()}`,
      "Content-Type": "application/octet-stream",
      ...(size ? { "Content-Length": String(size) } : {}),
    },
    body: stream,
    duplex: "half",
  } as RequestInit);
  if (!put.ok) {
    const t = await put.text();
    throw new Error(`Zenodo file upload ${put.status}: ${t.slice(0, 200)}`);
  }

  // 3. Metadata.
  await zfetch(`/deposit/depositions/${dep.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildMetadata(project, doc, kind)),
  });

  // 4. Publish — irreversible. Everything above is a draft until this line.
  const published = await zfetch<ZenodoDeposition>(`/deposit/depositions/${dep.id}/actions/publish`, {
    method: "POST",
  });

  return {
    doi: published.doi ?? published.metadata?.doi ?? "",
    zenodoRecordId: String(published.id ?? dep.id),
    zenodoUrl: published.links?.record_html ?? published.links?.html ?? `${site()}/records/${published.id ?? dep.id}`,
    downloadUrl: `${site()}/records/${published.id ?? dep.id}/files/${encodeURIComponent(fileName)}?download=1`,
  };
}
