"use client";

// Antrean kerja editor/translator: table ringkas lintas kontrak.
// Klik baris langsung buka review; status, tenggat, revisi cukup
// satu baris per bab, tanpa kartu dan tombol bertumpuk.

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { submitEditorReview } from "@/lib/roleWorkflows";
import { marketplaceErrorMessage, rejectCategoryLabel } from "./MarketplaceUi";
import type { QueueBook, QueueChapter, QueueItem } from "@/lib/editorQueue";
import { PendingLink } from "./PendingLink";
import { useConfirm } from "./ConfirmDialog";
import { EmptyState, primaryButtonClass } from "./StudioUi";

export function EditorQueue({
  items,
  openingId,
  onOpen,
  onSelectBook,
  onHandoverChanged,
  marketplaceHref = "/marketplace",
}: {
  items: QueueItem[];
  openingId: string | null;
  onOpen: (book: QueueBook, chapter: QueueChapter) => void;
  onSelectBook: (contractId: string) => void;
  onHandoverChanged?: () => void;
  /** + Terima Job Baru terfilter peran studio ini. */
  marketplaceHref?: string;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [handoverBusy, setHandoverBusy] = useState<string | null>(null);
  const [handoverError, setHandoverError] = useState("");
  const [handoverDone, setHandoverDone] = useState<ReadonlySet<string>>(new Set());

  // Status handover bisa berubah di sisi penulis (minta revisi)
  // tanpa editor reload: segarkan saat fokus balik + berkala
  // selama ada yang menunggu penulis.
  const hasSubmitted =
    handoverDone.size > 0 ||
    items.some((item) =>
      item.book.editorReviews.some((r) => r.status === "submitted"),
    );
  const handoverChangedRef = useRef(onHandoverChanged);
  handoverChangedRef.current = onHandoverChanged;
  // Polling dibatasi: dulu interval jalan selamanya selama ada
  // handover lokal yang tidak pernah terkonfirmasi server.
  // Maks 20x (10 menit) per rangkaian menunggu; fokus balik ke
  // tab tetap menyegarkan sekali.
  const submittedKey = items
    .filter((item) => item.state === "submitted")
    .map((item) => `${item.book.contractId}-${item.chapter.number}`)
    .join(",");
  useEffect(() => {
    if (!hasSubmitted) return;
    let polls = 0;
    const refresh = () => {
      if (document.visibilityState === "visible") {
        handoverChangedRef.current?.();
      }
    };
    const timer = window.setInterval(() => {
      polls += 1;
      if (polls > 20) {
        window.clearInterval(timer);
        return;
      }
      refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [hasSubmitted, submittedKey]);

  if (items.length === 0) {
    return (
      <EmptyState
        title={t["estudio.queueEmptyTitle"]}
        hint={t["estudio.queueEmptyHint"]}
        action={
          <PendingLink href={marketplaceHref} className={primaryButtonClass}>
            {t["estudio.queueEmptyAction"]}
          </PendingLink>
        }
      />
    );
  }

  // Status ringkas satu badge: label panjang bikin baris HP tinggi
  // (Rizieq, 2026-12-22: "masih kepanjangan").
  const stateLabel = (item: QueueItem): string => {
    switch (item.state) {
      case "revision":
      case "editor-revision":
        return L("Revisi", "Revision");
      case "submitted":
        return L("Menunggu", "Waiting");
      case "delivered":
        return L("Terkirim", "Sent");
      case "accepted":
        return L("Diterima", "Accepted");
      case "pending-suggestions":
        return `${L("Saran", "Sugg.")} ${item.chapter.pendingSuggestions}`;
      default:
        return L("Baru", "New");
    }
  };

  const shortDate = (iso: string | null): string => {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
    }).format(date);
  };

  return (
    <>
      {handoverError && (
        <p role="alert" className="aks-popover mb-3 rounded-full border border-danger/25 bg-danger-soft/80 px-4 py-2.5 text-sm font-semibold text-danger backdrop-blur dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {handoverError}
        </p>
      )}
      <div className="aks-page-in max-h-[26rem] overflow-y-auto overscroll-contain rounded-2xl border aks-divider bg-white/60 backdrop-blur dark:bg-white/[0.03] sm:max-h-[30rem]">
        <table className="w-full table-fixed border-collapse text-left">
          <thead>
            <tr className="text-[10px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-ink/10 dark:[&>th]:border-white/10 [&>th]:bg-white dark:[&>th]:bg-graphite-surface">
              <th scope="col" className="w-[34%] px-3 py-2 sm:px-4">{L("Bab", "Chapter")}</th>
              <th scope="col" className="w-[20%] px-1.5 py-2">{L("Status", "Status")}</th>
              <th scope="col" className="w-[15%] px-1.5 py-2">{L("Tenggat", "Due")}</th>
              <th scope="col" className="w-[11%] px-1 pr-3 py-2 text-right">{L("Rev.", "Rev.")}</th>
              <th scope="col" className="w-[72px] px-2 py-2"><span className="sr-only">{L("Selesai", "Done")}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {items.map((item) => {
              const review = item.book.editorReviews.find(
                (r) => r.chapterNumber === item.chapter.number,
              );
              const handoverKey = `${item.book.contractId}-${item.chapter.number}`;
              // Status server menang atas catatan lokal: penulis
              // minta revisi -> tombol hidup lagi (Kirim ulang),
              // bukan basi disabled "Menunggu penulis".
              const reviewStatus =
                review?.status === "revision" || review?.status === "accepted"
                  ? review.status
                  : handoverDone.has(handoverKey)
                    ? "submitted"
                    : review?.status;
              const opening = openingId === item.chapter.id;
              const novelTitle = item.book.sourceNovel?.title ?? item.book.novel.title;
              const open = () => {
                if (!opening) onOpen(item.book, item.chapter);
              };
              const doneLabel =
                reviewStatus === "submitted"
                  ? L("Menunggu penulis", "Awaiting writer")
                  : reviewStatus === "revision"
                    ? L("Kirim ulang", "Resubmit")
                    : L("Selesai", "Done");
              return (
                <tr
                  key={`${item.book.contractId}-${item.chapter.id}`}
                  tabIndex={0}
                  aria-label={`${L("Buka review", "Open review")} ${novelTitle} ${item.chapter.number}. ${item.chapter.title}`}
                  onClick={open}
                  onKeyDown={(event) => {
                    // Enter/Space di tombol Selesai (atau kontrol
                    // lain di baris) milik tombol itu, bukan buka
                    // review.
                    if (
                      (event.target as HTMLElement).closest(
                        "button, a, input, select, textarea",
                      )
                    ) {
                      return;
                    }
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      open();
                    }
                  }}
                  className="cursor-pointer transition-colors duration-200 hover:bg-ice-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice dark:hover:bg-white/[0.05]"
                >
                  <td className="min-w-0 px-3 py-2 sm:px-4">
                    <p className="truncate text-[13px] font-semibold leading-5 text-ink dark:text-white">
                      {item.chapter.number}. {item.chapter.title || L("Bab kontrak", "Contract chapter")}
                      {" · "}
                      <button
                        type="button"
                        title={L("Buka ruang kerja buku ini", "Open this book's workspace")}
                        aria-label={`${L("Buka ruang kerja", "Open workspace")}: ${novelTitle}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectBook(item.book.contractId);
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
                        className="font-normal text-ink/45 underline-offset-2 hover:text-ice-deep hover:underline dark:text-white/45 dark:hover:text-ice-bright"
                      >
                        {novelTitle}
                      </button>
                    </p>
                    {item.state === "editor-revision" && item.review && (
                      <p className="truncate text-[11px] leading-4 text-danger dark:text-danger-bright" role="note">
                        {item.review.revisionReason ||
                          L("Penulis minta revisi bab ini.", "The writer asked for a revision of this chapter.")}
                      </p>
                    )}
                    {item.state === "revision" && item.milestone && (
                      <p className="truncate text-[11px] leading-4 text-danger dark:text-danger-bright" role="note">
                        {item.milestone.rejectCategory
                          ? `[${rejectCategoryLabel(t, item.milestone.rejectCategory)}] `
                          : ""}
                        {item.milestone.rejectReason || t["estudio.rejectNoReason"]}
                      </p>
                    )}
                  </td>
                  <td className="min-w-0 px-1.5 py-2">
                    <span
                      className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ${
                        item.state === "revision" || item.state === "editor-revision"
                          ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
                          : item.state === "accepted"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                            : "bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright"
                      }`}
                    >
                      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                      <span className="truncate">{opening ? t["estudio.opening"] : stateLabel(item)}</span>
                    </span>
                  </td>
                  <td className="min-w-0 px-1.5 py-2">
                    <span
                      title={item.deadlineAt ? (item.overdue ? t["estudio.overdue"] : item.dueInDays !== null && item.dueInDays > 0 ? `${item.dueInDays} ${t["estudio.daysLeft"]}` : L("hari ini", "today")) : undefined}
                      className={`whitespace-nowrap text-[12px] font-semibold leading-5 ${item.overdue ? "text-danger dark:text-danger-bright" : "text-ink dark:text-white"}`}
                    >
                      {`${shortDate(item.deadlineAt)}${item.overdue ? " !" : ""}`}
                    </span>
                  </td>
                  <td className="px-1 pr-3 py-2 text-right text-[12px] font-semibold tabular-nums text-ink dark:text-white">
                    {item.book.revisionsUsed}/{item.book.revisionsIncluded}
                  </td>
                  <td className="px-2 py-2 pr-4 text-right">
                    {item.book.role === "editor" && reviewStatus !== "accepted" && (
                      <button
                        type="button"
                        aria-label={`${doneLabel}: ${item.chapter.number}. ${item.chapter.title}`}
                        title={doneLabel}
                        disabled={handoverBusy === handoverKey || reviewStatus === "submitted"}
                        onKeyDown={(event) => event.stopPropagation()}
                        onClick={async (event) => {
                          event.stopPropagation();
                          // Serah-terima bukan satu ketuk tanpa
                          // konfirmasi: penulis langsung menilai
                          // bab ini sesudahnya.
                          const ok = await confirm(
                            L(
                              `Serahkan review bab ${item.chapter.number} (${novelTitle}) ke penulis? Bab ini terkunci menunggu keputusan penulis.`,
                              `Hand over the chapter ${item.chapter.number} review (${novelTitle}) to the writer? This chapter locks while awaiting the writer's decision.`,
                            ),
                            { confirmLabel: L("Serahkan", "Hand Over") },
                          );
                          if (!ok) return;
                          setHandoverBusy(handoverKey);
                          setHandoverError("");
                          try {
                            await submitEditorReview(item.book.contractId, item.chapter.number);
                            setHandoverDone((prev) => new Set(prev).add(handoverKey));
                            onHandoverChanged?.();
                          } catch (err) {
                            setHandoverError(marketplaceErrorMessage(t, err));
                          } finally {
                            setHandoverBusy(null);
                          }
                        }}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-ice/40 text-ice-deep transition hover:bg-ice-soft disabled:cursor-default disabled:opacity-50 dark:text-ice-bright dark:hover:bg-white/10"
                      >
                        {handoverBusy === handoverKey ? (
                          <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : reviewStatus === "submitted" ? (
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                        ) : reviewStatus === "revision" ? (
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.3" /><path d="M21 3v6h-6" /></svg>
                        ) : (
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5 9.5 18 20 6.5" /></svg>
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {items.length > 8 && (
        <p className="aks-meta mt-2 font-semibold tabular-nums">
          {L(
            `${items.length} bab antrean — scroll di dalam kotak untuk melihat semuanya.`,
            `${items.length} queued chapters — scroll inside the box to see them all.`,
          )}
        </p>
      )}
    </>
  );
}
