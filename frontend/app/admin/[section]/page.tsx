import { notFound } from "next/navigation";

// Konsol admin lama warisan Novelovia dimatikan di AKSPEN RUSA
// (2026-12-26): panel aktif hanya /admin (AdminBankData) dan
// redirect bank-data/home. URL langsung section lama = 404,
// pola sama seperti /admin/chat.
export default function AdminLegacyRemovedPage() {
  notFound();
}
