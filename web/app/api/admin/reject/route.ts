import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { adminDb } from "@/lib/firebase/admin";
import { deleteObject, headObject, stagingKey } from "@/lib/photo-upload/staging.server";
import type { Pending } from "@/lib/schema";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const { pendingId, reason } = (await request.json().catch(() => ({}))) as {
    pendingId?: string;
    reason?: string;
  };
  if (!pendingId) return NextResponse.json({ error: "Missing pendingId" }, { status: 400 });

  const pendingRef = adminDb.collection("pending").doc(pendingId);
  const snap = await pendingRef.get();
  if (!snap.exists) return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  const pending = snap.data() as Pending;
  if (pending.status !== "pending") return NextResponse.json({ error: "Already resolved" }, { status: 409 });

  // Clean up any staged photo — nothing will ever reference it now.
  for (const size of ["thumb", "full"] as const) {
    const key = stagingKey(pendingId, size);
    try {
      await headObject(key);
      await deleteObject(key);
    } catch {
      // wasn't there — fine
    }
  }

  await pendingRef.update({
    status: "rejected",
    reviewNote: String(reason || "").slice(0, 300),
    updatedAt: Date.now(),
  });

  return NextResponse.json({ success: true });
}
