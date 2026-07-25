import { NextResponse } from "next/server";
import { notifyAdmin, type NotifyPayload } from "@/lib/notify.server";

// No auth check, matching the old api/notify.js — this only ever sends a
// courtesy email to the admin's own inbox, never reads or writes anything,
// so there's nothing here worth gating behind a token.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as NotifyPayload | null;
  if (!body || !body.type) return NextResponse.json({ error: "Missing type" }, { status: 400 });
  await notifyAdmin(body);
  return NextResponse.json({ success: true });
}
