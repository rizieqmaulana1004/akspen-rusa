"use client";

// Riwayat Analisis member (/tools/riwayat-analisis): daftar
// kiriman sendiri + filter status di halaman, detail hasil
// AI vs Admin berdampingan di popup card tengah blur
// (AiResultPopup), dan Penilaian Ulang. Tamu diajak masuk.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AnalysisCompare,
  AnalysisMetaChips,
  aiAssessmentOf,
} from "@/components/AnalysisAdminUi";
import { AiResultPopup } from "@/components/AiResultCard";
import { ModalShell } from "@/components/ModalShell";
import {
  ANALYSIS_STATUS_LABEL,
  analysisErrorMessage,
  formatAnalysisDate,
  getAnalysisRequest,
  listAnalysisRequests,
  reassessAnalysisRequest,
  type AnalysisRequestItem,
  type AnalysisStatus,
} from "@/lib/akspenAnalysis";
import { useAuth } from "@/lib/auth";

type StatusFilter = "all" | AnalysisStatus;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "pending", label: ANALYSIS_STATUS_LABEL.pending },
  { value: "reviewing", label: ANALYSIS_STATUS_LABEL.reviewing },
  { value: "done", label: ANALYSIS_STATUS_LABEL.done },
  { value: "rejected", label: ANALYSIS_STATUS_LABEL.rejected },
];

function itemTitle(item: AnalysisRequestItem): string {
  return item.title || item.chapterTitle || item.workTitle || "Analisis";
}

function itemContext(item: AnalysisRequestItem): string {
  return [item.workTitle, item.chapterTitle]
    .filter((v) => v && v !== item.title)
    .join(" · ");
}

function scoreLine(item: AnalysisRequestItem): string {
  const ai = aiAssessmentOf(item)?.score;
  const admin = item.admin?.score;
  const parts: string[] = [];
  if (ai != null) parts.push(`AI ${ai}`);
  if (admin != null) parts.push(`Admin ${admin}`);
  return parts.join(" · ");
}

