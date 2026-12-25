"use client";

// Reader -> author coin gift (hadiah koin). Amount is chosen by the reader but
// validated + ledgered server-side; self-gift is refused there and
// hidden here when the author is the signed-in user.
// Dialog (Maulana 2026-12-16): coin icon, pretty nominal cards,
// clear balance + balance-after, elegant light/dark, HP/desktop.

import { useRef, useState } from "react";
import Link from "@/components/LocaleLink";
import { Alert, Modal } from "@/components/UiPrimitives";
import { useAuth } from "@/lib/auth";
import { sendGift } from "@/lib/api";
import { giftPost } from "@/lib/postsApi";
import { formatCount, useI18n } from "@/lib/i18n";
import { localizeHref } from "@/lib/locale";

const PRESETS = [10, 50, 100, 500];

function newGiftKey(): string {
  // randomUUID needs a secure context; plain-http LAN previews
  // must still render (and gift) instead of throwing.
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `gift-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Flat coin: amber disc, darker rim, "N" mint mark. */
export function CoinIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="10" className="fill-coin-soft" />
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        className="stroke-coin"
        strokeWidth="1.6"
      />
      <circle
        cx="12"
        cy="12"
        r="7.2"
        fill="none"
        className="stroke-coin/60"
        strokeWidth="1.2"
      />
      <path
        d="M9.2 15.4V8.6l5.6 6.8V8.6"
        fill="none"
        className="stroke-coin"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GiftButton({
  novelSlug,
  authorId,
  authorName,
  postId,
  className = "aks-btn-secondary whitespace-nowrap",
  iconOnlyMobile = false,
}: {
  novelSlug?: string;
  authorId?: string;
  authorName?: string;
  /** Fansart/cosplay post gift: split creator/novel author/platform server-side. */
  postId?: string;
  className?: string;
  /** HP: icon only (full aria-label); desktop: icon + label. */
  iconOnlyMobile?: boolean;
}) {
  const { t, lang } = useI18n();
  const { user, balance, setBalance } = useAuth();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(50);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  // One idempotency key per dialog attempt (same pattern as
  // PayoutPanel): a retry after a timeout replays the same gift
  // instead of sending a second one. Regenerated when the dialog
  // is reopened for a fresh gift.
  const idemRef = useRef<string>(newGiftKey());

  if (user && authorId && user.id === authorId) return null;
  const id = lang !== "en";
  const fmt = (n: number) => formatCount(n, lang);
  const knownBalance = typeof balance === "number" ? balance : null;
  const insufficient = knownBalance !== null && amount > knownBalance;
  const invalid = amount < 1 || amount > 10000;

  async function submit() {
    if (!user) {
      window.location.href = localizeHref(
        `/login?next=${encodeURIComponent(window.location.pathname)}`,
        lang,
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = postId
        ? await giftPost(postId, {
            amount, message: message.trim(),
            idempotencyKey: idemRef.current,
          })
        : await sendGift({
            novelSlug, authorId, amount, message: message.trim(),
            idempotencyKey: idemRef.current,
          });
      setBalance(res.balance);
      setDone(true);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? (err instanceof Error ? err.message : "");
      setError(
        code.includes("insufficient")
          ? id ? "Koinmu tidak cukup. Beli koin dulu." : "Not enough coins. Buy coins first."
          : code.includes("self_gift")
            ? id ? "Tidak bisa memberi hadiah ke diri sendiri." : "You cannot gift yourself."
            : id ? "Hadiah gagal terkirim. Coba lagi." : "Gift failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={iconOnlyMobile ? (id ? "Beri Hadiah" : "Send Gift") : undefined}
        className={className}
        onClick={() => {
          idemRef.current = newGiftKey();
          setOpen(true);
          setDone(false);
          setError("");
        }}
      >
        <CoinIcon className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
        <span className={iconOnlyMobile ? "hidden sm:inline" : undefined}>
          {id ? "Beri Hadiah" : "Send Gift"}
        </span>
      </button>
      {open && (
        <Modal
          title={
            id
              ? `Hadiah untuk ${authorName || "penulis"}`
              : `Gift for ${authorName || "the author"}`
          }
          onClose={() => setOpen(false)}
          closeLabel={id ? "Tutup" : "Close"}
          footer={
            done ? (
              <button type="button" className="aks-btn-primary" onClick={() => setOpen(false)}>
                {id ? "Tutup" : "Close"}
              </button>
            ) : (
              <>
                <button type="button" className="aks-btn-secondary" onClick={() => setOpen(false)}>
                  {id ? "Batal" : "Cancel"}
                </button>
                <button
                  type="button"
                  disabled={busy || invalid || insufficient}
                  onClick={() => void submit()}
                  className="aks-btn-primary"
                >
                  <CoinIcon className="h-4 w-4 shrink-0" />
                  {busy
                    ? t.submitting
                    : id
                      ? `Kirim ${fmt(amount)} koin`
                      : `Send ${fmt(amount)} coins`}
                </button>
              </>
            )
          }
        >
          {done ? (
            <div className="py-2 text-center">
              <CoinIcon className="mx-auto h-14 w-14" />
              <p className="mt-3 text-base font-bold text-ink dark:text-white">
                {id
                  ? `Hadiah ${fmt(amount)} koin terkirim`
                  : `Gift of ${fmt(amount)} coins sent`}
              </p>
              <p className="aks-meta mt-1">
                {postId
                  ? id
                    ? "Hadiah dibagi ke pembuat, penulis novel asal, dan platform."
                    : "The gift is shared with the creator, the source novel's author, and the platform."
                  : id
                    ? "Penulis menerima notifikasi hadiah ini."
                    : "The author has been notified of this gift."}
              </p>
              {knownBalance !== null && (
                <p className="aks-meta mt-3">
                  {id
                    ? `Saldo koinmu sekarang: ${fmt(knownBalance)}`
                    : `Your coin balance now: ${fmt(knownBalance)}`}
                </p>
              )}
            </div>
          ) : (
            <>
              {/* Balance, unmistakable */}
              <div className="flex items-center gap-3 rounded-xl border border-ice/40 bg-ice-soft/60 px-4 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                <CoinIcon className="h-9 w-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink/55 dark:text-white/55">
                    {id ? "Saldo koinmu" : "Your coin balance"}
                  </p>
                  <p className="text-xl font-extrabold leading-7 text-ink dark:text-white">
                    {knownBalance !== null ? fmt(knownBalance) : "—"}
                    <span className="ml-1.5 text-sm font-semibold text-ink/55 dark:text-white/55">
                      {id ? "koin" : "coins"}
                    </span>
                  </p>
                </div>
                {knownBalance !== null && !invalid && (
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink/55 dark:text-white/55">
                      {id ? "Setelah kirim" : "After sending"}
                    </p>
                    <p
                      className={`text-base font-bold leading-7 ${
                        insufficient
                          ? "text-danger dark:text-danger-bright"
                          : "text-ink dark:text-white"
                      }`}
                    >
                      {fmt(knownBalance - amount)}
                    </p>
                  </div>
                )}
              </div>

              {/* Nominal cards */}
              <div
                className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                role="group"
                aria-label={id ? "Jumlah koin" : "Coin amount"}
              >
                {PRESETS.map((p) => {
                  const selected = amount === p;
                  const tooMuch = knownBalance !== null && p > knownBalance;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={selected}
                      disabled={tooMuch}
                      onClick={() => setAmount(p)}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-3 py-3.5 transition ${
                        selected
                          ? "border-ice-deep bg-ice-soft/70 ring-2 ring-ice/40 dark:border-ice dark:bg-ice/10 dark:ring-ice/30"
                          : "border-ink/10 bg-white hover:border-ice/60 hover:bg-ice-soft/40 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-ice/50"
                      } ${tooMuch ? "cursor-not-allowed opacity-40" : ""}`}
                    >
                      <CoinIcon className="h-7 w-7" />
                      <span className="text-lg font-extrabold leading-6 text-ink dark:text-white">
                        {fmt(p)}
                      </span>
                      <span className="text-xs font-semibold text-ink/50 dark:text-white/50">
                        {id ? "koin" : "coins"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <label className="aks-label mt-4" htmlFor="gift-amount">
                {id ? "Jumlah lain (1–10.000)" : "Custom amount (1–10,000)"}
              </label>
              <div className="relative">
                <CoinIcon className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2" />
                <input
                  id="gift-amount"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10000}
                  value={amount}
                  aria-invalid={invalid || insufficient || undefined}
                  onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                  className="aks-input pl-11 font-bold"
                />
              </div>
              {insufficient && (
                <p className="mt-2 text-sm font-medium text-danger dark:text-danger-bright">
                  {id
                    ? "Saldo tidak cukup untuk jumlah ini. "
                    : "Your balance does not cover this amount. "}
                  <Link href="/coins" className="font-bold underline underline-offset-2">
                    {id ? "Isi koin" : "Top up"}
                  </Link>
                </p>
              )}

              {postId && (
                <p className="aks-meta mt-3">
                  {id
                    ? "Hadiah dibagi: pembuat menerima bagian terbesar, penulis novel asal ikut menerima, sisanya biaya platform."
                    : "The gift is split: the creator receives the largest share, the source novel's author also receives a share, and the rest is the platform fee."}
                </p>
              )}
              <label className="aks-label mt-3" htmlFor="gift-message">
                {id ? "Pesan (opsional)" : "Message (optional)"}
              </label>
              <input
                id="gift-message"
                value={message}
                maxLength={200}
                onChange={(e) => setMessage(e.target.value)}
                className="aks-input"
                placeholder={id ? "Terima kasih sudah menulis bab ini." : "Thanks for writing this chapter."}
              />
              {error && (
                <Alert tone="danger" className="mt-4">
                  {error}
                </Alert>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  );
}
