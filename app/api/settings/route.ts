import { NextResponse } from "next/server";
import { AuthError, requireAdmin } from "@/lib/auth/require-admin.server";
import { getSiteSettings, setAutoApprove } from "@/lib/settings.server";

// The public face of settings/site.
//
// GET is unauthenticated on purpose: it carries one boolean of site POLICY,
// nothing about anyone, and the whole front end needs it to know which of the
// two registration flows to draw. Serving it from here rather than letting
// the client read Firestore directly is what keeps firestore.rules denying
// the collection outright, and what keeps a page load off Firestore entirely
// — the CDN answers almost every one of these.
//
// It is a HINT, never the boundary. Nothing may be published because a client
// said auto-approve was on: /api/students/self-submit, /api/projects/create
// and /api/projects/[id]/join each re-read settings/site server-side and
// enforce it themselves. Flipping this response would change what the UI
// offers and nothing about what the server accepts.

// Without this the handler is a static, build-time-evaluated response, which
// would pin the flag to whatever it was when the deploy was built — the
// toggle would appear to do nothing until the next deploy.
export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await getSiteSettings();
  return NextResponse.json(
    { autoApprove: settings.autoApprove, updatedAt: settings.updatedAt },
    {
      headers: {
        // Half a minute of CDN cache: long enough that a burst of visitors
        // costs one Firestore read between them, short enough that a toggle
        // reaches everyone quickly. The admin panel appends a cache-buster
        // so IT always sees the true current value (see portal.js).
        "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=300",
      },
    }
  );
}

export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  const body = (await request.json().catch(() => ({}))) as { autoApprove?: unknown };
  if (typeof body.autoApprove !== "boolean") {
    return NextResponse.json({ error: "autoApprove must be true or false" }, { status: 400 });
  }

  const settings = await setAutoApprove(body.autoApprove, admin.uid);
  return NextResponse.json({ success: true, autoApprove: settings.autoApprove, updatedAt: settings.updatedAt });
}
