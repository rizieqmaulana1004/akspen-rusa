"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Admin: homepage hero slides. List with active toggle, schedule, and
// move up/down ordering; create/edit form with bilingual (ID/EN) fields.
// All writes go through the admin API (role enforced server-side).

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AdminGuard,
  AdminIconButton,
  AdminSheet,
  AdminShell,
  AdminShowMore,
  AdminToolbar,
  adminErrorMessage,
  useVisibleCount,
} from "@/components/AdminUi";
import {
  ErrorBox,
  StatusBadge,
  SuccessBox,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/MarketplaceUi";
import { HeroSlidePreview } from "@/components/HeroCarousel";
import { NovelCover } from "@/components/NovelCover";
import {
  adminCreateHeroSlide,
  adminDeleteHeroSlide,
  adminListHeroSlides,
  adminMoveHeroSlide,
  adminUpdateHeroSlide,
  adminUploadHeroBanner,
  fetchBrowseNovels,
  type AdminHeroSlide,
  type HeroSlideNovel,
  type HeroSlideInput,
  type HeroSlideKind,
} from "@/lib/api";
import { useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import type { PromoSlide } from "@/lib/heroSlides";
import type { Novel } from "@/lib/mock";

interface SlideForm {
  kind: HeroSlideKind;
  kickerId: string;
  kickerEn: string;
  titleId: string;
  titleEn: string;
  bodyId: string;
  bodyEn: string;
  ctaLabelId: string;
  ctaLabelEn: string;
  ctaHref: string;
  secondaryLabelId: string;
  secondaryLabelEn: string;
  secondaryHref: string;
  novelSlug: string;
  imageUrl: string;
  glyph: string;
  sortOrder: string;
  isActive: boolean;
  startsAt: string; // datetime-local value, "" = none
  endsAt: string;
}

const EMPTY_FORM: SlideForm = {
  kind: "custom",
  kickerId: "",
  kickerEn: "",
  titleId: "",
  titleEn: "",
  bodyId: "",
  bodyEn: "",
  ctaLabelId: "",
  ctaLabelEn: "",
  ctaHref: "",
  secondaryLabelId: "",
  secondaryLabelEn: "",
  secondaryHref: "",
  novelSlug: "",
  imageUrl: "",
  glyph: "✦",
  sortOrder: "0",
  isActive: true,
  startsAt: "",
  endsAt: "",
};

/** ISO timestamp -> datetime-local value in the admin's local timezone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** datetime-local value -> ISO timestamp (null when blank/invalid). */
function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function kindLabel(t: Dict, kind: HeroSlideKind): string {
  switch (kind) {
    case "event":
      return t.adminKindEvent;
    case "marketplace":
      return t.adminKindMarketplace;
    case "novel":
      return t.adminKindNovel;
    case "banner":
      return t.adminKindBanner;
    default:
      return t.adminKindCustom;
  }
}

function formatDateTime(iso: string, lang: UiLanguage): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function scheduleText(t: Dict, lang: UiLanguage, slide: AdminHeroSlide): string {
  if (!slide.startsAt && !slide.endsAt) return t.adminNoSchedule;
  if (slide.startsAt && slide.endsAt) {
    return `${formatDateTime(slide.startsAt, lang)} → ${formatDateTime(slide.endsAt, lang)}`;
  }
  if (slide.startsAt) return `${t.adminStartsAt}: ${formatDateTime(slide.startsAt, lang)}`;
  return `${t.adminEndsAt}: ${formatDateTime(slide.endsAt as string, lang)}`;
}

function sortSlides(slides: AdminHeroSlide[]): AdminHeroSlide[] {
  return [...slides].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt),
  );
}

