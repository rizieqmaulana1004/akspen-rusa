"use client";

// Moderasi Novel Member di Panel Admin (izin content_moderation,
// kontrak backend 000127): daftar karya yang pernah punya baris
// publikasi, Turunkan (takedown + alasan opsional, lengket) /
// Pulihkan (restore -> unpublished, penulis terbitkan lagi
// sendiri). Admin tidak menerbitkan karya orang. Tombol Nilai
// membuka popup Penilaian Admin (rubrik 5 aspek, draf/terbit,
// hapus); Periksa selalu ada buat pratinjau staff. Hapus komentar
// moderasi ada di akhir tiap bab (staff content_moderation
// melihat tombol Hapus di tiap komentar).

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminSelect } from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import { NovelCover } from "@/components/NovelCover";
import { ApiError } from "@/lib/api";
import { formatCompactCount } from "@/lib/compactCount";
import {
  AKSPEN_ADMIN_REVIEW_ASPECTS,
  AKSPEN_ADMIN_REVIEW_ASPECT_MAX,
  adminDeleteAkspenNovelReview,
  adminGetAkspenNovelReview,
  adminListAkspenNovels,
  adminRestoreAkspenNovel,
  adminSaveAkspenNovelReview,
  adminTakedownAkspenNovel,
  novelGenreLabel,
  novelStatusText,
  type AkspenAdminNovelStatus,
  type AkspenNovel,
  type AkspenNovelAdminReview,
} from "@/lib/akspenNovel";

function statusBadge(novel: AkspenNovel): { label: string; className: string } {
  switch (novel.publicationStatus) {
    case "published":
      return {
        label: "Terbit",
        className:
          "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright",
      };
    case "taken_down":
      return {
        label: "Diturunkan",
        className:
          "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright",
      };
    default:
      return {
        label: "Tidak Terbit",
        className:
          "bg-ink/[0.06] text-ink/60 dark:bg-white/10 dark:text-white/60",
      };
  }
}

