"use client";

// Panel Admin AKSPEN RUSA di /admin (Rizieq, 2026-12-25):
// bank data materi/member/event/pengajuan/pengumuman/arsip.
// Menu Admin disembunyikan dari pengunjung/member (AppShell);
// halaman ini sendiri ter-guard AdminGuard (admin/super_admin
// saja) dan API admin di backend tetap menolak role lain.
// /admin/bank-data redirect ke sini.

import { AdminBankData } from "@/components/AdminBankData";
import { AdminGuard } from "@/components/AdminUi";

export default function AdminPage() {
  return (
    <AdminGuard>
      <AdminBankData />
    </AdminGuard>
  );
}
