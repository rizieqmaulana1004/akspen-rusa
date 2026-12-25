"use client";

// Admin: homepage sections. Add/reorder/hide, rename, pick the
// novel source (genre/tag/status/manual picks). Writes go through
// the admin API (staff enforced server-side).

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  AdminGuard,
  AdminIconButton,
  AdminSheet,
  AdminShell,
  AdminToolbar,
  adminErrorMessage,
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
import { NovelCover } from "@/components/NovelCover";
import {
  adminCreateHomeSection,
  adminDeleteHomeSection,
  adminListHomeSections,
  adminMoveHomeSection,
  adminUpdateHomeSection,
  fetchBrowseNovels,
  type HomeSectionConfig,
  type HomeSectionDisplayStyle,
  type HomeSectionKind,
  type HomeSectionRankMetric,
  type HomeSectionSource,
} from "@/lib/api";
import { useI18n, type Dict } from "@/lib/i18n";
import type { Novel } from "@/lib/mock";

interface SectionForm {
  kind: HomeSectionKind;
  titleId: string;
  titleEn: string;
  sourceType: HomeSectionSource;
  sourceValue: string;
  novelSlugs: string[];
  itemLimit: string;
  isVisible: boolean;
  displayStyle: HomeSectionDisplayStyle;
  rankMetric: HomeSectionRankMetric;
  showRankBadge: boolean;
}

const EMPTY: SectionForm = {
  kind: "grid",
  titleId: "",
  titleEn: "",
  sourceType: "popular",
  sourceValue: "",
  novelSlugs: [],
  itemLimit: "10",
  isVisible: true,
  displayStyle: "auto",
  rankMetric: "readers",
  showRankBadge: true,
};

function kindLabel(t: Dict, kind: HomeSectionKind): string {
  return {
    materi: "Materi Terbaru", badge: "Jalur Badge", tanya_ai: "Tanya AI",
    praktik: "Praktik", tools: "Tools",
    ranking: t["home.kindRanking"],
    grid: t["home.kindGrid"],
    editor: t["home.kindEditor"],
    genre: t["home.kindGenre"],
    cta: t["home.kindCta"],
  }[kind] ?? kind;
}

function sourceLabel(t: Dict, source: HomeSectionSource): string {
  return {
    popular: t["home.sourcePopular"],
    rating: t["home.sourceRating"],
    updated: t["home.sourceUpdated"],
    completed: t["home.sourceCompleted"],
    editor: t["home.sourceEditor"],
    genre: t["home.sourceGenre"],
    tag: t["home.sourceTag"],
    facet: t["home.sourceFacet"],
    status: t["home.sourceStatus"],
    manual: t["home.sourceManual"],
    contest: t["home.sourceContest"],
    none: t["home.sourceNone"],
  }[source];
}

