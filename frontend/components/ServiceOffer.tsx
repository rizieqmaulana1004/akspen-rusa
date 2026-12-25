"use client";

// Penawaran jasa ke penulis (Rizieq, 2026-12-20): editor,
// ilustrator, atau pembaca menawarkan jasanya untuk novel ini.
// Jalur yang sudah ada dipakai apa adanya — chat langsung
// pembaca<->creator (POST /chat/direct): penawaran terkirim
// sebagai pesan terstruktur ke penulis, muncul di inbox Chat
// penulis beserta notifikasi chat yang sudah ada, dan
// negosiasi lanjut di sana. Bukan tombol mati, bukan tabel baru.

import Link from "@/components/LocaleLink";
import { useState } from "react";
import { ApiError, startDirectChat } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { Novel } from "@/lib/mock";

export type OfferRole = "editor" | "illustrator" | "reader";

export function buildOfferMessage(input: {
  lang: "id" | "en";
  roleLabel: string;
  service: string;
  message: string;
  novelTitle: string;
}): string {
  const lines =
    input.lang === "id"
      ? [
          `Penawaran jasa untuk novel "${input.novelTitle}"`,
          `Peran: ${input.roleLabel}`,
          `Jasa: ${input.service.trim()}`,
        ]
      : [
          `Service offer for the novel "${input.novelTitle}"`,
          `Role: ${input.roleLabel}`,
          `Service: ${input.service.trim()}`,
        ];
  if (input.message.trim()) lines.push("", input.message.trim());
  return lines.join("\n");
}

export function ServiceOfferDialog({
  novel,
  onClose,
}: {
  novel: Novel;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [role, setRole] = useState<OfferRole>("editor");
  const [service, setService] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const roleLabel =
    role === "editor"
      ? t.offerRoleEditor
      : role === "illustrator"
        ? t.offerRoleIllustrator
        : t.offerRoleReader;

  const submit = async () => {
    if (!novel.author.id || service.trim() === "") return;
    setBusy(true);
    setErr(null);
    try {
      const conv = await startDirectChat(
        novel.author.id,
        buildOfferMessage({
          lang,
          roleLabel,
          service,
          message,
          novelTitle: novel.title,
        }),
      );
      setChatId(conv.id);
    } catch (e) {
      setErr(
        e instanceof ApiError && e.code === "chat_blocked"
          ? t.offerErrorBlocked
          : e instanceof ApiError && e.code === "chat_rate_limited"
            ? t.offerErrorRate
            : t.offerError,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="aks-modal-backdrop fixed inset-0 z-modal flex items-end justify-center bg-ink/45 p-0 dark:bg-black/60 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t.offerTitle}
      onClick={onClose}
    >
      <div
        className="aks-modal-panel max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-lg bg-white p-5 text-ink shadow-lift dark:bg-graphite dark:text-white sm:rounded-lg sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="aks-section-title">{t.offerTitle}</h2>
        <p className="mt-1 text-sm font-semibold text-ink/60 dark:text-white/60">
          {t.offerSubtitle
            .replace("{author}", novel.author.displayName)
            .replace("{title}", novel.title)}
        </p>
        {chatId ? (
          <>
            <p role="status" className="mt-5 font-semibold text-success dark:text-success-bright">
              {t.offerSent}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href={`/chat?c=${encodeURIComponent(chatId)}`} className="aks-btn-primary">
                {t.offerOpenChat}
              </Link>
              <button type="button" onClick={onClose} className="aks-btn-secondary">
                {t.pubCancel}
              </button>
            </div>
          </>
        ) : (
          <div className="mt-5 space-y-4">
            <label className="block">
              <span className="aks-label">{t.offerRoleLabel}</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as OfferRole)}
                className="aks-input"
              >
                <option value="editor">{t.offerRoleEditor}</option>
                <option value="illustrator">{t.offerRoleIllustrator}</option>
                <option value="reader">{t.offerRoleReader}</option>
              </select>
            </label>
            <label className="block">
              <span className="aks-label">{t.offerServiceLabel}</span>
              <input
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder={t.offerServicePlaceholder}
                maxLength={200}
                className="aks-input"
              />
            </label>
            <label className="block">
              <span className="aks-label">{t.offerMessageLabel}</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t.offerMessagePlaceholder}
                rows={4}
                maxLength={2000}
                className="aks-input"
              />
            </label>
            {err && (
              <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">
                {err}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || service.trim() === "" || !novel.author.id}
                className="aks-btn-primary disabled:opacity-50"
              >
                {busy ? t.submitting : t.offerSubmit}
              </button>
              <button type="button" onClick={onClose} className="aks-btn-secondary">
                {t.pubCancel}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
