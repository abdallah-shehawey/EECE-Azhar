import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { presignGet, isStagingKey } from "@/lib/thesis/r2-staging.server";
import { getProject } from "@/lib/thesis/project-doc.server";
import { asKind, PREVIEW_URL_TTL } from "@/lib/thesis/constants";
import type { ProjectDocument } from "@/lib/schema";

// ADMIN ONLY — a 15-minute signed GET so the admin can actually read the PDF
// while triaging the documents queue. Short TTL: this is the only route by
// which an unpublished document can be read at all.
export async function POST(request: Request) {
  try {
    await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const body = (await request.json().catch(() => ({}))) as { projectId?: string; kind?: string };
  const { projectId } = body;
  const kind = asKind(body.kind);
  if (!projectId) return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

  const project = await getProject(projectId);
  const doc = project?.[kind] as ProjectDocument | undefined;
  if (!doc?.r2Key || !isStagingKey(doc.r2Key)) {
    return NextResponse.json({ error: "No staged file to preview" }, { status: 404 });
  }

  const url = await presignGet(doc.r2Key, PREVIEW_URL_TTL);
  return NextResponse.json({ success: true, url, expiresIn: PREVIEW_URL_TTL });
}
