"use client";

// /lists/[id] — one reading list (koleksi baca). Public lists open
// for anyone (shareable link); private lists only for the owner —
// the backend 404s otherwise, and this page says so honestly instead
// of pretending the list is empty. Owners can remove novels and flip
// visibility from here.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import { NovelCard } from "@/components/NovelCard";
import {
  ApiError,
  fetchReadingList,
  removeNovelFromReadingList,
  updateReadingList,
  type ReadingList,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { Novel } from "@/lib/mock";

const gridClass =
  "grid grid-cols-2 gap-x-4 gap-y-8 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5";

export function ReadingListDetailClient({ id }: { id: string }) {
  const { lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const [list, setList] = useState<ReadingList | null>(null);
  const [novels, setNovels] = useState<Novel[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">(
    "loading",
  );
  const [copied, setCopied] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const idn = lang === "id";
  const load = useCallback(() => {
    setState("loading");
    fetchReadingList(id)
      .then(({ list: nextList, novels: nextNovels }) => {
        setList(nextList);
        setNovels(nextNovels);
        setState("ready");
        document.title = `${nextList.title} — AKSPEN RUSA`;
      })
      .catch((err) => {
        setState(
          err instanceof ApiError && err.status === 404 ? "missing" : "error",
        );
      });
  }, [id]);

  // Wait for auth to settle so an owner's private list does not flash
  // the 404 state before the token is attached.
  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, user?.id, load]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable: no fake success.
    }
  }

  async function togglePublic() {
    if (!list) return;
    setActionError(false);
    try {
      setList(await updateReadingList(list.id, { isPublic: !list.isPublic }));
    } catch {
      setActionError(true);
    }
  }

  async function saveEdit() {
    if (!list || !editTitle.trim() || savingEdit) return;
    setSavingEdit(true);
    setActionError(false);
    try {
      const updated = await updateReadingList(list.id, {
        title: editTitle.trim(),
        description: editDescription.trim(),
      });
      setList(updated);
      document.title = `${updated.title} — AKSPEN RUSA`;
      setEditOpen(false);
    } catch {
      setActionError(true);
    } finally {
      setSavingEdit(false);
    }
  }

  async function removeNovel(slug: string) {
    if (!list) return;
    setBusySlug(slug);
    setActionError(false);
    try {
      await removeNovelFromReadingList(list.id, slug);
      setNovels((prev) => prev.filter((n) => n.slug !== slug));
      setList({ ...list, novelCount: Math.max(0, list.novelCount - 1) });
    } catch {
      setActionError(true);
    } finally {
      setBusySlug(null);
    }
  }

  if (state === "loading") {
    return (
      <div className="pb-4 pt-6 sm:pt-8" role="status" aria-busy="true" aria-label={idn ? "Memuat koleksi" : "Loading list"}>
        <div aria-hidden="true" className="aks-skeleton h-9 w-2/3 max-w-md" />
        <div aria-hidden="true" className="aks-skeleton mt-3 h-4 w-1/3 max-w-xs" />
        <div aria-hidden="true" className={`mt-10 ${gridClass}`}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i}>
              <div className="aks-skeleton aspect-[3/4] w-full" />
              <div className="aks-skeleton mt-3 h-4 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (state !== "ready" || !list) {
    return (
      <div className="pb-4 pt-6 sm:pt-8">
        <div className="aks-empty max-w-xl">
          <p role="alert" className="aks-empty-title">
            {state === "missing"
              ? idn
                ? "Koleksi ini tidak ditemukan atau bersifat pribadi."
                : "This list was not found, or it is private."
              : idn
                ? "Gagal memuat koleksi. Coba lagi."
                : "Could not load this list. Please try again."}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {state === "error" && (
              <button type="button" onClick={load} className="aks-btn-primary">
                {idn ? "Coba Lagi" : "Retry"}
              </button>
            )}
            <Link href="/library" className="aks-btn-secondary">
              {idn ? "Ke Perpustakaan" : "Go to Library"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-4 pt-6 sm:pt-8">
      <p className="aks-kicker">{idn ? "Koleksi Baca" : "Reading List"}</p>
      <h1 className="aks-page-title mt-1 break-words">{list.title}</h1>
      {list.description && (
        <p className="aks-page-sub max-w-2xl break-words">{list.description}</p>
      )}
      <p className="aks-meta mt-3 break-words tabular-nums">
        {idn ? `oleh ${list.ownerName}` : `by ${list.ownerName}`}
        {" · "}
        {`${novels.length} novel`}
        {" · "}
        {list.isPublic
          ? idn
            ? "Publik"
            : "Public"
          : idn
            ? "Pribadi"
            : "Private"}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {list.isPublic && (
          <button type="button" onClick={() => void copyLink()} className="aks-btn-secondary">
            {copied
              ? idn
                ? "Tautan Tersalin"
                : "Link Copied"
              : idn
                ? "Salin Tautan"
                : "Copy Link"}
          </button>
        )}
        {list.isMine && (
          <button
            type="button"
            aria-expanded={editOpen}
            onClick={() => {
              setEditTitle(list.title);
              setEditDescription(list.description ?? "");
              setEditOpen((v) => !v);
            }}
            className="aks-btn-secondary"
          >
            {idn ? "Ubah Koleksi" : "Edit List"}
          </button>
        )}
        {list.isMine && (
          <button type="button" onClick={() => void togglePublic()} className="aks-btn-secondary">
            {list.isPublic
              ? idn
                ? "Jadikan Pribadi"
                : "Make Private"
              : idn
                ? "Jadikan Publik"
                : "Make Public"}
          </button>
        )}
        <Link href="/library" className="aks-btn-ghost">
          {idn ? "← Perpustakaan" : "← Library"}
        </Link>
      </div>
      {editOpen && list.isMine && (
        <div className="aks-card mt-5 max-w-xl p-4 sm:p-5">
          <label className="aks-label" htmlFor="reading-list-edit-title">
            {idn ? "Nama koleksi" : "List name"}
          </label>
          <input
            id="reading-list-edit-title"
            value={editTitle}
            maxLength={80}
            onChange={(e) => setEditTitle(e.target.value)}
            className="aks-input"
          />
          <input
            value={editDescription}
            maxLength={300}
            onChange={(e) => setEditDescription(e.target.value)}
            placeholder={idn ? "Deskripsi singkat (opsional)" : "Short description (optional)"}
            aria-label={idn ? "Deskripsi singkat (opsional)" : "Short description (optional)"}
            className="aks-input mt-3"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!editTitle.trim() || savingEdit}
              onClick={() => void saveEdit()}
              className="aks-btn-primary disabled:opacity-60"
            >
              {savingEdit
                ? idn
                  ? "Menyimpan…"
                  : "Saving…"
                : idn
                  ? "Simpan"
                  : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="aks-btn-ghost"
            >
              {idn ? "Batal" : "Cancel"}
            </button>
          </div>
        </div>
      )}
      <span aria-hidden="true" className="mt-6 block border-b border-ink/15 dark:border-white/15" />

      {actionError && (
        <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {idn ? "Gagal menyimpan. Coba lagi." : "Could not save. Please try again."}
        </p>
      )}

      {novels.length === 0 ? (
        <div className="aks-empty mt-8 max-w-xl">
          <p className="aks-empty-title">
            {idn ? "Koleksi ini masih kosong." : "This list is still empty."}
          </p>
          <p className="aks-page-sub">
            {idn
              ? "Tambahkan novel dari tombol ⋯ di halaman detail novel, pilih “Tambah ke Koleksi”."
              : "Add novels from the ⋯ menu on a novel's detail page, choose “Add to Reading List”."}
          </p>
          <Link href="/jelajahi" className="aks-btn-primary mt-5">
            {idn ? "Lihat Katalog →" : "Browse the Catalog →"}
          </Link>
        </div>
      ) : (
        <div className={`mt-8 ${gridClass}`}>
          {novels.map((novel) => (
            <NovelCard
              key={novel.id}
              novel={novel}
              footer={
                list.isMine ? (
                  <button
                    type="button"
                    disabled={busySlug === novel.slug}
                    aria-label={`${idn ? "Keluarkan dari koleksi" : "Remove from list"}: ${novel.title}`}
                    onClick={() => void removeNovel(novel.slug)}
                    className="aks-btn-ghost aks-btn-sm mt-3 w-full text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10"
                  >
                    {idn ? "Keluarkan" : "Remove"}
                  </button>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
