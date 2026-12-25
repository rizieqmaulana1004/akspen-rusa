"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ChatClient } from "@/components/ChatClient";
import { LoginPrompt } from "@/components/MarketplaceUi";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

function ChatPageInner() {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const next = query ? `/chat?${query}` : "/chat";

  // Guests used to land on a broken inbox (401 error + dead
  // Pesan Baru / Hubungi Admin buttons). Explain first, like the
  // Event gate, and return to this exact thread/tab after login.
  if (loading) {
    return (
      <div className="py-6" aria-busy="true">
        <div className="aks-skeleton h-10 w-40" />
        <div className="aks-skeleton mt-5 h-[440px] w-full" />
      </div>
    );
  }
  if (!user) {
    return (
      <LoginPrompt
        next={next}
        title={t.gateChatTitle}
        description={t.gateChatBody}
      />
    );
  }
  return (
    <div className="py-6">
      <h1 className="aks-page-title">{t["chat.title"]}</h1>
      <div className="mt-5">
        <ChatClient />
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={null}>
      <ChatPageInner />
    </Suspense>
  );
}
