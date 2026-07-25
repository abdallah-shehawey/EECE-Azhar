"use client";

import { AuthProvider } from "@/hooks/useAuth";
import { Header } from "@/components/layout/Header";

// Everything under /admin (including /admin/projects/new) — same reasoning
// as app/portal/layout.tsx.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Header />
      {children}
    </AuthProvider>
  );
}
