import { NextResponse } from "next/server";
import { AuthError, requireUser } from "@/lib/auth/require-admin.server";
import { rateLimit } from "@/lib/rate-limit.server";
import { markDirty } from "@/lib/publish-queue.server";
import type { Gender } from "@/lib/schema";

// The one hook a direct client-side Firestore write needs into the publish
// pipeline (Rewrite-architecture-plan.md §5.5) — a self-edit to name/photo/
// tracks is allowed straight through firestore.rules (no admin step), but
// still has to land on the R2 shard eventually, and only a dirty marker gets
// it there. Any signed-in user may call this: it only queues a recompute
// from Firestore truth (self-healing, idempotent), never trusts anything
// about WHAT changed, so there's nothing sensitive to authorize beyond
// "is signed in" + a light rate limit against spam.
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const allowed = await rateLimit(`markDirty_${user.uid}`, 20, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const body = (await request.json().catch(() => ({}))) as {
    gender?: Gender;
    classYear?: string;
    department?: string;
  };
  if (!body.gender || !body.classYear || !body.department) {
    return NextResponse.json({ error: "Missing gender, classYear or department" }, { status: 400 });
  }

  await markDirty({ gender: body.gender, classYear: body.classYear, department: body.department });
  return NextResponse.json({ success: true });
}
