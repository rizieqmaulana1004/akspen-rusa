"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Termbase (per-novel source -> target glossary) manager.
// Without props it offers the author's own novels (Studio hub);
// with `novelSlug` it is locked to that novel — used by the
// editor/translator studio for a contracted book. The backend
// allows the author and workers with an active contract; saving
// an existing source term updates it (upsert), so "edit" is just
// filling the form from a row and saving again.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n";
import {
  deleteTermbaseEntry,
  fetchTermbase,
  saveTermbaseEntry,
  type TermbaseEntry,
} from "@/lib/marketplace";
import { fetchMyNovels, type StudioNovel } from "@/lib/studio";
import { ErrorBox, inputClass, labelClass } from "./MarketplaceUi";
import { StudioSection } from "./StudioUi";

export function TermbaseManager({
  novelSlug,
  novelTitle,
  sectionClassName,
  hideTitleOnMobile,
}: {
  novelSlug?: string;
  novelTitle?: string;
  sectionClassName?: string;
  hideTitleOnMobile?: boolean;
} = {}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const locked = Boolean(novelSlug);
  const [novels, setNovels] = useState<StudioNovel[] | null>(
    locked ? [] : null,
  );
  const [slug, setSlug] = useState(novelSlug ?? "");
  const [entries, setEntries] = useState<TermbaseEntry[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sourceTerm, setSourceTerm] = useState("");
  const [targetTerm, setTargetTerm] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (locked) return;
    let cancelled = false;
    fetchMyNovels()
      .then((list) => {
        if (cancelled) return;
        setNovels(list);
        if (list.length > 0) setSlug((prev) => prev || list[0].slug);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [locked]);

  useEffect(() => {
    if (novelSlug) setSlug(novelSlug);
  }, [novelSlug]);

  // Race antar novel: respons slug lama tidak boleh menimpa
  // daftar istilah novel yang sedang tampil.
  const slugRef = useRef(slug);
  slugRef.current = slug;
  const loadEntries = useCallback(async () => {
    if (!slug) return;
    const forSlug = slug;
    setLoadError(false);
    try {
      const rows = await fetchTermbase(forSlug);
      if (slugRef.current === forSlug) setEntries(rows);
    } catch {
      if (slugRef.current === forSlug) setLoadError(true);
    }
  }, [slug]);

  useEffect(() => {
    setEntries(null);
    void loadEntries();
  }, [loadEntries]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!slug || !sourceTerm.trim() || !targetTerm.trim()) return;
    const forSlug = slug;
    setBusy(true);
    setActionError(null);
    try {
      await saveTermbaseEntry(
        forSlug,
        sourceTerm.trim(),
        targetTerm.trim(),
        note.trim(),
      );
      if (slugRef.current !== forSlug) return;
      setSourceTerm("");
      setTargetTerm("");
      setNote("");
      await loadEntries();
    } catch {
      setActionError(t.mpLoadError);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(entry: TermbaseEntry) {
    if (!slug) return;
    if (
      !(await confirm(
        L(
          `Hapus istilah “${`${entry.sourceTerm} `}” dari glosarium istilah?`,
          `Remove “${`${entry.sourceTerm} `}” from the termbase?`,
        ),
        { destructive: true },
      ))
    ) {
      return;
    }
    const forSlug = slug;
    setDeletingId(entry.id);
    setActionError(null);
    try {
      await deleteTermbaseEntry(forSlug, entry.id);
      if (slugRef.current !== forSlug) return;
      setEntries((prev) => prev?.filter((e) => e.id !== entry.id) ?? prev);
    } catch {
      setActionError(t.mpLoadError);
    } finally {
      setDeletingId(null);
    }
  }

  const title = L("Glosarium Istilah", "Termbase Glossary");
  const subtitle = locked && novelTitle
    ? L(
        `Istilah baku ${novelTitle} — nama tokoh, tempat, dan kata khas yang harus konsisten di semua bab dan terjemahan.`,
        `Fixed terms for ${novelTitle} — character names, places, and signature words that must stay consistent across chapters and translations.`,
      )
    : L(
        "Istilah baku per novel — nama tokoh, tempat, dan kata khas yang harus konsisten di semua bab dan terjemahan.",
        "Fixed terms per novel — character names, places, and signature words that must stay consistent across chapters and translations.",
      );

  return (
    <StudioSection title={title} subtitle={subtitle} className={sectionClassName} hideTitleOnMobile={hideTitleOnMobile}>
      {!locked && novels === null && !loadError ? (
        <p role="status" className="text-sm font-semibold text-ink/60 dark:text-white/60">
          {t.mpLoading}
        </p>
      ) : !locked && novels !== null && novels.length === 0 && !loadError ? (
        <div className="aks-empty"><p className="aks-empty-sub !mt-0">
          {L(
            "Belum ada novel. Glosarium istilah melekat per novel, jadi buat novel dulu baru isi istilahnya.",
            "No novel yet. The termbase belongs to a novel, so create one first, then add its terms.",
          )}
        </p></div>
      ) : (
        <>
          {!locked && novels && novels.length > 0 && (
            <select
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              aria-label={title}
              className="min-h-[44px] max-w-full rounded-lg border border-ink/15 bg-white px-3 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
            >
              {novels.map((novel) => (
                <option key={novel.slug} value={novel.slug}>
                  {novel.title}
                </option>
              ))}
            </select>
          )}

          {loadError ? (
            <ErrorBox message={t.mpLoadError} onRetry={() => void loadEntries()} />
          ) : entries === null ? (
            <p role="status" className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
              {t.mpLoading}
            </p>
          ) : entries.length === 0 ? (
            <div className="aks-empty mt-4"><p className="aks-empty-sub !mt-0">
              {L(
                "Glosarium istilah masih kosong. Tambahkan istilah pertama di bawah — misalnya nama tokoh dan padanan bakunya.",
                "The termbase is still empty. Add the first term below — a character name and its fixed equivalent, for example.",
              )}
            </p></div>
          ) : (
            <dl className="mt-4 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3"
                >
                  <dt className="font-reader text-[16px] font-semibold text-ink dark:text-white">
                    {`${entry.sourceTerm} `}
                  </dt>
                  <dd className="min-w-0 flex-1 text-sm text-ink/75 dark:text-white/75">
                    <span aria-hidden="true" className="mr-2 text-ice-deep dark:text-ice-bright">{" → "}</span>
                    <span className="font-semibold text-ice-deep dark:text-ice-bright">
                      {entry.targetTerm}
                    </span>
                    {entry.note && (
                      <span className="aks-meta block">
                        {entry.note}
                      </span>
                    )}
                  </dd>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSourceTerm(entry.sourceTerm);
                        setTargetTerm(entry.targetTerm);
                        setNote(entry.note);
                      }}
                      className="aks-btn-ghost aks-btn-sm"
                    >
                      {L("Ubah", "Edit")}
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === entry.id}
                      onClick={() => void onDelete(entry)}
                      className="aks-btn-danger aks-btn-sm"
                    >
                      {deletingId === entry.id ? t.mpLoading : t.deleteComment}
                    </button>
                  </span>
                </div>
              ))}
            </dl>
          )}

          {actionError && <ErrorBox message={actionError} />}

          <form
            onSubmit={(e) => void onSave(e)}
            className="mt-5 grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))]"
          >
            <div>
              <label htmlFor="termbase-source" className={labelClass}>
                {L("Istilah asal", "Source term")}
              </label>
              <input
                id="termbase-source"
                value={sourceTerm}
                onChange={(e) => setSourceTerm(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div>
              <label htmlFor="termbase-target" className={labelClass}>
                {L("Padanan baku", "Fixed equivalent")}
              </label>
              <input
                id="termbase-target"
                value={targetTerm}
                onChange={(e) => setTargetTerm(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="termbase-note" className={labelClass}>
                {L("Catatan (opsional)", "Note (optional)")}
              </label>
              <input
                id="termbase-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy || !slug || !sourceTerm.trim() || !targetTerm.trim()}
                className="aks-btn-primary"
              >
                {busy ? t.submitting : L("Simpan Istilah", "Save Term")}
              </button>
            </div>
          </form>
        </>
      )}
    </StudioSection>
  );
}
