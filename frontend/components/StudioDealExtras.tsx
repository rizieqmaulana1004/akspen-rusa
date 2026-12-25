"use client";

// Cover/audiobook deal extras: party messages, deadline extension
// request/decision, and the official contract document — parity
// with the marketplace contract page. Collapsed by default so the
// studio cards stay calm; loads lazily on first open.

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  decideStudioExtension,
  downloadStudioDealDocument,
  fetchStudioDealMessages,
  fetchStudioExtensions,
  requestStudioExtension,
  sendStudioDealMessage,
  type StudioDealMessage,
  type StudioDealRefType,
  type StudioExtension,
} from "@/lib/roleWorkflows";
import {
  formatDate,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
} from "./StudioUi";

export function StudioDealExtras({
  refType,
  dealId,
  currentUserId,
  active,
}: {
  refType: StudioDealRefType;
  dealId: string;
  currentUserId: string;
  /** Extensions only make sense while the deal is running. */
  active: boolean;
}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<StudioDealMessage[]>([]);
  const [extensions, setExtensions] = useState<StudioExtension[]>([]);
  const [draft, setDraft] = useState("");
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [msgs, exts] = await Promise.all([
        fetchStudioDealMessages(refType, dealId),
        fetchStudioExtensions(refType, dealId),
      ]);
      setMessages(msgs);
      setExtensions(exts.extensions);
      setError("");
    } catch (err) {
      setError(studioErrorMessage(t, err));
    }
  }, [refType, dealId, t]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const pending = extensions.find((e) => e.status === "pending");

  return (
    <div className="mt-3 border-t border-ink/10 pt-3 dark:border-white/10">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={secondaryButtonClass}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {L("Pesan & tenggat", "Messages & deadline")}
        </button>
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={busy}
          onClick={() =>
            void run(() => downloadStudioDealDocument(refType, dealId))
          }
        >
          {L("Dokumen kontrak", "Contract document")}
        </button>
      </div>
      {open && (
        <div className="mt-3 space-y-4">
          {error && (
            <p className="text-[14px] font-semibold text-red-700 dark:text-red-300" role="alert">
              {error}
            </p>
          )}
          <div>
            <p className={labelClass}>{L("Pesan", "Messages")}</p>
            {messages.length === 0 ? (
              <p className="aks-meta mt-1">
                {L("Belum ada pesan.", "No messages yet.")}
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {messages.map((m) => (
                  <li key={m.id} className="border-l-2 border-ice/50 pl-3">
                    <p className="aks-meta">
                      <span className="font-semibold text-ink dark:text-white">
                        {`${m.senderName} `}
                      </span>
                      {`· ${formatDate(m.createdAt, lang)}`}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                      {m.body}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                aria-label={L("Tulis pesan", "Write a message")}
                className={`${inputClass} flex-1`}
                value={draft}
                maxLength={4000}
                placeholder={L("Tulis pesan…", "Write a message…")}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                type="button"
                className={primaryButtonClass}
                disabled={busy || draft.trim() === ""}
                onClick={() =>
                  void run(async () => {
                    await sendStudioDealMessage(refType, dealId, draft);
                    setDraft("");
                  })
                }
              >
                {L("Kirim", "Send")}
              </button>
            </div>
          </div>

          <div>
            <p className={labelClass}>
              {L("Perpanjangan tenggat", "Deadline extension")}
            </p>
            {extensions.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {extensions.map((e) => (
                  <li key={e.id} className="aks-meta">
                    {`${e.days} ${L("hari", "days")} · ${
                      e.status === "pending"
                        ? L("menunggu keputusan", "awaiting decision")
                        : e.status === "approved"
                          ? L("disetujui", "approved")
                          : L("ditolak", "rejected")
                    } — ${e.reason}`}
                  </li>
                ))}
              </ul>
            )}
            {pending && pending.requestedBy !== currentUserId ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primaryButtonClass}
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      decideStudioExtension(refType, dealId, pending.id, true),
                    )
                  }
                >
                  {L("Setujui perpanjangan", "Approve extension")}
                </button>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      decideStudioExtension(refType, dealId, pending.id, false),
                    )
                  }
                >
                  {L("Tolak", "Reject")}
                </button>
              </div>
            ) : active && !pending ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-[110px_1fr_auto]">
                <input
                  aria-label={L("Tambahan hari", "Extra days")}
                  className={inputClass}
                  type="number"
                  min={1}
                  max={180}
                  inputMode="numeric"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
                <input
                  aria-label={L("Alasan perpanjangan", "Extension reason")}
                  className={inputClass}
                  value={reason}
                  maxLength={1000}
                  placeholder={L("Alasan…", "Reason…")}
                  onChange={(e) => setReason(e.target.value)}
                />
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={busy || reason.trim().length < 3}
                  onClick={() =>
                    void run(async () => {
                      await requestStudioExtension(
                        refType,
                        dealId,
                        Math.min(180, Math.max(1, Number(days) || 7)),
                        reason,
                      );
                      setReason("");
                    })
                  }
                >
                  {L("Minta perpanjangan", "Request extension")}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