function ReassessModal({
  item,
  onClose,
  onDone,
}: {
  item: AnalysisRequestItem;
  onClose: () => void;
  onDone: (updated: AnalysisRequestItem | null) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await reassessAnalysisRequest(item.id, note);
      onDone(updated);
    } catch (err) {
      setError(analysisErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell
      label="Minta penilaian ulang"
      onClose={onClose}
      closeOnBack
      frosted
      closeDisabled={busy}
      panelClassName="max-w-lg"
    >
      <h3 className="font-reader text-[24px] font-bold leading-tight text-ink dark:text-white">
        Penilaian Ulang
      </h3>
      <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
        {`"${itemTitle(item)}" dikirim lagi ke antrean admin. Hasil sebelumnya tetap tersimpan sampai penilaian baru selesai.`}
      </p>
      <label className="aks-label mt-4" htmlFor="reassess-note">
        Catatan buat admin (opsional)
      </label>
      <textarea
        id="reassess-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder="Bagian mana yang mau dinilai ulang?"
        className="aks-input resize-y"
      />
      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="aks-btn-ghost disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          className="aks-btn-primary disabled:opacity-50"
        >
          {busy ? "Mengirim…" : "Kirim Penilaian Ulang"}
        </button>
      </div>
    </ModalShell>
  );
}

function AnalysisDetail({
  item,
  detailLoading,
  onReassess,
}: {
  item: AnalysisRequestItem;
  detailLoading: boolean;
  onReassess: () => void;
}) {
  const context = itemContext(item);
  const canReassess =
    item.mode !== "ai" &&
    (item.status === "done" || item.status === "rejected");
  const [textOpen, setTextOpen] = useState(false);
  return (
    <article aria-label={`Detail ${itemTitle(item)}`}>
      <div className="max-h-[58vh] overflow-y-auto overscroll-contain pr-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {context ? (
            <p className="mt-1 break-words text-sm font-semibold text-ink/60 dark:text-white/60">
              {context}
            </p>
          ) : null}
          <p className="mt-1 text-[13px] text-ink/50 dark:text-white/50">
            {[
              item.createdAt
                ? `Dikirim ${formatAnalysisDate(item.createdAt)}`
                : "",
              item.reviewedAt
                ? `Dinilai ${formatAnalysisDate(item.reviewedAt)}`
                : "",
              item.reassessCount > 0
                ? `Penilaian ulang ${item.reassessCount}x`
                : "",
              detailLoading ? "Memuat detail terbaru…" : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <AnalysisMetaChips item={item} />
      </div>

      {item.note ? (
        <p className="mt-3 rounded-[16px] bg-ink/[0.035] px-4 py-3 text-sm leading-6 text-ink/75 dark:bg-white/[0.05] dark:text-white/75">
          <span className="font-bold text-ink dark:text-white">Catatanmu: </span>
          {item.note}
        </p>
      ) : null}
      {item.status === "rejected" && item.rejectReason ? (
        <p role="status" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm leading-6 text-red-800 dark:text-red-200">
          <span className="font-bold">Ditolak admin: </span>
          {item.rejectReason}
        </p>
      ) : null}

      <div className="mt-4">
        <AnalysisCompare item={item} />
      </div>

      {item.text ? (
        <>
          <button type="button" onClick={() => setTextOpen(true)}
            className="aks-btn-secondary mt-4 w-full sm:w-auto">
            Lihat Teks yang Dinilai
          </button>
          {textOpen ? (
            <ModalShell label={`Teks yang dinilai: ${itemTitle(item)}`}
              onClose={() => setTextOpen(false)} closeOnBack frosted panelClassName="max-w-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">Teks yang Dinilai</p>
                  <h3 className="mt-1 break-words font-reader text-[24px] font-bold leading-tight text-ink dark:text-white">{itemTitle(item)}</h3>
                </div>
                <button type="button" onClick={() => setTextOpen(false)} aria-label="Tutup"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 dark:bg-white/[0.08] dark:text-white/70">×</button>
              </div>
              <div className="mt-4 max-h-[58vh] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-4 py-3 dark:border-white/10">
                <p className="whitespace-pre-wrap font-reader text-[15px] leading-7 text-ink/80 dark:text-white/80">{item.text}</p>
              </div>
              <button type="button" onClick={() => setTextOpen(false)} className="aks-btn-secondary mt-5 w-full">Tutup</button>
            </ModalShell>
          ) : null}
        </>
      ) : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {canReassess ? (
          <button type="button" onClick={onReassess} className="aks-btn-primary">
            Penilaian Ulang
          </button>
        ) : item.mode !== "ai" &&
          (item.status === "pending" || item.status === "reviewing") ? (
          <p className="text-sm font-semibold text-ink/55 dark:text-white/55">
            {item.status === "pending"
              ? "Masih di antrean admin. Penilaian ulang bisa diminta setelah selesai."
              : "Sedang dinilai admin. Penilaian ulang bisa diminta setelah selesai."}
          </p>
        ) : null}
        <Link href="/tools/analisis-bab" className="aks-btn-secondary">
          Analisis Baru
        </Link>
      </div>
    </article>
  );
}

export function RiwayatAnalisisSection() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<AnalysisRequestItem[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AnalysisRequestItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reassessOpen, setReassessOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const list = await listAnalysisRequests();
      setItems(list);
      return list;
    } catch (err) {
      setItems([]);
      setError(analysisErrorMessage(err));
      return [];
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    void (async () => {
      const list = await load();
      if (cancelled) return;
      const wanted = new URLSearchParams(window.location.search).get("id");
      const target = list.find((i) => i.id === wanted) ?? null;
      // Deep link ?id= langsung membuka popup detailnya;
      // tanpa id daftar tampil dulu, detail dibuka dari baris.
      if (target) {
        setSelectedId(target.id);
        setDetailOpen(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, load]);

  // Detail segar dari GET /:id; daftar tetap jadi cadangan
  // tampilan selama detail dimuat / bila detail gagal.
  useEffect(() => {
    if (!selectedId || !user) return;
    let cancelled = false;
    setDetailLoading(true);
    getAnalysisRequest(selectedId)
      .then((fresh) => {
        if (cancelled || !fresh) return;
        setDetail(fresh);
        setItems((prev) =>
          prev?.map((i) => (i.id === fresh.id ? { ...i, ...fresh } : i)) ??
          prev,
        );
      })
      .catch(() => {
        // Daftar sudah tampil; detail gagal tidak mengosongkan UI.
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, user]);

  const counts = useMemo(() => {
    const map = new Map<StatusFilter, number>();
    map.set("all", items?.length ?? 0);
    for (const item of items ?? []) {
      map.set(item.status, (map.get(item.status) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const visible = useMemo(
    () =>
      (items ?? []).filter(
        (i) => filter === "all" || i.status === filter,
      ),
    [items, filter],
  );

  const selected =
    (detail && detail.id === selectedId ? detail : null) ??
    items?.find((i) => i.id === selectedId) ??
    null;

  function select(item: AnalysisRequestItem) {
    setSelectedId(item.id);
    setDetail(null);
    setNotice("");
    setDetailOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.set("id", item.id);
    window.history.replaceState(window.history.state, "", url);
  }

  function closeDetail() {
    setDetailOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("id");
    window.history.replaceState(window.history.state, "", url);
  }

  async function afterReassess(updated: AnalysisRequestItem | null) {
    setReassessOpen(false);
    setNotice(
      "Penilaian ulang terkirim. Status kembali Menunggu di antrean admin.",
    );
    if (updated) {
      setDetail(updated);
      setItems((prev) =>
        prev?.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)) ??
        prev,
      );
    } else {
      await load();
      if (selectedId) {
        const fresh = await getAnalysisRequest(selectedId).catch(() => null);
        if (fresh) setDetail(fresh);
      }
    }
  }

  return (
    <section aria-labelledby="riwayat-analisis-title">
      <div>
        <h1 id="riwayat-analisis-title" className="aks-section-title">
          Riwayat Analisis
        </h1>
        <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Kiriman Analisis Bab, Dialog, dan Narasi milikmu. Hasil AI dan
          admin tampil berdampingan buat dibandingkan.
        </p>
      </div>

      {authLoading ? (
        <p role="status" className="mt-6 text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat…
        </p>
      ) : !user ? (
        <div className="aks-card aks-card-pad mt-4">
          <h2 className="text-base font-extrabold text-ink dark:text-white">
            Masuk buat melihat riwayat
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
            Riwayat analisis tersimpan di akunmu, termasuk antrean dan
            hasil penilaian admin.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href={`/login?next=${encodeURIComponent("/tools/riwayat-analisis")}`}
              className="aks-btn-primary"
            >
              Masuk
            </Link>
            <Link href="/tools/analisis-bab" className="aks-btn-secondary">
              Coba Analisis Bab
            </Link>
          </div>
        </div>
      ) : items === null ? (
        <p role="status" className="mt-6 text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat riwayat…
        </p>
      ) : (
        <>
          {notice ? (
            <p role="status" aria-live="polite" className="mt-4 rounded-[16px] bg-emerald-500/12 px-4 py-3 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
              {notice}
            </p>
          ) : null}
          {error ? (
            <div className="aks-card aks-card-pad mt-4">
              <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void load()}
                className="aks-btn-secondary mt-3"
              >
                Muat Ulang
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="aks-card aks-card-pad mt-4">
              <h2 className="text-base font-extrabold text-ink dark:text-white">
                Belum ada kiriman analisis
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
                Kirim bab, dialog, atau narasi buat dinilai AI, admin,
                atau dua-duanya.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/tools/analisis-bab" className="aks-btn-primary">
                  Analisis Bab
                </Link>
                <Link href="/tools/analisis-dialog" className="aks-btn-secondary">
                  Analisis Dialog
                </Link>
                <Link href="/tools/analisis-narasi" className="aks-btn-secondary">
                  Analisis Narasi
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div
                className="mt-4 flex flex-wrap gap-2"
                role="group"
                aria-label="Filter status analisis"
              >
                {FILTERS.map((f) => {
                  const active = filter === f.value;
                  return (
                    <button
                      key={f.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilter(f.value)}
                      className={`aks-pill ${active ? "aks-pill-active" : ""}`}
                    >
                      {f.label}
                      <span className="tabular-nums opacity-70">
                        {counts.get(f.value) ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4">
                <div className="aks-card overflow-hidden">
                  <ul
                    className="max-h-[560px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain dark:divide-white/[0.08]"
                    aria-label="Daftar kiriman analisis"
                  >
                    {visible.length === 0 ? (
                      <li className="px-4 py-5 text-sm font-semibold text-ink/55 dark:text-white/55">
                        Tidak ada kiriman berstatus ini.
                      </li>
                    ) : (
                      visible.map((item) => {
                        const active = item.id === selectedId;
                        const scores = scoreLine(item);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => select(item)}
                              aria-current={active ? "true" : undefined}
                              className={`block min-h-[44px] w-full px-4 py-3 text-left transition ${
                                active
                                  ? "bg-ice-soft dark:bg-ice/15"
                                  : "hover:bg-ink/[0.035] dark:hover:bg-white/[0.05]"
                              }`}
                            >
                              <span className="flex items-start justify-between gap-2">
                                <span className="min-w-0 break-words text-sm font-bold leading-5 text-ink dark:text-white">
                                  {itemTitle(item)}
                                </span>
                                <AnalysisMetaChips item={item} />
                              </span>
                              <span className="mt-1 flex items-center gap-2 text-[13px] text-ink/55 dark:text-white/55">
                                <span className="min-w-0 flex-1 truncate">
                                  {[
                                    itemContext(item),
                                    scores ? `Skor ${scores}` : "",
                                    formatAnalysisDate(item.createdAt),
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                                <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                              </span>
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                </div>

              </div>
              {detailOpen && selected ? (
                <AiResultPopup
                  eyebrow="Riwayat Analisis"
                  title={itemTitle(selected)}
                  onClose={closeDetail}
                >
                  <AnalysisDetail
                    item={selected}
                    detailLoading={detailLoading}
                    onReassess={() => setReassessOpen(true)}
                  />
                </AiResultPopup>
              ) : null}
            </>
          )}
        </>
      )}

      {reassessOpen && selected ? (
        <ReassessModal
          item={selected}
          onClose={() => setReassessOpen(false)}
          onDone={(updated) => void afterReassess(updated)}
        />
      ) : null}
    </section>
  );
}
