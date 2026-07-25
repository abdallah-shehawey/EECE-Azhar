"use client";

import { AuthProvider } from "@/hooks/useAuth";
import { Header } from "@/components/layout/Header";

// Covers /profile/[id] and /profile/[id]/[slug] — ProfileView needs auth
// state for the owner/admin empty-state variants (content-plan.md §4.7).
// Detail pages aren't part of the budget-checked 95% tier (they already
// cost one Firestore read on cache miss), so the Firebase client SDK here
// is fine — see components/layout/PublicHeader.tsx for why the root layout
// can't have this.
export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Header />
      {children}
    </AuthProvider>
  );
}
