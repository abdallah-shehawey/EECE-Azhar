import type { Metadata } from "next";
import { PortalView } from "@/components/portal/PortalView";

export const metadata: Metadata = { title: "Your page — Azhar Engineers" };

// Entirely client-rendered — every branch (signed out / create / claim /
// edit) depends on auth state, which only exists in the browser.
export default function PortalPage() {
  return <PortalView />;
}
