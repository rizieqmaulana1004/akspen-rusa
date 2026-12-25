"use client";

// Legacy route: /admin/operations?section=… redirects to the real
// /admin/<section> route (overview merged into the /admin inbox).

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { legacyAdminRedirect } from "@/lib/adminRoutes";

export default function AdminOperationsLegacyPage() {
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  useEffect(() => {
    router.replace(
      localizedHref(
        legacyAdminRedirect("/admin/operations", window.location.search) ??
          "/admin",
      ),
    );
  }, [router, localizedHref]);
  return null;
}