function BilingualField({
  label,
  idValue,
  enValue,
  onId,
  onEn,
  textarea = false,
  required = false,
}: {
  label: string;
  idValue: string;
  enValue: string;
  onId: (v: string) => void;
  onEn: (v: string) => void;
  textarea?: boolean;
  required?: boolean;
}) {
  const render = (value: string, onChange: (v: string) => void, langLabel: string) => (
    <label className={labelClass}>
      {label} ({langLabel}){required ? " *" : ""}
      {textarea ? (
        <textarea
          className={`${inputClass} min-h-[96px]`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
      ) : (
        <input
          className={inputClass}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {render(idValue, onId, "ID")}
      {render(enValue, onEn, "EN")}
    </div>
  );
}

function HeroAdmin() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [slides, setSlides] = useState<AdminHeroSlide[]>([]);
  // Slide cards are tall; bound the list (slice from 0, so the
  // move up/down index stays the global order index).
  const slidePages = useVisibleCount(10);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SlideForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pickedNovel, setPickedNovel] = useState<HeroSlideNovel | null>(null);
  const [novelQuery, setNovelQuery] = useState("");
  const [novelResults, setNovelResults] = useState<Novel[]>([]);
  const [novelSearching, setNovelSearching] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setSlides(sortSlides(await adminListHeroSlides()));
    } catch (err) {
      setLoadError(adminErrorMessage(t, err));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = <K extends keyof SlideForm>(key: K, value: SlideForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // Novel picker search (debounced) for kind='novel' slides.
  useEffect(() => {
    if (!formOpen || form.kind !== "novel") return;
    const q = novelQuery.trim();
    const timer = window.setTimeout(() => {
      setNovelSearching(true);
      fetchBrowseNovels(q ? { q } : {})
        .then(({ novels }) => setNovelResults(novels.slice(0, 8)))
        .catch(() => setNovelResults([]))
        .finally(() => setNovelSearching(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [formOpen, form.kind, novelQuery]);

  function pickNovel(novel: Novel) {
    setPickedNovel({
      slug: novel.slug,
      title: novel.title,
      author: novel.author.displayName,
      genre: novel.genre,
      synopsis: novel.synopsis,
      coverUrl: novel.coverUrl,
    });
    setForm((prev) => ({
      ...prev,
      novelSlug: novel.slug,
      titleId: prev.titleId || novel.title,
      titleEn: prev.titleEn || novel.title,
      bodyId: prev.bodyId || novel.synopsis.slice(0, 300),
      bodyEn: prev.bodyEn || novel.synopsis.slice(0, 300),
      kickerId: prev.kickerId || "Pilihan Editor",
      kickerEn: prev.kickerEn || "Editor's Pick",
      ctaLabelId: prev.ctaLabelId || "Baca Bab",
      ctaLabelEn: prev.ctaLabelEn || "Read Now",
      ctaHref: prev.ctaHref || `/novel/${novel.id}`,
    }));
  }

  async function onBannerFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const url = await adminUploadHeroBanner(file);
      setField("imageUrl", url);
    } catch (err) {
      setFormError(adminErrorMessage(t, err));
    } finally {
      setUploading(false);
    }
  }

  function openForm(next: SlideForm, id: string | null) {
    setForm(next);
    setEditingId(id);
    setFormError(null);
    setNotice(null);
    setFormOpen(true);
  }

  function openCreate() {
    setPickedNovel(null);
    setNovelQuery("");
    const nextOrder = slides.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
    openForm({ ...EMPTY_FORM, sortOrder: String(nextOrder) }, null);
  }

  function openEdit(slide: AdminHeroSlide) {
    openForm(
      {
        kind: slide.kind,
        kickerId: slide.kickerId,
        kickerEn: slide.kickerEn,
        titleId: slide.titleId,
        titleEn: slide.titleEn,
        bodyId: slide.bodyId,
        bodyEn: slide.bodyEn,
        ctaLabelId: slide.ctaLabelId,
        ctaLabelEn: slide.ctaLabelEn,
        ctaHref: slide.ctaHref,
        secondaryLabelId: slide.secondaryLabelId,
        secondaryLabelEn: slide.secondaryLabelEn,
        secondaryHref: slide.secondaryHref,
        novelSlug: slide.novelSlug ?? "",
        imageUrl: slide.imageUrl ?? "",
        glyph: slide.glyph,
        sortOrder: String(slide.sortOrder),
        isActive: slide.isActive,
        startsAt: toLocalInput(slide.startsAt),
        endsAt: toLocalInput(slide.endsAt),
      },
      slide.id,
    );
    setPickedNovel(slide.novel);
    setNovelQuery("");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.titleId.trim() || !form.titleEn.trim()) {
      setFormError(t.adminTitleRequired);
      return;
    }
    if (form.kind === "banner" && !form.imageUrl) {
      setFormError(t.adminBannerRequired);
      return;
    }
    if (form.kind === "novel" && !form.novelSlug.trim()) {
      setFormError(t.adminNovelRequired);
      return;
    }
    const input: HeroSlideInput = {
      kind: form.kind,
      kickerId: form.kickerId.trim(),
      kickerEn: form.kickerEn.trim(),
      titleId: form.titleId.trim(),
      titleEn: form.titleEn.trim(),
      bodyId: form.bodyId.trim(),
      bodyEn: form.bodyEn.trim(),
      ctaLabelId: form.ctaLabelId.trim(),
      ctaLabelEn: form.ctaLabelEn.trim(),
      ctaHref: form.ctaHref.trim(),
      secondaryLabelId: form.secondaryLabelId.trim(),
      secondaryLabelEn: form.secondaryLabelEn.trim(),
      secondaryHref: form.secondaryHref.trim(),
      novelSlug: form.kind === "novel" ? form.novelSlug.trim() || null : null,
      imageUrl: form.imageUrl || null,
      glyph: form.glyph.trim(),
      sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
      isActive: form.isActive,
      startsAt: fromLocalInput(form.startsAt),
      endsAt: fromLocalInput(form.endsAt),
    };
    setSaving(true);
    setFormError(null);
    try {
      const saved = editingId
        ? await adminUpdateHeroSlide(editingId, input)
        : await adminCreateHeroSlide(input);
      setSlides((prev) =>
        sortSlides([...prev.filter((s) => s.id !== saved.id), saved]),
      );
      setFormOpen(false);
      setEditingId(null);
      setNotice(`${t.adminSlideSaved} ${form.titleId.trim()}`);
    } catch (err) {
      setFormError(adminErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function runRowAction(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setActionError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  const toggleActive = (slide: AdminHeroSlide) =>
    runRowAction(slide.id, async () => {
      const updated = await adminUpdateHeroSlide(slide.id, { isActive: !slide.isActive });
      setSlides((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setNotice(
        `${slide.titleId || slide.titleEn}: ${updated.isActive ? t.adminActive : t.adminInactive}`,
      );
    });

  const move = (slide: AdminHeroSlide, direction: "up" | "down") =>
    runRowAction(slide.id, async () => {
      setSlides(await adminMoveHeroSlide(slide.id, direction));
      setNotice(
        `${direction === "up" ? t.adminMoveUp : t.adminMoveDown}: ${slide.titleId || slide.titleEn}`,
      );
    });

  const remove = async (slide: AdminHeroSlide) => {
    const title = slide.titleId || slide.titleEn;
    if (!(await confirm(t.adminConfirmDelete.replace("{title}", title), { destructive: true }))) return;
    void runRowAction(slide.id, async () => {
      await adminDeleteHeroSlide(slide.id);
      setSlides((prev) => prev.filter((s) => s.id !== slide.id));
      if (editingId === slide.id) {
        setFormOpen(false);
        setEditingId(null);
      }
      setNotice(`${t.adminSlideDeleted} ${title}`);
    });
  };

  return (
    <AdminShell active="hero" title={t.adminHeroTitle} subtitle={t.adminHeroSubtitle}>
      <AdminToolbar>
        {(notice || actionError) && (
          <div className="w-full">
            {notice && <SuccessBox message={notice} />}
            {actionError && <ErrorBox message={actionError} />}
          </div>
        )}
        <button type="button" onClick={openCreate} className={primaryButtonClass}>
          + {t.adminNewSlide}
        </button>
      </AdminToolbar>

      <AdminSheet
        open={formOpen}
        title={editingId ? t.adminEditSlide : t.adminCreateSlide}
        onClose={() => {
          setFormOpen(false);
          setEditingId(null);
        }}
      >
        <form onSubmit={onSubmit} aria-label={editingId ? t.adminEditSlide : t.adminCreateSlide}>

          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            <label className={labelClass}>
              {t.adminKind}
              <select
                className={inputClass}
                value={form.kind}
                onChange={(e) => setField("kind", e.target.value as HeroSlideKind)}
              >
                <option value="event">{t.adminKindEvent}</option>
                <option value="novel">{t.adminKindNovel}</option>
                <option value="banner">{t.adminKindBanner}</option>
                <option value="marketplace">{t.adminKindMarketplace}</option>
                <option value="custom">{t.adminKindCustom}</option>
              </select>
            </label>
            <label className={labelClass}>
              {t.adminGlyph}
              <input
                className={inputClass}
                value={form.glyph}
                maxLength={8}
                onChange={(e) => setField("glyph", e.target.value)}
                placeholder="✦"
              />
            </label>
            <label className={labelClass}>
              {t.adminSortOrder}
              <input
                className={inputClass}
                type="number"
                step={1}
                value={form.sortOrder}
                onChange={(e) => setField("sortOrder", e.target.value)}
              />
            </label>
          </div>

          {form.kind === "novel" && (
            <div className="mt-4">
              <span className={labelClass}>{t.adminNovelPick}</span>
              <input
                className={inputClass}
                value={novelQuery}
                onChange={(e) => setNovelQuery(e.target.value)}
                placeholder={t.adminNovelSearch}
                aria-label={t.adminNovelSearch}
              />
              <p className="aks-meta mt-1.5">{t.adminNovelPickHint}</p>
              {pickedNovel && (
                <div className="mt-3 flex items-center gap-3 rounded-lg border border-ice/50 bg-ice-soft/40 p-3 dark:bg-ice/10">
                  <NovelCover
                    title={pickedNovel.title}
                    author={pickedNovel.author}
                    genre={pickedNovel.genre}
                    coverUrl={pickedNovel.coverUrl}
                    coverTone=""
                    className="aspect-[3/4] w-12 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink dark:text-white">
                      {pickedNovel.title}
                    </p>
                    <p className="aks-meta truncate">
                      {pickedNovel.author} · /novel/{pickedNovel.slug}
                    </p>
                  </div>
                </div>
              )}
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {novelResults.map((novel) => (
                  <li key={novel.id}>
                    <button
                      type="button"
                      onClick={() => pickNovel(novel)}
                      aria-pressed={form.novelSlug === novel.slug}
                      className={`flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition hover:border-ice ${
                        form.novelSlug === novel.slug
                          ? "border-ice bg-ice-soft/50 dark:bg-ice/10"
                          : "border-ink/10 dark:border-white/10"
                      }`}
                    >
                      <NovelCover
                        title={novel.title}
                        author={novel.author.displayName}
                        genre={novel.genre}
                        coverUrl={novel.coverUrl}
                        coverTone={novel.coverTone}
                        className="aspect-[3/4] w-10 shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                          {novel.title}
                        </span>
                        <span className="aks-meta block truncate">
                          {novel.author.displayName}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {novelSearching && <p className="aks-meta mt-2">…</p>}
            </div>
          )}

          <div className="mt-4">
            <span className={labelClass}>{t.adminBannerImage}</span>
            {form.imageUrl ? (
              <div className="overflow-hidden rounded-lg border border-ink/10 dark:border-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={form.imageUrl}
                  alt=""
                  className="aspect-[16/6] w-full object-cover"
                />
              </div>
            ) : null}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label className={`${secondaryButtonClass} cursor-pointer`}>
                {uploading
                  ? t.adminUploading
                  : form.imageUrl
                    ? t.adminBannerReplace
                    : t.adminBannerUpload}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    void onBannerFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {form.imageUrl && (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => setField("imageUrl", "")}
                >
                  {t.adminBannerRemove}
                </button>
              )}
            </div>
            <p className="aks-meta mt-1.5">{t.adminBannerHint}</p>
          </div>

          <div className="mt-4 flex flex-col gap-4">
            <BilingualField
              label={t.adminKicker}
              idValue={form.kickerId}
              enValue={form.kickerEn}
              onId={(v) => setField("kickerId", v)}
              onEn={(v) => setField("kickerEn", v)}
            />
            <BilingualField
              label={t.adminSlideTitle}
              idValue={form.titleId}
              enValue={form.titleEn}
              onId={(v) => setField("titleId", v)}
              onEn={(v) => setField("titleEn", v)}
              required
            />
            <BilingualField
              label={t.adminBody}
              idValue={form.bodyId}
              enValue={form.bodyEn}
              onId={(v) => setField("bodyId", v)}
              onEn={(v) => setField("bodyEn", v)}
              textarea
            />
            <BilingualField
              label={t.adminCtaLabel}
              idValue={form.ctaLabelId}
              enValue={form.ctaLabelEn}
              onId={(v) => setField("ctaLabelId", v)}
              onEn={(v) => setField("ctaLabelEn", v)}
            />
            <BilingualField
              label={t.adminSecondaryLabel}
              idValue={form.secondaryLabelId}
              enValue={form.secondaryLabelEn}
              onId={(v) => setField("secondaryLabelId", v)}
              onEn={(v) => setField("secondaryLabelEn", v)}
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              {t.adminCtaHref}
              <input
                className={inputClass}
                value={form.ctaHref}
                onChange={(e) => setField("ctaHref", e.target.value)}
                placeholder="/marketplace"
              />
            </label>
            <label className={labelClass}>
              {t.adminSecondaryHref}
              <input
                className={inputClass}
                value={form.secondaryHref}
                onChange={(e) => setField("secondaryHref", e.target.value)}
                placeholder="/#popular"
              />
            </label>
            <label className={labelClass}>
              {t.adminStartsAt}
              <input
                className={inputClass}
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => setField("startsAt", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              {t.adminEndsAt}
              <input
                className={inputClass}
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => setField("endsAt", e.target.value)}
              />
            </label>
          </div>

          <label className="mt-5 flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink dark:text-white">
            <input
              type="checkbox"
              className="h-4 w-4 accent-ice-calm"
              checked={form.isActive}
              onChange={(e) => setField("isActive", e.target.checked)}
            />
            {t.adminActive}
          </label>

          <div className="mt-6">
            <span className={labelClass}>{t.adminPreview}</span>
            <HeroSlidePreview
              slide={
                {
                  kind: "promo",
                  id: editingId ?? "preview",
                  slideKind: form.kind,
                  imageUrl: form.imageUrl || null,
                  novel: form.kind === "novel" ? pickedNovel : null,
                  kicker: { id: form.kickerId || "AKSPEN RUSA", en: form.kickerEn || "AKSPEN RUSA" },
                  title: {
                    id: form.titleId || pickedNovel?.title || "Judul slide",
                    en: form.titleEn || pickedNovel?.title || "Slide title",
                  },
                  body: { id: form.bodyId, en: form.bodyEn },
                  ctaLabel: {
                    id: form.ctaLabelId || "Lihat",
                    en: form.ctaLabelEn || "View",
                  },
                  ctaHref: form.ctaHref || "/",
                  ...(form.secondaryLabelId && form.secondaryHref
                    ? {
                        secondaryLabel: {
                          id: form.secondaryLabelId,
                          en: form.secondaryLabelEn || form.secondaryLabelId,
                        },
                        secondaryHref: form.secondaryHref,
                      }
                    : {}),
                  glyph: form.glyph || "✦",
                } satisfies PromoSlide
              }
            />
          </div>

          {formError && <ErrorBox message={formError} />}

          <div className="mt-5 flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? t.submitting : t.adminSaveSlide}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
              }}
              className={secondaryButtonClass}
            >
              {t.adminCancel}
            </button>
          </div>
        </form>
      </AdminSheet>

      {loading && (
        <div className="mt-6 flex flex-col gap-3" aria-busy="true">
          <div className="aks-skeleton h-24" />
          <div className="aks-skeleton h-24" />
          <div className="aks-skeleton h-24" />
        </div>
      )}

      {!loading && loadError && (
        <>
          <ErrorBox message={`${t.adminSlidesLoadError} ${loadError}`} onRetry={() => void load()} />
        </>
      )}

      {!loading && !loadError && slides.length === 0 && (
        <div className="aks-empty mt-6">
          <p className="aks-empty-title">{t.adminSlidesEmpty}</p>
        </div>
      )}

      {!loading && slides.length > 0 && (
        <>
        <ul className="mt-6 flex flex-col gap-3">
          {slides.slice(0, slidePages.visible).map((slide, index) => {
            const busy = busyId === slide.id;
            return (
              <li key={slide.id} className="aks-card aks-card-pad">
                <div className="flex items-start gap-4">
                  {slide.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={slide.imageUrl}
                      alt=""
                      className="hidden aspect-[16/9] w-24 shrink-0 rounded-lg object-cover sm:block"
                    />
                  ) : slide.novel ? (
                    <NovelCover
                      title={slide.novel.title}
                      author={slide.novel.author}
                      genre={slide.novel.genre}
                      coverUrl={slide.novel.coverUrl}
                      coverTone=""
                      className="hidden aspect-[3/4] w-11 shrink-0 sm:block"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-ice-soft font-reader text-xl font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright sm:flex"
                    >
                      {slide.glyph.trim() || "✦"}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        label={kindLabel(t, slide.kind)}
                        tone={
                          slide.kind === "event"
                            ? "ice"
                            : slide.kind === "marketplace"
                              ? "green"
                              : slide.kind === "novel"
                                ? "muted"
                                : slide.kind === "banner"
                                  ? "ice"
                                  : "navy"
                        }
                      />
                      <span className="aks-stat-label">
                        {`${t.adminSortOrder} ${slide.sortOrder}`}
                      </span>
                      {slide.novelSlug && (
                        <span className="aks-id truncate">
                          /novel/{slide.novelSlug}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 font-reader text-lg font-bold leading-snug text-ink dark:text-white">
                      {slide.kind === "novel" && slide.novel
                        ? slide.novel.title
                        : slide.titleId || slide.titleEn}
                    </h3>
                    {slide.titleEn && slide.titleEn !== slide.titleId && (
                      <p className="aks-meta truncate">
                        {slide.titleEn}
                      </p>
                    )}
                    <p className="aks-meta mt-1.5">
                      <span className="font-semibold text-ink/70 dark:text-white/70">{`${t.adminSchedule}: `}</span>
                      {scheduleText(t, lang, slide)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-ink/[0.07] pt-3 dark:border-white/[0.07]">
                  <button
                    type="button"
                    aria-pressed={slide.isActive}
                    disabled={busy}
                    onClick={() => void toggleActive(slide)}
                    className={`aks-pill ${slide.isActive ? "aks-pill-active" : ""}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${slide.isActive ? "bg-white" : "bg-ink/40 dark:bg-white/40"}`}
                    />
                    {slide.isActive ? t.adminActive : t.adminInactive}
                  </button>

                  <span className="mx-1 hidden h-5 w-px bg-ink/10 dark:bg-white/10 sm:block" aria-hidden="true" />

                  <button
                    type="button"
                    aria-label={`${t.adminMoveUp}: ${slide.titleId || slide.titleEn}`}
                    title={`${t.adminMoveUp}: ${slide.titleId || slide.titleEn}`}
                    disabled={busy || index === 0}
                    onClick={() => void move(slide, "up")}
                    className="aks-icon-btn text-sm"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`${t.adminMoveDown}: ${slide.titleId || slide.titleEn}`}
                    title={`${t.adminMoveDown}: ${slide.titleId || slide.titleEn}`}
                    disabled={busy || index === slides.length - 1}
                    onClick={() => void move(slide, "down")}
                    className="aks-icon-btn text-sm"
                  >
                    ↓
                  </button>

                  <span className="flex-1" />

                  <AdminIconButton
                    icon="edit"
                    label={`${t.adminEdit}: ${slide.titleId || slide.titleEn}`}
                    disabled={busy}
                    onClick={() => openEdit(slide)}
                  />
                  <AdminIconButton
                    icon="delete"
                    label={`${t.adminDelete}: ${slide.titleId || slide.titleEn}`}
                    disabled={busy}
                    onClick={() => void remove(slide)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <AdminShowMore
          total={slides.length}
          visible={slidePages.visible}
          onShowMore={slidePages.showMore}
        />
        </>
      )}
    </AdminShell>
  );
}

export default function AdminHeroPage() {
  return (
    <AdminGuard>
      <HeroAdmin />
    </AdminGuard>
  );
}
