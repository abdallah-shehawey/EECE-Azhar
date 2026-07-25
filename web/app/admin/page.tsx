import type { Metadata } from "next";
import { AdminView } from "@/components/admin/AdminView";

export const metadata: Metadata = { title: "Approvals — Azhar Engineers", robots: { index: false } };

export default function AdminPage() {
  return <AdminView />;
}
