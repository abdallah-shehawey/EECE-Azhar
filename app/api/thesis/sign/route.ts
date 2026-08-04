import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { AuthError, requireProjectMember } from "@/lib/auth/require-admin.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { presignPut, STAGING_PREFIX } from "@/lib/thesis/r2-staging.server";
import { MAX_BYTES, MIN_BYTES, SIGN_URL_TTL, asKind, KIND_LABEL, isPublishInFlight } from "@/lib/thesis/constants";
import type { ProjectDocument } from "@/lib/schema";

// Step 1 of the upload — hands the browser a short-lived presigned PUT so the
// file goes straight to R2 and never crosses Vercel's 4.5 MB function body
// limit. THESIS_UPLOAD_SPEC.md §4.1.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    kind?: string;
    fileName?: string;
    size?: number;
  };
  const { projectId, fileName, size } = body;
  const kind = asKind(body.kind);
  const label = KIND_LABEL[kind];
  if (!projectId || !fileName || typeof size !== "number") {
    return NextResponse.json({ error: "Missing projectId, fileName or size" }, { status: 400 });
  }

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  // 12 signatures per 10 minutes: well below anything useful for farming
  // URLs, and generous enough that a flaky connection's retries don't lock
  // the student out mid-upload.
  const allowed = await rateLimit(`thesisSign_${auth.user.uid}`, 12, 10 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many upload attempts. Try again in a few minutes." }, { status: 429 });
  }

  const doc = auth.project[kind] as ProjectDocument | undefined;
  if (isPublishInFlight(doc)) {
    return NextResponse.json(
      { error: `This ${label} is being published right now. Wait for it to finish.` },
      { status: 409 }
    );
  }

  if (!/\.pdf$/i.test(fileName)) {
    return NextResponse.json({ error: `The ${label} must be a PDF file.` }, { status: 400 });
  }
  if (size > MAX_BYTES) return NextResponse.json({ error: "File too large. Maximum is 100 MB." }, { status: 400 });
  if (size < MIN_BYTES) {
    return NextResponse.json({ error: "File too small — it looks empty or incomplete." }, { status: 400 });
  }

  // Never derived from the user's filename — that's attacker-controlled text.
  const r2Key = `${STAGING_PREFIX}${crypto.randomUUID()}.pdf`;

  try {
    const uploadUrl = await presignPut(r2Key, SIGN_URL_TTL);
    return NextResponse.json({ success: true, uploadUrl, r2Key, expiresIn: SIGN_URL_TTL });
  } catch (e) {
    console.error("thesis/sign error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not start the upload. Try again." }, { status: 500 });
  }
}
