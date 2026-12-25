"use client";

// In-contract message thread (append-only, dispute evidence).

import { useCallback, useEffect, useState } from "react";
import { relativeTime, useI18n } from "@/lib/i18n";
import {
  fetchContractMessages,
  sendContractMessage,
  type ContractMessage,
} from "@/lib/marketplace";
import { inputClass, primaryButtonClass } from "./MarketplaceUi";

export function ContractMessages({
  contractId,
  currentUserId,
}: {
  contractId: string;
  currentUserId: string;
}) {
  const { t, lang } = useI18n();
  const [messages, setMessages] = useState<ContractMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setMessages(await fetchContractMessages(contractId));
    } catch {
      // Thread stays as-is on transient failure.
    }
  }, [contractId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSend() {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await sendContractMessage(contractId, draft.trim());
      setDraft("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 aks-card aks-card-pad">
      <h2 className="aks-h2">
        {t.ctMessagesTitle}
      </h2>
      {messages.length === 0 ? (
        <div className="aks-empty mt-4"><p className="aks-empty-sub mt-0">{t.ctNoMessages}</p></div>
      ) : (
        <ul className="mt-4 space-y-3">
          {messages.map((message) => {
            const mine = message.senderId === currentUserId;
            return (
              <li
                key={message.id}
                className={`max-w-[85%] rounded-lg px-3.5 py-2.5 ${
                  mine
                    ? "ml-auto bg-ice-calm text-white"
                    : "bg-ink/[0.04] text-ink dark:bg-white/[0.06] dark:text-white"
                }`}
              >
                <p className="text-xs font-semibold opacity-70">
                  {`${message.senderName} · ${relativeTime(message.createdAt, lang)}`}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {message.body}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void onSend();
          }}
          placeholder={t.ctMessagePlaceholder}
          aria-label={t.ctMessagesTitle}
          className={`${inputClass} mt-0 min-w-0 flex-1 basis-56`}
        />
        <button
          type="button"
          disabled={busy || !draft.trim()}
          onClick={() => void onSend()}
          className={primaryButtonClass}
        >
          {busy ? t.submitting : t.ctMessageSend}
        </button>
      </div>
    </section>
  );
}
