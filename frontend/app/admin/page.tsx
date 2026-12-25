"use client";

// Admin entry point: the work inbox at /admin. Every other
// console section is a real route /admin/<section>; legacy
// /admin?section=… URLs redirect there (AdminDashboardClient).

import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export default function AdminPage() {
  return <AdminDashboardClient />;
}
