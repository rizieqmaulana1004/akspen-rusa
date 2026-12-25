"use client";

// Reading lists (koleksi baca, 000065): curated shelves over the flat
// library. Private by default; a public list is shareable and shows
// on the owner's profile. This file carries the Library-page section
// (create / publish / delete own shelves) and the "Tambah ke Koleksi"
// picker used from the novel action bar.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import { ModalShell } from "@/components/ModalShell";
import { NovelCover } from "@/components/NovelCover";
import {
  addNovelToReadingList,
  createReadingList,
  deleteReadingList,
  fetchMyReadingLists,
  fetchUserReadingLists,
  updateReadingList,
  type ReadingList,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

function listCopy(lang: "id" | "en") {
  return lang === "id"
    ? {
        title: "Koleksi Baca",
        subtitle:
          "Kelompokkan novel ke koleksi buatanmu. Koleksi publik dapat dibagikan dan tampil di profilmu.",
        create: "Buat Koleksi",
        nameLabel: "Nama koleksi",
        close: "Tutup",
        namePlaceholder: "Nama koleksi, mis. Favorit Sepanjang Masa",
        descPlaceholder: "Deskripsi singkat (opsional)",
        publicLabel: "Publik — siapa pun bisa melihat",
        privateLabel: "Pribadi",
        publicBadge: "Publik",
        novels: (n: number) => `${n} novel`,
        empty: "Belum ada koleksi. Buat koleksi pertamamu, lalu tambahkan novel dari halaman detailnya.",
        loadError: "Gagal memuat koleksi. Coba lagi.",
        saveError: "Gagal menyimpan. Coba lagi.",
        retry: "Coba Lagi",
        makePublic: "Jadikan Publik",
        makePrivate: "Jadikan Pribadi",
        remove: "Hapus Koleksi",
        confirmRemove: "Hapus koleksi ini? Novel di dalamnya tetap ada di Perpustakaan.",
        cancel: "Batal",
        yesRemove: "Ya, Hapus",
        open: "Buka Koleksi",
        creating: "Membuat…",
      }
    : {
        title: "Reading Lists",
        subtitle:
          "Group novels into lists you create. Public lists can be shared and appear on your profile.",
        create: "Create List",
        nameLabel: "List name",
        close: "Close",
        namePlaceholder: "List name, e.g. All-Time Favourites",
        descPlaceholder: "Short description (optional)",
        publicLabel: "Public — anyone can view",
        privateLabel: "Private",
        publicBadge: "Public",
        novels: (n: number) => `${n} novels`,
        empty: "No lists yet. Create your first shelf, then add novels from their detail pages.",
        loadError: "Could not load your lists. Please try again.",
        saveError: "Could not save. Please try again.",
        retry: "Retry",
        makePublic: "Make Public",
        makePrivate: "Make Private",
        remove: "Delete List",
        confirmRemove: "Delete this list? Its novels stay in your Library.",
        cancel: "Cancel",
        yesRemove: "Yes, Delete",
        open: "Open List",
        creating: "Creating…",
      };
}

export function ReadingListCard({
  list,
  actions,
}: {
  list: ReadingList;
  actions?: React.ReactNode;
}) {
  const { lang } = useI18n();
  const c = listCopy(lang);
  return (
    <article className="aks-card flex h-full flex-col p-4">
      <Link
        href={`/lists/${list.id}`}
        aria-label={`${c.open}: ${list.title}`}
        className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
      >
        {/* Preview covers: up to four, overlapping like books on a shelf. */}
        <div aria-hidden="true" className="flex min-h-[84px] items-end">
          {list.preview.length === 0 ? (
            <span className="flex h-[84px] w-[63px] items-center justify-center rounded-md border border-dashed border-ink/20 text-ink/35 dark:border-white/20 dark:text-white/35">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5v15Zm0 0A2.5 2.5 0 0 0 6.5 22H20v-5" />
              </svg>
            </span>
          ) : (
            list.preview.map((novel, i) => (
              <span
                key={novel.slug}
                className={i > 0 ? "-ml-4" : ""}
                style={{ zIndex: list.preview.length - i }}
              >
                <NovelCover
                  title={novel.title}
                  genre={novel.genre}
                  coverUrl={novel.coverUrl}
                  coverTone=""
                  compact
                  bare
                  className="aspect-[3/4] w-[63px] shadow-[0_6px_16px_-8px_rgba(16,24,40,0.45)]"
                />
              </span>
            ))
          )}
        </div>
        <h3 className="mt-3 line-clamp-2 font-reader text-lead font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright">
          {list.title}
        </h3>
      </Link>
      {list.description && (
        <p className="mt-1 line-clamp-2 text-sm leading-6 text-ink/70 dark:text-white/70">
          {list.description}
        </p>
      )}
      <p className="aks-meta mt-2 tabular-nums">
        {c.novels(list.novelCount)}
        {" · "}
        {list.isPublic ? c.publicBadge : c.privateLabel}
        {!list.isMine && list.ownerName ? ` · ${list.ownerName}` : ""}
      </p>
      {actions && <div className="mt-auto pt-4">{actions}</div>}
    </article>
  );
}

/** Library-page section: own shelves + create form. Renders nothing
 *  for guests (the library page already shows its login pitch). */
export function ReadingListsSection() {
  const { lang } = useI18n();
  const c = listCopy(lang);
  const { user } = useAuth();
  const [lists, setLists] = useState<ReadingList[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(false);
    fetchMyReadingLists()
      .then(setLists)
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    if (user) load();
    else setLists(null);
  }, [user, load]);

  if (!user) return null;

  async function submitCreate() {
    if (!title.trim() || saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      const created = await createReadingList({
        title: title.trim(),
        description: description.trim(),
        isPublic,
      });
      setLists((prev) => [created, ...(prev ?? [])]);
      setTitle("");
      setDescription("");
      setIsPublic(false);
      setFormOpen(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  async function togglePublic(list: ReadingList) {
    setBusyId(list.id);
    setSaveError(false);
    try {
      const updated = await updateReadingList(list.id, {
        isPublic: !list.isPublic,
      });
      setLists((prev) =>
        (prev ?? []).map((l) => (l.id === list.id ? updated : l)),
      );
    } catch {
      setSaveError(true);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(list: ReadingList) {
    setBusyId(list.id);
    setSaveError(false);
    try {
      await deleteReadingList(list.id);
      setLists((prev) => (prev ?? []).filter((l) => l.id !== list.id));
      setConfirmId(null);
    } catch {
      setSaveError(true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label={c.title} className="mt-14">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="aks-section-title">{c.title}</h2>
          <p className="aks-page-sub max-w-xl">{c.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen((v) => !v)}
          aria-expanded={formOpen}
          className="aks-btn-secondary shrink-0"
        >
          {`+ ${c.create}`}
        </button>
      </div>

      {formOpen && (
        <div className="aks-card mt-5 max-w-xl p-4 sm:p-5">
          <label className="aks-label" htmlFor="reading-list-title">
            {c.nameLabel}
          </label>
          <input
            id="reading-list-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={c.namePlaceholder}
            className="aks-input"
          />
          <input
            value={description}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={c.descPlaceholder}
            aria-label={c.descPlaceholder}
            className="aks-input mt-3"
          />
          <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-medium text-ink/85 dark:text-white/85">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-ice-deep"
            />
            {c.publicLabel}
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!title.trim() || saving}
              onClick={() => void submitCreate()}
              className="aks-btn-primary disabled:opacity-60"
            >
              {saving ? c.creating : c.create}
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="aks-btn-ghost"
            >
              {c.cancel}
            </button>
          </div>
        </div>
      )}

      {saveError && (
        <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {c.saveError}
        </p>
      )}

      {lists === null && !loadError ? (
        <div role="status" aria-label={c.title} aria-busy="true" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} aria-hidden="true" className="aks-skeleton h-48" />
          ))}
        </div>
      ) : loadError ? (
        <div className="aks-empty mt-6 max-w-xl">
          <p role="alert" className="aks-empty-title">{c.loadError}</p>
          <button type="button" onClick={load} className="aks-btn-primary mt-5">
            {c.retry}
          </button>
        </div>
      ) : lists !== null && lists.length === 0 ? (
        <p className="aks-meta mt-6 max-w-xl leading-6">{c.empty}</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(lists ?? []).map((list) => (
            <ReadingListCard
              key={list.id}
              list={list}
              actions={
                confirmId === list.id ? (
                  <div className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 dark:border-danger-bright/30 dark:bg-danger/10">
                    <p className="text-[13px] font-semibold leading-snug text-danger dark:text-danger-bright">
                      {c.confirmRemove}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === list.id}
                        onClick={() => void remove(list)}
                        className="aks-btn-danger aks-btn-sm flex-1 whitespace-nowrap !px-2"
                      >
                        {c.yesRemove}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(null)}
                        className="aks-btn-ghost aks-btn-sm flex-1 whitespace-nowrap !px-2"
                      >
                        {c.cancel}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === list.id}
                      onClick={() => void togglePublic(list)}
                      className="aks-btn-secondary aks-btn-sm flex-1 whitespace-nowrap !px-2"
                    >
                      {list.isPublic ? c.makePrivate : c.makePublic}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === list.id}
                      onClick={() => setConfirmId(list.id)}
                      className="aks-btn-ghost aks-btn-sm flex-1 whitespace-nowrap !px-2 text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10"
                    >
                      {c.remove}
                    </button>
                  </div>
                )
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** "Tambah ke Koleksi" picker modal for one novel. */
export function AddToReadingListModal({
  slug,
  novelTitle,
  onClose,
}: {
  slug: string;
  novelTitle: string;
  onClose: () => void;
}) {
  const { lang } = useI18n();
  const c = listCopy(lang);
  const [lists, setLists] = useState<ReadingList[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const load = useCallback(() => {
    setLoadError(false);
    fetchMyReadingLists()
      .then(setLists)
      .catch(() => setLoadError(true));
  }, []);

  useEffect(load, [load]);

  async function add(list: ReadingList) {
    setBusyId(list.id);
    setSaveError(false);
    try {
      await addNovelToReadingList(list.id, slug);
      setAddedId(list.id);
      setLists((prev) =>
        (prev ?? []).map((l) =>
          l.id === list.id ? { ...l, novelCount: l.novelCount + 1 } : l,
        ),
      );
    } catch {
      setSaveError(true);
    } finally {
      setBusyId(null);
    }
  }

  async function createAndAdd() {
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    setSaveError(false);
    try {
      const created = await createReadingList({ title: newTitle.trim() });
      await addNovelToReadingList(created.id, slug);
      setLists((prev) => [
        { ...created, novelCount: 1 },
        ...(prev ?? []),
      ]);
      setAddedId(created.id);
      setNewTitle("");
    } catch {
      setSaveError(true);
    } finally {
      setCreating(false);
    }
  }

  const heading =
    lang === "id" ? "Tambah ke Koleksi" : "Add to Reading List";
  return (
    <ModalShell label={heading} onClose={onClose} panelClassName="max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="aks-h2">{heading}</h3>
          <p className="aks-meta mt-1 line-clamp-1">{novelTitle}</p>
        </div>
        <button
          type="button"
          aria-label={c.close}
          onClick={onClose}
          className="aks-icon-btn shrink-0 text-lg"
        >
          ×
        </button>
      </div>

      {saveError && (
        <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {c.saveError}
        </p>
      )}

      {lists === null && !loadError ? (
        <div role="status" aria-label={heading} aria-busy="true" className="mt-5 space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} aria-hidden="true" className="aks-skeleton h-12" />
          ))}
        </div>
      ) : loadError ? (
        <div className="mt-5">
          <p role="alert" className="text-sm font-medium text-danger dark:text-danger-bright">
            {c.loadError}
          </p>
          <button type="button" onClick={load} className="aks-btn-primary mt-4">
            {c.retry}
          </button>
        </div>
      ) : (
        <>
          {(lists ?? []).length > 0 && (
            <ul className="mt-5 divide-y divide-ink/[0.07] border-y border-ink/10 dark:divide-white/[0.07] dark:border-white/10">
              {(lists ?? []).map((list) => (
                <li key={list.id}>
                  <button
                    type="button"
                    disabled={busyId === list.id || addedId === list.id}
                    onClick={() => void add(list)}
                    className="flex min-h-[52px] w-full items-center gap-3 px-2 py-2 text-left transition hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice disabled:opacity-70 dark:hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                        {list.title}
                      </span>
                      <span className="aks-meta tabular-nums">
                        {c.novels(list.novelCount)}
                        {" · "}
                        {list.isPublic ? c.publicBadge : c.privateLabel}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={
                        addedId === list.id
                          ? "shrink-0 text-sm font-semibold text-ice-deep dark:text-ice-bright"
                          : "shrink-0 text-lg leading-none text-ink/40 dark:text-white/40"
                      }
                    >
                      {addedId === list.id ? "✓" : "+"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex gap-2">
            <input
              value={newTitle}
              maxLength={80}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void createAndAdd();
              }}
              placeholder={c.namePlaceholder}
              aria-label={c.namePlaceholder}
              className="aks-input min-w-0 flex-1"
            />
            <button
              type="button"
              disabled={!newTitle.trim() || creating}
              onClick={() => void createAndAdd()}
              className="aks-btn-primary shrink-0 disabled:opacity-60"
            >
              {creating ? c.creating : c.create}
            </button>
          </div>
          {addedId && (
            <p role="status" className="mt-4 text-sm font-medium text-ice-deep dark:text-ice-bright">
              {lang === "id"
                ? "Sudah ditambahkan ke koleksi."
                : "Added to your list."}
            </p>
          )}
        </>
      )}
    </ModalShell>
  );
}

/** Public shelves on a profile page. Renders nothing while loading,
 *  on error, or when the user has no public lists — a profile must
 *  never grow an empty section for a feature its owner does not use. */
export function PublicReadingLists({ userId }: { userId: string }) {
  const { lang } = useI18n();
  const c = listCopy(lang);
  const [lists, setLists] = useState<ReadingList[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchUserReadingLists(userId)
      .then((next) => {
        if (!cancelled) setLists(next);
      })
      .catch(() => {
        // Shelves are decoration on the profile; failure hides them.
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (lists.length === 0) return null;
  return (
    <section aria-label={c.title} className="mt-12">
      <h2 className="aks-section-title">{c.title}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {lists.map((list) => (
          <ReadingListCard key={list.id} list={list} />
        ))}
      </div>
    </section>
  );
}
