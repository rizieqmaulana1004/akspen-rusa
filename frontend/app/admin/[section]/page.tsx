"use client";

// Real route per console section: /admin/<section> (audit UI
// konsistensi 2026-12-16). Static siblings (users, hero,
// plagiarism, operations-redirect) win over this segment.
// Unknown sections get an honest not-found inside the shell,
// never a crash or a silent dashboard.

import Link from "@/components/LocaleLink";
import { useParams } from "next/navigation";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";
import {
  AdminOperationsClient,
  type AdminOperationsSection,
} from "@/components/AdminOperationsClient";
import { AdminGuard, AdminShell } from "@/components/AdminUi";
import { ADMIN_OPERATIONS_SECTIONS, isAdminSection } from "@/lib/adminRoutes";
import { useI18n } from "@/lib/i18n";

export default function AdminSectionPage() {
  const { t } = useI18n();
  const params = useParams<{ section: string }>();
  const rawSection = params.section ?? "";
  // Event dihapus total (Rizieq, 2026-12-26): /admin/events
  // dan bookmark coin-events jatuh ke not-found di shell.
  const section =
    rawSection === "coin-events" || rawSection === "events"
      ? ""
      : rawSection;
  if (
    isAdminSection(section) &&
    (ADMIN_OPERATIONS_SECTIONS as string[]).includes(section)
  ) {
    return (
      <AdminOperationsClient section={section as AdminOperationsSection} />
    );
  }
  if (isAdminSection(section) && section !== "dashboard") {
    return <AdminDashboardClient section={section} />;
  }
  return (
    <AdminGuard>
      <AdminShell title={t.navAdmin} subtitle={t["admx.dashboardSubtitle"]}>
        <div className="aks-empty">
          <p className="aks-empty-title">{t.errNotFound}</p>
          <p className="aks-empty-sub">
            <Link href="/admin" className="aks-link">
              {t["admx.dashboard"]}
            </Link>
          </p>
        </div>
      </AdminShell>
    </AdminGuard>
  );
}