function HomeSectionsAdmin() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [sections, setSections] = useState<HomeSectionConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SectionForm>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [novelQuery, setNovelQuery] = useState("");
  const [novelResults, setNovelResults] = useState<Novel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSections(await adminListHomeSections());
      setError(null);
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!formOpen || (form.sourceType !== "manual" && form.sourceType !== "contest"))
      return;
    const q = novelQuery.trim();
    const timer = window.setTimeout(() => {
      fetchBrowseNovels(q ? { q } : {})
        .then(({ novels }) => setNovelResults(novels.slice(0, 8)))
        .catch(() => setNovelResults([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [formOpen, form.sourceType, novelQuery]);

  const setField = <K extends keyof SectionForm>(key: K, value: SectionForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  function openCreate() {
    setForm(EMPTY);
    setEditingId(null);
    setFormError(null);
    setNovelQuery("");
    setFormOpen(true);
  }

  function openEdit(section: HomeSectionConfig) {
    setForm({
      kind: section.kind,
      titleId: section.titleId,
      titleEn: section.titleEn,
      sourceType: section.sourceType,
      sourceValue: section.sourceValue,
      novelSlugs: section.novelSlugs,
      itemLimit: String(section.itemLimit),
      isVisible: section.isVisible,
      displayStyle: section.displayStyle,
      rankMetric: section.rankMetric,
      showRankBadge: section.showRankBadge,
    });
    setEditingId(section.id);
    setFormError(null);
    setNovelQuery("");
    setFormOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const input: Partial<HomeSectionConfig> = {
      kind: form.kind,
      titleId: form.titleId.trim(),
      titleEn: form.titleEn.trim(),
      sourceType:
        form.kind === "genre" || form.kind === "cta"
          ? "none"
          : form.sourceType,
      sourceValue: form.sourceValue.trim().toLowerCase(),
      novelSlugs: form.novelSlugs,
      itemLimit: Number.parseInt(form.itemLimit, 10) || 10,
      isVisible: form.isVisible,
      displayStyle: form.displayStyle,
      rankMetric: form.rankMetric,
      showRankBadge: form.showRankBadge,
    };
    setSaving(true);
    setFormError(null);
    try {
      const saved = editingId
        ? await adminUpdateHomeSection(editingId, input)
        : await adminCreateHomeSection(input);
      setSections((prev) =>
        [...prev.filter((s) => s.id !== saved.id), saved].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        ),
      );
      setFormOpen(false);
      setNotice(t.adminSlideSaved);
    } catch (err) {
      setFormError(adminErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function run(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell active="home" title={t["home.adminTitle"]} subtitle={t["home.adminSub"]}>
      <AdminToolbar>
        {(notice || error) && (
          <div className="w-full">
            {notice && <SuccessBox message={notice} />}
            {error && <ErrorBox message={error} onRetry={() => void load()} />}
          </div>
        )}
        <button type="button" onClick={openCreate} className={primaryButtonClass}>
          + {t["home.newSection"]}
        </button>
      </AdminToolbar>

      <AdminSheet
        open={formOpen}
        title={editingId ? t.adminEditSlide : t["home.newSection"]}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={onSubmit}>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              {t["home.kind"]}
              <select
                className={inputClass}
                value={form.kind}
                onChange={(e) => setField("kind", e.target.value as HomeSectionKind)}
              >
                {(["ranking", "grid", "editor", "genre", "cta"] as const).map((kind) => (
                  <option key={kind} value={kind}>
                    {kindLabel(t, kind)}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              {t["home.limit"]}
              <input
                className={inputClass}
                type="number"
                min={1}
                max={30}
                value={form.itemLimit}
                onChange={(e) => setField("itemLimit", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              {t.adminSlideTitle} (ID)
              <input
                className={inputClass}
                value={form.titleId}
                onChange={(e) => setField("titleId", e.target.value)}
              />
            </label>
            <label className={labelClass}>
              {t.adminSlideTitle} (EN)
              <input
                className={inputClass}
                value={form.titleEn}
                onChange={(e) => setField("titleEn", e.target.value)}
              />
            </label>
          </div>

          {form.kind !== "genre" && form.kind !== "cta" && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className={labelClass}>
                {t["home.source"]}
                <select
                  className={inputClass}
                  value={form.sourceType}
                  onChange={(e) =>
                    setField("sourceType", e.target.value as HomeSectionSource)
                  }
                >
                  {(
                    [
                      "popular",
                      "rating",
                      "updated",
                      "completed",
                      "editor",
                      "genre",
                      "tag",
                      "facet",
                      "status",
                      "manual",
                      "contest",
                    ] as const
                  ).map((source) => (
                    <option key={source} value={source}>
                      {sourceLabel(t, source)}
                    </option>
                  ))}
                </select>
              </label>
              {(form.sourceType === "genre" ||
                form.sourceType === "tag" ||
                form.sourceType === "facet" ||
                form.sourceType === "status") && (
                <label className={labelClass}>
                  {t["home.sourceValue"]}
                  {form.sourceType === "status" ? (
                    <select
                      className={inputClass}
                      value={form.sourceValue || "ongoing"}
                      onChange={(e) => setField("sourceValue", e.target.value)}
                    >
                      <option value="ongoing">ongoing</option>
                      <option value="completed">completed</option>
                      <option value="hiatus">hiatus</option>
                    </select>
                  ) : (
                    <input
                      className={inputClass}
                      value={form.sourceValue}
                      onChange={(e) => setField("sourceValue", e.target.value)}
                      placeholder={
                        form.sourceType === "genre"
                          ? "fantasy"
                          : form.sourceType === "facet"
                            ? "mood:dark"
                            : "age-13"
                      }
                    />
                  )}
                </label>
              )}
            </div>
          )}

          {form.kind !== "genre" && form.kind !== "cta" && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className={labelClass}>
                {t["home.displayStyle"]}
                <select
                  className={inputClass}
                  value={form.displayStyle}
                  onChange={(e) =>
                    setField(
                      "displayStyle",
                      e.target.value as HomeSectionDisplayStyle,
                    )
                  }
                >
                  <option value="auto">{t["home.displayAuto"]}</option>
                  <option value="rows">{t["home.displayRows"]}</option>
                  <option value="podium">{t["home.displayPodium"]}</option>
                  <option value="grid">{t["home.displayGrid"]}</option>
                </select>
              </label>
              <label className={labelClass}>
                {t["home.rankMetric"]}
                <select
                  className={inputClass}
                  value={form.rankMetric}
                  onChange={(e) =>
                    setField(
                      "rankMetric",
                      e.target.value as HomeSectionRankMetric,
                    )
                  }
                >
                  <option value="readers">{t["home.metricReaders"]}</option>
                  <option value="likes">{t["home.metricLikes"]}</option>
                  <option value="rating">{t["home.metricRating"]}</option>
                </select>
              </label>
              <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink dark:text-white">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-ice-calm"
                  checked={form.showRankBadge}
                  onChange={(e) => setField("showRankBadge", e.target.checked)}
                />
                {t["home.showRankBadge"]}
              </label>
            </div>
          )}

          {form.kind !== "genre" && form.kind !== "cta" && (
              <div className="mt-4">
                <span className={labelClass}>{t["home.manualPick"]}</span>
                <input
                  className={inputClass}
                  value={novelQuery}
                  onChange={(e) => setNovelQuery(e.target.value)}
                  placeholder={t.adminNovelSearch}
                  aria-label={t.adminNovelSearch}
                />
                <p className="aks-meta mt-1.5">
                  {form.sourceType === "contest"
                    ? t["home.contestHint"]
                    : null}
                  {`${t["home.manualHint"]}${
                    form.novelSlugs.length > 0
                      ? ` (${form.novelSlugs.join(", ")})`
                      : ""
                  }`}
                </p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {novelResults.map((novel) => {
                    const picked = form.novelSlugs.includes(novel.slug);
                    return (
                      <li key={novel.id}>
                        <button
                          type="button"
                          aria-pressed={picked}
                          onClick={() =>
                            setField(
                              "novelSlugs",
                              picked
                                ? form.novelSlugs.filter((s) => s !== novel.slug)
                                : [...form.novelSlugs, novel.slug],
                            )
                          }
                          className={`flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition hover:border-ice ${
                            picked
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
                    );
                  })}
                </ul>
              </div>
            )}

          <label className="mt-5 flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink dark:text-white">
            <input
              type="checkbox"
              className="h-4 w-4 accent-ice-calm"
              checked={form.isVisible}
              onChange={(e) => setField("isVisible", e.target.checked)}
            />
            {t["home.visible"]}
          </label>

          {formError && <ErrorBox message={formError} />}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? t.submitting : t.adminSaveSlide}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setFormOpen(false)}
              className={secondaryButtonClass}
            >
              {t.adminCancel}
            </button>
          </div>
        </form>
      </AdminSheet>

      {loading ? (
        <div className="mt-6 flex flex-col gap-3" aria-busy="true">
          <div className="aks-skeleton h-20" />
          <div className="aks-skeleton h-20" />
        </div>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {sections.map((section, index) => {
            const busy = busyId === section.id;
            return (
              <li key={section.id} className="aks-card aks-card-pad">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge label={kindLabel(t, section.kind)} tone="ice" />
                  <StatusBadge
                    label={
                      section.sourceType === "none"
                        ? sourceLabel(t, section.sourceType)
                        : `${sourceLabel(t, section.sourceType)}${
                            section.sourceValue ? `: ${section.sourceValue}` : ""
                          }`
                    }
                    tone="muted"
                  />
                  {section.displayStyle !== "auto" && (
                    <StatusBadge
                      label={
                        section.displayStyle === "rows"
                          ? t["home.displayRows"]
                          : section.displayStyle === "podium"
                            ? t["home.displayPodium"]
                            : t["home.displayGrid"]
                      }
                      tone="ice"
                    />
                  )}
                  {!section.isVisible && (
                    <StatusBadge label={t["home.hidden"]} tone="navy" />
                  )}
                  <span className="aks-stat-label">
                    {`${t.adminSortOrder} ${section.sortOrder}`}
                  </span>
                </div>
                <h3 className="mt-2 font-reader text-lg font-bold text-ink dark:text-white">
                  {section.titleId || section.titleEn || kindLabel(t, section.kind)}
                </h3>
                {section.novelSlugs.length > 0 && (
                  <p className="aks-meta mt-1 truncate">
                    {section.novelSlugs.join(", ")}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-ink/[0.07] pt-3 dark:border-white/[0.07]">
                  <button
                    type="button"
                    aria-pressed={section.isVisible}
                    disabled={busy}
                    onClick={() =>
                      void run(section.id, async () => {
                        const updated = await adminUpdateHomeSection(section.id, {
                          isVisible: !section.isVisible,
                        });
                        setSections((prev) =>
                          prev.map((s) => (s.id === updated.id ? updated : s)),
                        );
                      })
                    }
                    className={`aks-pill ${section.isVisible ? "aks-pill-active" : ""}`}
                  >
                    {section.isVisible ? t.adminActive : t["home.hidden"]}
                  </button>
                  <button
                    type="button"
                    aria-label={t.adminMoveUp}
                    title={t.adminMoveUp}
                    disabled={busy || index === 0}
                    onClick={() =>
                      void run(section.id, async () => {
                        setSections(await adminMoveHomeSection(section.id, "up"));
                      })
                    }
                    className="aks-icon-btn text-sm"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={t.adminMoveDown}
                    title={t.adminMoveDown}
                    disabled={busy || index === sections.length - 1}
                    onClick={() =>
                      void run(section.id, async () => {
                        setSections(await adminMoveHomeSection(section.id, "down"));
                      })
                    }
                    className="aks-icon-btn text-sm"
                  >
                    ↓
                  </button>
                  <span className="flex-1" />
                  <AdminIconButton
                    icon="edit"
                    label={`${t.adminEdit}: ${section.titleId || section.kind}`}
                    disabled={busy}
                    onClick={() => openEdit(section)}
                  />
                  <AdminIconButton
                    icon="delete"
                    label={`${t.adminDelete}: ${section.titleId || section.kind}`}
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        if (
                          !(await confirm(
                            t.adminConfirmDelete.replace(
                              "{title}",
                              section.titleId || section.kind,
                            ),
                            { destructive: true },
                          ))
                        )
                          return;
                        await run(section.id, async () => {
                          await adminDeleteHomeSection(section.id);
                          setSections((prev) =>
                            prev.filter((s) => s.id !== section.id),
                          );
                        });
                      })();
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </AdminShell>
  );
}

export default function AdminHomePage() {
  return (
    <AdminGuard>
      <HomeSectionsAdmin />
    </AdminGuard>
  );
}
