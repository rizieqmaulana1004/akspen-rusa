"use client";

import { Suspense } from "react";
import { AdminGuard, AdminShell } from "@/components/AdminUi";
import { ChatClient } from "@/components/ChatClient";
import { useI18n } from "@/lib/i18n";

export default function AdminChatPage() {
  const { t } = useI18n();
  return (
    <AdminGuard>
      <AdminShell active="chat" title={t["chat.adminTitle"]} subtitle={t["chat.adminSub"]}>
        <Suspense fallback={null}>
          <ChatClient admin />
        </Suspense>
      </AdminShell>
    </AdminGuard>
  );
}
