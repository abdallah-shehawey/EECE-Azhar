import { NextResponse } from "next/server";
import { AuthError, isAdmin, requireProjectMember } from "@/lib/auth/require-admin.server";
import { del, head, isStagingKey, looksLikePdf, readHeadBytes } from "@/lib/thesis/r2-staging.server";
import { setProjectDoc } from "@/lib/thesis/project-doc.server";
import { appendProjectAudit, resolveActor } from "@/lib/projects/audit.server";
import { asKind, safeDisplayName, KIND_LABEL, KIND_NOUN, MAX_BYTES, MIN_BYTES, LICENSES } from "@/lib/thesis/constants";
import { notifyAdmin } from "@/lib/notify.server";
import type { ProjectDocument } from "@/lib/schema";

// Step 2 — the browser finished its PUT to R2; this decides whether what
// actually landed is acceptable, and only then records it. Everything here
// re-checks facts the client asserted in /sign, since between then and now
// the client controlled the bytes. THESIS_UPLOAD_SPEC.md §4.3.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    kind?: string;
    r2Key?: string;
    fileName?: string;
    license?: string;
  };
  const { projectId, r2Key, fileName, license } = body;
  const kind = asKind(body.kind);
  if (!projectId || !r2Key) return NextResponse.json({ error: "Missing projectId or r2Key" }, { status: 400 });

  // A key that isn't ours is refused before any R2 call — otherwise a caller
  // could pass an unrelated key and have us validate-then-delete it.
  if (!isStagingKey(r2Key)) return NextResponse.json({ error: "Invalid upload reference" }, { status: 400 });

  let auth;
  try {
    auth = await requireProjectMember(request, projectId);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const prevKey = (auth.project[kind] as ProjectDocument | undefined)?.r2Key;

  let meta;
  try {
    meta = await head(r2Key);
  } catch {
    return NextResponse.json({ error: "Upload not found. Please try uploading again." }, { status: 400 });
  }

  const reject = async (message: string) => {
    try {
      await del(r2Key);
    } catch (e) {
      console.warn("commit cleanup failed:", e instanceof Error ? e.message : e);
    }
    return NextResponse.json({ error: message }, { status: 400 });
  };

  if (meta.size > MAX_BYTES) return reject("File too large. Maximum is 100 MB.");
  if (meta.size < MIN_BYTES) return reject("File too small — it looks empty or incomplete.");

  let firstBytes;
  try {
    firstBytes = await readHeadBytes(r2Key, 8);
  } catch {
    return reject("Could not read the uploaded file. Please try again.");
  }
  // The real check — a .exe or .docx renamed to .pdf dies here.
  if (!looksLikePdf(firstBytes)) return reject("That file is not a real PDF.");

  const doc: ProjectDocument = {
    status: "pending",
    fileName: safeDisplayName(fileName),
    sizeBytes: meta.size,
    r2Key,
    doi: "",
    zenodoUrl: "",
    zenodoRecordId: "",
    archiveUrl: "",
    archiveIdentifier: "",
    downloadUrl: "",
    license: license && LICENSES.has(license) ? license : "CC BY 4.0",
    uploadedByUid: auth.user.uid,
    uploadedByName: auth.user.email ?? "",
    uploadedAt: Date.now(),
    approvedByUid: "",
    approvedAt: 0,
    error: "",
  };

  try {
    await setProjectDoc(projectId, kind, doc);

    // Drop the superseded staging object only AFTER the new record is safely
    // written — reversing that order risks deleting a book the database
    // still points at if the write then failed.
    if (prevKey && prevKey !== r2Key && isStagingKey(prevKey)) {
      try {
        await del(prevKey);
      } catch (e) {
        console.warn("old staging cleanup failed:", e instanceof Error ? e.message : e);
      }
    }

    const actor = await resolveActor(auth.user, await isAdmin(auth.user));
    await appendProjectAudit({
      projectId,
      actor,
      action: `${kind}-upload`,
      changes: [
        {
          field: `${KIND_LABEL[kind][0].toUpperCase()}${KIND_LABEL[kind].slice(1)}`,
          from: (auth.project[kind] as ProjectDocument | undefined)?.fileName ?? "",
          to: doc.fileName ?? "",
        },
      ],
    });

    // A courtesy notice, not a request for approval — the browser starts
    // publishing the moment this response lands. Names the person and the
    // project, not a raw uid and a collection key: the admin reading this on a
    // phone shouldn't have to look either of them up.
    await notifyAdmin({
      type: "document",
      name: actor.name || actor.email,
      kind: KIND_NOUN[kind],
      project: (auth.project.name as string | undefined) ?? undefined,
    });

    return NextResponse.json({ success: true, kind, doc });
  } catch (e) {
    console.error("thesis/commit error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not save the upload. Try again." }, { status: 500 });
  }
}
