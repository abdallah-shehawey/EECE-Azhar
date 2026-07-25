import { NextResponse } from "next/server";
import { AuthError, requireProjectMember } from "@/lib/auth/require-admin.server";
import { del, isStagingKey } from "@/lib/thesis/r2-staging.server";
import { asKind } from "@/lib/thesis/constants";
import type { ProjectDocument } from "@/lib/schema";

// The user cancelled mid-upload, or closed the editor while a PUT was in
// flight — deletes the staged object so nothing is orphaned. Only ever
// touches a key that is (a) ours and (b) NOT currently referenced by the
// project record; deleting a referenced key would destroy a committed book.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    kind?: string;
    r2Key?: string;
  };
  const { projectId, r2Key } = body;
  const kind = asKind(body.kind);
  if (!projectId || !isStagingKey(r2Key)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const doc = auth.project[kind] as ProjectDocument | undefined;
  if (doc?.r2Key === r2Key) {
    return NextResponse.json({ error: "That upload is already committed — use Replace instead." }, { status: 409 });
  }

  try {
    await del(r2Key);
  } catch (e) {
    console.warn("abort delete:", e instanceof Error ? e.message : e);
  }
  return NextResponse.json({ success: true });
}
