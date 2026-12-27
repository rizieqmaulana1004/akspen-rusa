"use client";

// Moderasi Novel Member di Panel Admin (izin content_moderation,
// kontrak backend 000127): daftar karya yang pernah punya baris
// publikasi, Turunkan (takedown + alasan opsional, lengket) /
// Pulihkan (restore -> unpublished, penulis terbitkan lagi
// sendiri). Admin tidak menerbitkan karya orang. Hapus komentar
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
  adminListAkspenNovels,
  adminRestoreAkspenNovel,
  adminTakedownAkspenNovel,
  novelGenreLabel,
  novelStatusText,
  type AkspenAdminNovelStatus,
  type AkspenNovel,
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
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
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
                <span className="flex shrink-0 items-center gap-1 max-sm:ml-[52px]">
                  {novel.publicationStatus === "published" && (
                    <Link
                      href={`/novel/${encodeURIComponent(novel.slug)}`}
                      className="inline-flex min-h-[44px] items-center px-2 text-sm font-bold text-ice-deep hover:underline dark:text-ice-bright"
                    >
                      Lihat
                    </Link>
                  )}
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