function dateText(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function reviewScoreText(value: number): string {
  return value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
}

export function AdminNovelModeration() {
  const confirm = useConfirm();
  const [novels, setNovels] = useState<AkspenNovel[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<AkspenAdminNovelStatus>("all");
  const [sort, setSort] = useState("updated");
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [takedownTarget, setTakedownTarget] =
    useState<AkspenNovel | null>(null);
  const [reviewTarget, setReviewTarget] = useState<AkspenNovel | null>(
    null,
  );
  const [reason, setReason] = useState("");

  const load = useCallback(async (status: AkspenAdminNovelStatus) => {
    setError("");
    try {
      setNovels(await adminListAkspenNovels(status));
    } catch (err) {
      setNovels([]);
      setError(
        err instanceof ApiError && err.status === 403
          ? "Kamu tidak punya izin moderasi novel (content_moderation)."
          : "Daftar novel belum bisa dimuat. Coba lagi sebentar.",
      );
    }
  }, []);

  useEffect(() => {
    setNovels(null);
    void load(statusFilter);
  }, [load, statusFilter]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = (novels ?? []).filter(
      (novel) =>
        !q ||
        `${novel.title} ${novel.author.displayName} ${novel.author.username ?? ""}`
          .toLowerCase()
          .includes(q),
    );
    return [...rows].sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title, "id")
        : sort === "likes"
          ? b.likesCount - a.likesCount
          : (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
    );
  }, [novels, query, sort]);

  const applyResult = (
    novel: AkspenNovel,
    updated: AkspenNovel | null,
    fallbackStatus: AkspenNovel["publicationStatus"],
  ) => {
    setNovels((rows) =>
      (rows ?? [])
        .map((row) =>
          row.slug === novel.slug
            ? (updated ?? {
                ...row,
                publicationStatus: fallbackStatus,
                isPublic: fallbackStatus === "published",
              })
            : row,
        )
        .filter(
          (row) =>
            statusFilter === "all" ||
            row.publicationStatus === statusFilter,
        ),
    );
  };

  const takedown = async () => {
    const novel = takedownTarget;
    if (!novel || busySlug) return;
    setBusySlug(novel.slug);
    setError("");
    setNotice("");
    try {
      const result = await adminTakedownAkspenNovel(novel.slug, reason);
      applyResult(novel, result.novel, "taken_down");
      setTakedownTarget(null);
      setReason("");
      setNotice(
        `“${novel.title}” diturunkan dari katalog. Penulisnya diberi tahu dan tidak bisa menerbitkan lagi sampai dipulihkan.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError && err.message && err.message !== err.code
          ? err.message
          : "Gagal menurunkan novel. Coba lagi ya.",
      );
    } finally {
      setBusySlug(null);
    }
  };

  const restore = async (novel: AkspenNovel) => {
    if (busySlug) return;
    const ok = await confirm(
      `“${novel.title}” oleh ${novel.author.displayName} dipulihkan dari penurunan. Statusnya kembali tidak terbit; penulisnya sendiri yang menerbitkan lagi ke katalog bila mau.`,
      {
        title: "Pulihkan novel?",
        confirmLabel: "Pulihkan",
      },
    );
    if (!ok) return;
    setBusySlug(novel.slug);
    setError("");
    setNotice("");
    try {
      const result = await adminRestoreAkspenNovel(novel.slug);
      applyResult(novel, result.novel, "unpublished");
      setNotice(
        `“${novel.title}” dipulihkan (tidak terbit). Penulisnya bisa menerbitkan lagi dari Studio Sastra.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError && err.message && err.message !== err.code
          ? err.message
          : "Gagal memulihkan novel. Coba lagi ya.",
      );
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <section
      aria-label="Moderasi Novel Member"
      className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
    >
      <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
        Novel gratis yang diterbitkan member dari Studio Sastra.
        Turunkan yang melanggar aturan (penulis diberi tahu, karya
        tidak dihapus); komentar dimoderasi langsung di akhir tiap
        bab.
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari judul atau penulis…"
          aria-label="Cari novel"
          className="aks-input !mt-0 min-h-[44px] w-full rounded-full sm:max-w-xs"
        />
        <div className="flex gap-2">
          <AdminSelect
            ariaLabel="Filter status publikasi"
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={statusFilter}
            onChange={(value) =>
              setStatusFilter(value as AkspenAdminNovelStatus)
            }
            options={[
              { value: "all", label: "Semua" },
              { value: "published", label: "Terbit" },
              { value: "unpublished", label: "Tidak Terbit" },
              { value: "taken_down", label: "Diturunkan" },
            ]}
          />
          <AdminSelect
            ariaLabel="Urutkan novel"
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={sort}
            onChange={setSort}
            options={[
              { value: "updated", label: "Terakhir diubah" },
              { value: "title", label: "Judul A–Z" },
              { value: "likes", label: "Suka terbanyak" },
            ]}
          />
        </div>
        <span className="aks-meta font-semibold tabular-nums sm:ml-auto" role="status">
          {novels === null ? "Memuat…" : `${visible.length} / ${novels.length} novel`}
        </span>
      </div>

      {notice && (
        <p role="status" className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright">
          ✓ {notice}
        </p>
      )}
      {error && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-danger dark:text-danger-bright">
            {error}
          </p>
          <button
            type="button"
            className="aks-btn-secondary aks-btn-sm"
            onClick={() => {
              setNovels(null);
              void load(statusFilter);
            }}
          >
            Coba Lagi
          </button>
        </div>
      )}

      {novels === null ? (
        <div aria-busy="true" className="mt-4 space-y-2">
          <span className="sr-only" role="status">
            Memuat novel…
          </span>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} aria-hidden="true" className="aks-skeleton h-16 w-full rounded-2xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="aks-meta mt-5 text-center">
          {novels.length === 0
            ? "Belum ada novel member pada status ini."
            : "Tidak ada novel yang cocok."}
        </p>
      ) : (
        <ul className="mt-4 max-h-[640px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain dark:divide-white/[0.07]">
          {visible.map((novel) => {
            const badge = statusBadge(novel);
            return (
              <li
                key={novel.id}
                className="grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 sm:flex sm:flex-wrap"
              >
                <span className="w-10 shrink-0 overflow-hidden rounded-lg">
                  <NovelCover
                    title={novel.title}
                    coverUrl={novel.coverUrl}
                    coverTone=""
                    bare
                    compact
                    className="aspect-[2/3] w-full"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="min-w-0 break-words font-bold text-ink dark:text-white">
                      {`${novel.title} `}
                    </span>
                    <span className={`aks-badge ${badge.className}`}>
                      {badge.label}
                    </span>
                    {novel.adminReview && (
                      <span
                        className={`aks-badge tabular-nums ${
                          novel.adminReview.published
                            ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                            : "bg-ink/[0.06] text-ink/60 dark:bg-white/10 dark:text-white/60"
                        }`}
                      >
                        {`Nilai Admin ${reviewScoreText(novel.adminReview.total)}/${reviewScoreText(novel.adminReview.maxTotal)}${novel.adminReview.published ? "" : " (draf)"}`}
                      </span>
                    )}
                  </span>
                  <span className="aks-meta block truncate tabular-nums">
                    {[
                      novel.author.displayName,
                      novelGenreLabel(novel.genre),
                      novelStatusText(novel.status),
                      `${formatCompactCount(novel.chapterCount)} bab`,
                      `${formatCompactCount(novel.likesCount)} suka`,
                      `${formatCompactCount(novel.commentsCount)} komentar`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {novel.publicationStatus === "taken_down" &&
                    (novel.takedownReason || novel.takedownAt) && (
                      <span className="aks-meta block break-words">
                        {[
                          novel.takedownAt
                            ? `Diturunkan ${dateText(novel.takedownAt)}`
                            : "",
                          novel.takedownReason
                            ? `Alasan: ${novel.takedownReason}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                </span>
                <span className="col-span-2 flex shrink-0 flex-wrap items-center gap-1 pl-[52px] sm:col-span-1 sm:pl-0">
                  <Link
                    href={`/novel/${encodeURIComponent(novel.slug)}`}
                    className="inline-flex min-h-[44px] items-center px-2 text-sm font-bold text-ice-deep hover:underline dark:text-ice-bright"
                  >
                    Periksa
                  </Link>
                  <button
                    type="button"
                    disabled={busySlug !== null}
                    onClick={() => setReviewTarget(novel)}
                    className="aks-btn-secondary aks-btn-sm"
                  >
                    Nilai
                  </button>
                  {novel.publicationStatus === "taken_down" ? (
                    <button
                      type="button"
                      disabled={busySlug !== null}
                      onClick={() => void restore(novel)}
                      className="aks-btn-primary aks-btn-sm"
                    >
                      {busySlug === novel.slug ? "Memproses…" : "Pulihkan"}
                    </button>
                  ) : novel.publicationStatus === "published" ? (
                    <button
                      type="button"
                      disabled={busySlug !== null}
                      onClick={() => {
                        setReason("");
                        setTakedownTarget(novel);
                      }}
                      className="aks-btn-danger aks-btn-sm"
                    >
                      Turunkan
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {reviewTarget && (
        <AdminReviewDialog
          novel={reviewTarget}
          onClose={() => setReviewTarget(null)}
          onSaved={(review) => {
            setNovels((rows) =>
              (rows ?? []).map((row) =>
                row.slug === reviewTarget.slug
                  ? { ...row, adminReview: review }
                  : row,
              ),
            );
            setNotice(
              review
                ? `Penilaian “${reviewTarget.title}” ${review.published ? "diterbitkan" : "disimpan sebagai draf"} (${reviewScoreText(review.total)}/${reviewScoreText(review.maxTotal)}).`
                : `Penilaian “${reviewTarget.title}” dihapus.`,
            );
            setReviewTarget(null);
          }}
        />
      )}

      {takedownTarget && (
        <ModalShell
          label="Turunkan novel"
          onClose={() => setTakedownTarget(null)}
          closeDisabled={busySlug !== null}
          frosted
        >
          <h2 className="aks-h2">Turunkan novel?</h2>
          <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">
            {`“${takedownTarget.title}” oleh ${takedownTarget.author.displayName} akan hilang dari katalog Novel Member. Karya dan babnya tidak dihapus; penulis tetap bisa mengedit di Studio Sastra, tapi tidak bisa menerbitkan lagi sampai admin memulihkannya.`}
          </p>
          <label htmlFor="alasan-takedown" className="aks-label mt-4">
            Alasan (opsional, terlihat penulis)
          </label>
          <textarea
            id="alasan-takedown"
            value={reason}
            rows={3}
            maxLength={1000}
            autoFocus
            onChange={(e) => setReason(e.target.value)}
            placeholder="mis. melanggar aturan komunitas soal…"
            className="aks-input w-full resize-y"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs tabular-nums text-ink/50 dark:text-white/50">
              {reason.length}/1000
            </span>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={busySlug !== null}
              className="aks-btn-secondary"
              onClick={() => setTakedownTarget(null)}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busySlug !== null}
              className="aks-btn-danger"
              onClick={() => void takedown()}
            >
              {busySlug ? "Memproses…" : "Turunkan Novel"}
            </button>
          </div>
        </ModalShell>
      )}
    </section>
  );
}

/* ---------- popup Penilaian Admin ---------- */

interface ReviewRow {
  aspect: string;
  max: number;
  /** String biar input angka bisa dikosongkan saat mengetik. */
  score: string;
}

function defaultReviewRows(): ReviewRow[] {
  return AKSPEN_ADMIN_REVIEW_ASPECTS.map((aspect) => ({
    aspect,
    max: AKSPEN_ADMIN_REVIEW_ASPECT_MAX,
    score: "",
  }));
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message && err.message !== err.code
    ? err.message
    : fallback;
}

/** Nilai satu novel: muat penilaian tersimpan (GET), rubrik
 *  5 aspek bawaan × maks 20, kekuatan/masalah/saran, toggle
 *  Terbitkan penilaian, Simpan Draf/Terbitkan, Hapus bila ada.
 *  Gagal muat = form terkunci (jangan timpa yang tak terlihat). */
function AdminReviewDialog({
  novel,
  onClose,
  onSaved,
}: {
  novel: AkspenNovel;
  onClose: () => void;
  onSaved: (review: AkspenNovelAdminReview | null) => void;
}) {
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [hasExisting, setHasExisting] = useState(false);
  const [rows, setRows] = useState<ReviewRow[]>(defaultReviewRows);
  const [strengths, setStrengths] = useState("");
  const [problems, setProblems] = useState("");
  const [suggestions, setSuggestions] = useState("");
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    adminGetAkspenNovelReview(novel.slug)
      .then((review) => {
        if (cancelled) return;
        setHasExisting(review !== null);
        if (review) {
          setRows(
            review.rubric.length > 0
              ? review.rubric.map((item) => ({
                  aspect: item.aspect,
                  max: item.max,
                  score: String(item.score),
                }))
              : defaultReviewRows(),
          );
          setStrengths(review.strengths);
          setProblems(review.problems);
          setSuggestions(review.suggestions);
          setPublished(review.published);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          errorMessage(err, "Penilaian tersimpan belum bisa dimuat."),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [novel.slug, reloadKey]);

  const parsed = rows.map((row) => ({
    ...row,
    value: row.score.trim() === "" ? null : Number(row.score),
  }));
  const valid = parsed.every(
    (row) =>
      row.value !== null &&
      Number.isFinite(row.value) &&
      row.value >= 0 &&
      row.value <= row.max,
  );
  const total = parsed.reduce((sum, row) => sum + (row.value ?? 0), 0);
  const maxTotal = rows.reduce((sum, row) => sum + row.max, 0);

  const save = async (nextPublished: boolean) => {
    if (busy || loading || loadError) return;
    if (!valid) {
      setError(
        "Isi semua skor rubrik sesuai batas tiap aspek dulu ya.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await adminSaveAkspenNovelReview(novel.slug, {
        rubric: parsed.map((row) => ({
          aspect: row.aspect,
          score: row.value as number,
          max: row.max,
        })),
        strengths: strengths.trim(),
        problems: problems.trim(),
        suggestions: suggestions.trim(),
        published: nextPublished,
      });
      // Backend boleh membalas tanpa amplop penilaian; pakai
      // isian form sebagai cerminan tersimpan.
      onSaved(
        saved ?? {
          rubric: parsed.map((row) => ({
            aspect: row.aspect,
            score: row.value as number,
            max: row.max,
          })),
          total,
          maxTotal,
          strengths: strengths.trim(),
          problems: problems.trim(),
          suggestions: suggestions.trim(),
          reviewerName: "",
          published: nextPublished,
          updatedAt: new Date().toISOString(),
        },
      );
    } catch (err) {
      setError(errorMessage(err, "Penilaian gagal disimpan. Coba lagi ya."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    const ok = await confirm(
      `Penilaian Admin untuk “${novel.title}” dihapus permanen dari detail novel dan panel ini.`,
      { title: "Hapus penilaian?", confirmLabel: "Hapus Penilaian" },
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await adminDeleteAkspenNovelReview(novel.slug);
      onSaved(null);
    } catch (err) {
      setError(errorMessage(err, "Penilaian gagal dihapus. Coba lagi ya."));
    } finally {
      setBusy(false);
    }
  };

  const noteField = (
    id: string,
    label: string,
    value: string,
    setValue: (value: string) => void,
    placeholder: string,
  ) => (
    <div className="mt-4">
      <label htmlFor={id} className="aks-label">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={3}
        disabled={busy || loading || Boolean(loadError)}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="aks-input w-full resize-y"
      />
    </div>
  );

  return (
    <ModalShell
      label={`Nilai ${novel.title}`}
      onClose={onClose}
      closeDisabled={busy}
      frosted
      panelClassName="max-w-2xl"
    >
      <h2 className="aks-h2">Penilaian Admin</h2>
      <p className="mt-1 break-words text-sm leading-6 text-ink/70 dark:text-white/70">
        {`“${novel.title}” oleh ${novel.author.displayName}. Penilaian terbit tampil di detail novel buat semua member.`}
      </p>

      {loading ? (
        <div aria-busy="true" className="mt-5 space-y-2">
          <span className="sr-only" role="status">
            Memuat penilaian…
          </span>
          {Array.from({ length: 5 }, (_, i) => (
            <div
              key={i}
              aria-hidden="true"
              className="aks-skeleton h-12 w-full rounded-2xl"
            />
          ))}
        </div>
      ) : loadError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-danger dark:text-danger-bright">
            {loadError}
          </p>
          <button
            type="button"
            className="aks-btn-secondary aks-btn-sm"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Coba Lagi
          </button>
        </div>
      ) : (
        <>
          <fieldset className="mt-5">
            <legend className="aks-label">
              {`Rubrik (total ${reviewScoreText(total)}/${reviewScoreText(maxTotal)})`}
            </legend>
            <div className="mt-2 space-y-2">
              {rows.map((row, i) => (
                <div
                  key={row.aspect}
                  className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-white/50 px-4 py-2.5 dark:border-white/10 dark:bg-black/20"
                >
                  <label
                    htmlFor={`nilai-aspek-${i}`}
                    className="min-w-0 flex-1 break-words text-[15px] font-semibold text-ink dark:text-white"
                  >
                    {row.aspect}
                  </label>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <input
                      id={`nilai-aspek-${i}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={row.max}
                      step={1}
                      value={row.score}
                      disabled={busy}
                      onChange={(e) =>
                        setRows((current) =>
                          current.map((r, j) =>
                            j === i ? { ...r, score: e.target.value } : r,
                          ),
                        )
                      }
                      aria-label={`Skor ${row.aspect}, 0 sampai ${row.max}`}
                      className="aks-input !mt-0 min-h-[44px] w-20 text-center tabular-nums"
                    />
                    <span className="text-sm font-semibold tabular-nums text-ink/55 dark:text-white/55">
                      {`/${row.max}`}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </fieldset>

          {noteField(
            "nilai-kekuatan",
            "Kekuatan",
            strengths,
            setStrengths,
            "Yang sudah kuat dari novel ini…",
          )}
          {noteField(
            "nilai-masalah",
            "Masalah",
            problems,
            setProblems,
            "Yang masih lemah atau mengganggu…",
          )}
          {noteField(
            "nilai-saran",
            "Saran",
            suggestions,
            setSuggestions,
            "Saran perbaikan buat penulisnya…",
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-ink/10 bg-white/50 px-4 py-3.5 dark:border-white/10 dark:bg-black/20">
            <span className="min-w-0">
              <span className="block text-[15px] font-bold">
                Terbitkan penilaian
              </span>
              <span className="block text-[13px] leading-5 text-ink/60 dark:text-white/60">
                {published
                  ? "Tampil di detail novel buat semua member."
                  : "Mati: hanya draf, terlihat admin saja."}
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={published}
              aria-label="Terbitkan penilaian"
              disabled={busy}
              onClick={() => setPublished((v) => !v)}
              className={`relative h-11 w-[76px] shrink-0 rounded-full transition disabled:opacity-60 ${published ? "bg-ice" : "bg-ink/20 dark:bg-white/20"}`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-1 h-9 w-9 rounded-full bg-white shadow transition-all ${published ? "left-[36px]" : "left-1"}`}
              />
              <span
                className={`absolute inset-y-0 flex items-center text-[11px] font-extrabold ${published ? "left-3 text-white" : "right-2.5 text-ink/60 dark:text-white/70"}`}
              >
                {published ? "ON" : "OFF"}
              </span>
            </button>
          </div>
        </>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright"
        >
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {hasExisting && !loading && !loadError && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="aks-btn-danger mr-auto"
          >
            Hapus Penilaian
          </button>
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            className="aks-btn-secondary"
            onClick={onClose}
          >
            Batal
          </button>
          {/* Satu tombol simpan mengikuti toggle: labelnya
              Simpan Draf saat toggle mati, Terbitkan saat nyala,
              biar tidak ada dua perintah yang bertabrakan. */}
          <button
            type="button"
            disabled={busy || loading || Boolean(loadError)}
            className="aks-btn-primary"
            onClick={() => void save(published)}
          >
            {busy
              ? "Menyimpan…"
              : published
                ? "Terbitkan"
                : "Simpan Draf"}
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
