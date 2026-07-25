"use client";

import { AuthProvider } from "@/hooks/useAuth";
import { Header } from "@/components/layout/Header";

// Everything under /portal (including /portal/projects/[id]/edit) needs
// live auth state, so the Firebase client SDK loads here — never in the
// root layout, which would leak it into the public read-path pages. See
// components/layout/PublicHeader.tsx.
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Header />
      {children}
    </AuthProvider>
  );
}
