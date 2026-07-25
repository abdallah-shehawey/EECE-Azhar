"use client";

import { AuthProvider } from "@/hooks/useAuth";
import { Header } from "@/components/layout/Header";

// Covers /project/[id] and /project/[id]/[slug] — same reasoning as
// app/profile/[id]/layout.tsx.
export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Header />
      {children}
    </AuthProvider>
  );
}
