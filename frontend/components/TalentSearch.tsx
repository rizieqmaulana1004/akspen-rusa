"use client";

// Talent discovery across editor/translator/voice/illustrator
// (Maulana, 2026-12-17): the filter/search icons live at the
// right end of the Pekerjaan tab navbar (owned by
// MarketplaceClient, active-tab only); this component renders
// the panels below the navbar and reports its filter state up
// for the indicator dot. Talent renders as cards; clicking a
// card opens a detail modal where Recruit (and voice sample)
// live.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, formatDecimal, useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { MARKET_LANGUAGES } from "@/lib/marketplace";
import { searchTalent, type TalentCard } from "@/lib/studio";
import { ErrorBox, languageName } from "./MarketplaceUi";
import { TalentPackageList } from "./TalentPackagesEditor";
import { ModalShell } from "./ModalShell";

const ROLES = ["editor", "translator", "voice_over", "illustrator"] as const;

const selectClass =
  "min-h-[44px] rounded-lg border border-ink/15 bg-white px-3 text-[15px] font-semibold text-ink transition hover:border-ink/30 focus:border-ice-deep focus:outline-none focus:ring-2 focus:ring-ice/25 dark:border-white/15 dark:bg-graphite dark:text-white dark:hover:border-white/30";

export function TalentSearch({
  filterOpen,
  searchOpen,
  onSearchOpenChange,
  onHasFiltersChange,
}: {
  filterOpen: boolean;
  searchOpen: boolean;
  onSearchOpenChange: (open: boolean) => void;
  onHasFiltersChange: (hasFilters: boolean) => void;
}) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [capability, setCapability] = useState("");
  const [language, setLanguage] = useState("");
  const [accepting, setAccepting] = useState(true);
  const [query, setQuery] = useState("");
  const [minRating, setMinRating] = useState("");
  const [cards, setCards] = useState<TalentCard[] | null>(null);
  const [error, setError] = useState(false);
  // 401 is a login gate, not a connection failure (audit HP):
  // guests get an honest sign-in prompt, never "periksa koneksi".
  const [needsLogin, setNeedsLogin] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detail, setDetail] = useState<TalentCard | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    setRefreshing(true);
    try {
      const next = await searchTalent({
        capability: capability || undefined,
        language: language || undefined,
        accepting,
        q: query.trim() || undefined,
        minRating: minRating ? Number(minRating) : undefined,
      });
      if (seqRef.current !== seq) return;
      setCards(next);
      setError(false);
      setNeedsLogin(false);
    } catch (err) {
      if (seqRef.current !== seq) return;
      if (err instanceof ApiError && err.status === 401) {
        setNeedsLogin(true);
        setError(false);
        setCards([]);
      } else {
        setError(true);
      }
    } finally {
      if (seqRef.current === seq) setRefreshing(false);
    }
  }, [capability, language, accepting, query, minRating]);

  useEffect(() => {
    // Katalog talenta publik read-only (audit UI 2026-12-16):
    // tamu ikut melihat; rekrut tetap butuh akun.
    void load();
  }, [load]);

  const roleLabel = (role: string) =>
    role === "editor"
      ? t.mpTypeEditor
      : role === "translator"
        ? t.mpTranslator
        : role === "voice_over"
          ? t.studioRoleVoice
          : t.studioRoleIllustrator;

  const hasFilters = Boolean(capability || language || !accepting || query || minRating);
  const clearFilters = () => {
    setCapability("");
    setLanguage("");
    setAccepting(true);
    setQuery("");
    setMinRating("");
  };

  // Indicator dot on the navbar filter icon follows this tab.
  useEffect(() => {
    onHasFiltersChange(hasFilters);
  }, [hasFilters, onHasFiltersChange]);

  // Closing the search form (icon toggle or the form's own close
  // button) clears this tab's query, same as the Lowongan tab.
  const prevSearchOpenRef = useRef(searchOpen);
  useEffect(() => {
    if (prevSearchOpenRef.current && !searchOpen) setQuery("");
    prevSearchOpenRef.current = searchOpen;
  }, [searchOpen]);

  if (needsLogin) {
    return (
      <section aria-label={t.talentTitle}>
        <div className="aks-empty mt-4 text-center">
          <p className="aks-h3">
            {L(
              "Masuk dulu untuk mencari talenta",
              "Log in first to find talent",
            )}
          </p>
          <p className="aks-empty-sub">
            {L(
              "Daftar editor, penerjemah, pengisi suara, dan ilustrator hanya bisa dilihat akun yang sudah masuk.",
              "The editor, translator, voice actor, and illustrator directory is only visible to signed-in accounts.",
            )}
          </p>
          <Link
            href={`/login?next=${encodeURIComponent(withLocale("/marketplace", lang))}`}
            className="aks-btn-secondary mt-5 inline-block"
          >
            {t.login}
          </Link>
        </div>
      </section>
    );
  }

  const toolbarIcon = (d: string) => (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      <path d={d} />
    </svg>
  );
  const recruitHref = (card: TalentCard) =>
    user
      ? `/marketplace/new?talent=${encodeURIComponent(card.userId)}&role=${encodeURIComponent(card.capability)}`
      : `/login?next=${encodeURIComponent(withLocale(`/marketplace/new?talent=${card.userId}&role=${card.capability}`, lang))}`;
  const metaLine = (card: TalentCard) =>
    [
      card.languages
        .map((code) => languageName(code.trim(), lang))
        .join(", "),
      card.rateNote ? `${t.pubProfileRate}: ${card.rateNote}` : "",
      card.turnaroundDays
        ? L(`selesai ±${card.turnaroundDays} hari`, `turnaround ±${card.turnaroundDays} days`)
        : "",
      card.availableFrom
        ? L(`tersedia mulai ${card.availableFrom}`, `available from ${card.availableFrom}`)
        : "",
      card.weeklyHours
        ? L(`${card.weeklyHours} jam/minggu`, `${card.weeklyHours} hrs/week`)
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const kickerLine = (card: TalentCard) => (
    <p className="aks-kicker text-ice-deep dark:text-ice-bright">
      {roleLabel(card.capability)}
      {card.ratingCount > 0
        ? ` · ★ ${formatDecimal(card.ratingAverage, lang)} (${formatCount(card.ratingCount, lang)})`
        : ""}
      {card.acceptingJobs
        ? ` · ${t.pubProfileAccepting}`
        : ` · ${t.pubProfileNotAccepting}`}
    </p>
  );

  return (
    <section aria-label={t.talentTitle}>
      {searchOpen && (
        <div className="relative mt-3">
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={L("Cari nama atau keahlian", "Search name or specialty")}
            placeholder={L("Cari nama / keahlian…", "Search name / specialty…")}
            className="aks-input mt-0 min-h-[44px] rounded-full pl-4 pr-12"
          />
          <button
            type="button"
            onClick={() => onSearchOpenChange(false)}
            aria-label={t["job.searchClose"]}
            className="aks-icon-btn absolute right-0.5 top-1/2 h-11 w-11 -translate-y-1/2"
          >
            {toolbarIcon("M6 6l12 12M18 6L6 18")}
          </button>
        </div>
      )}
      {filterOpen && (
        <div className="aks-card aks-card-pad mt-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="aks-kicker">{t.mpFilters}</h2>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="aks-btn-ghost aks-btn-sm"
              >
                {t.filterClear}
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <select
              value={minRating}
              onChange={(e) => setMinRating(e.target.value)}
              aria-label={L("Rating minimum", "Minimum rating")}
              className={selectClass}
            >
              <option value="">{L("Semua rating", "Any rating")}</option>
              {[3, 4, 4.5].map((value) => (
                <option key={value} value={value}>
                  {`★ ${formatDecimal(value, lang)}+`}
                </option>
              ))}
            </select>
            <select
              value={capability}
              onChange={(e) => setCapability(e.target.value)}
              aria-label={t.talentAllRoles}
              className={selectClass}
            >
              <option value="">{t.talentAllRoles}</option>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ))}
            </select>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label={L("Bahasa talenta", "Talent language")}
              className={selectClass}
            >
              <option value="">{t.allLanguages}</option>
              {MARKET_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {languageName(code, lang)}
                </option>
              ))}
            </select>
            <label className="flex min-h-[44px] items-center gap-2 font-semibold text-ink/80 dark:text-white/80">
              <input
                type="checkbox"
                checked={accepting}
                onChange={(e) => setAccepting(e.target.checked)}
                className="h-5 w-5 accent-[#0369a1]"
              />
              {t.talentAccepting}
            </label>
          </div>
        </div>
      )}

      {error && cards === null ? (
        <ErrorBox message={t.mpLoadError} onRetry={() => void load()} />
      ) : cards === null ? (
        <div role="status" aria-label={t.mpLoading} className="mt-5">
          <p className="aks-meta font-semibold">{t.mpLoading}</p>
          <div aria-hidden="true" className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="aks-card aks-card-pad">
                <div className="aks-skeleton h-5 w-2/5" />
                <div className="aks-skeleton mt-2 h-3.5 w-3/5" />
              </div>
            ))}
          </div>
        </div>
      ) : cards.length === 0 ? (
        <div className="aks-empty mt-5">
          <p className="aks-h3">
            {L("Belum ada talenta yang cocok", "No matching talent yet")}
          </p>
          <p className="aks-empty-sub">
            {L(
              "Coba longgarkan filter peran atau bahasa, atau tampilkan juga yang sedang tidak menerima pekerjaan.",
              "Try loosening the role or language filter, or include people who are not currently accepting work.",
            )}
          </p>
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="aks-btn-secondary mt-4">
              {t.filterClear}
            </button>
          )}
        </div>
      ) : (
        <>
          {error && (
            <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
              {`${t.mpLoadError} `}
              <button
                type="button"
                onClick={() => void load()}
                className="aks-link"
              >
                {t.retry}
              </button>
            </p>
          )}
          <ul
            aria-busy={refreshing}
            className={`mt-4 grid gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${refreshing ? "opacity-60" : ""}`}
          >
            {cards.map((card) => (
              <li
                key={`${card.capability}-${card.userId}`}
                className="aks-card aks-card-pad relative flex min-w-0 flex-col"
              >
                {kickerLine(card)}
                <h3 className="mt-1 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
                  <button
                    type="button"
                    onClick={() => setDetail(card)}
                    className="text-left transition after:absolute after:inset-0 hover:text-ice-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice dark:hover:text-ice-bright"
                  >
                    {card.displayName}
                  </button>
                </h3>
                {card.headline && (
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink/70 dark:text-white/70">
                    {card.headline}
                  </p>
                )}
                {metaLine(card) && (
                  <p className="aks-meta mt-2 font-semibold">{metaLine(card)}</p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {detail && (
        <ModalShell
          label={t["job.talentDetail"]}
          onClose={() => setDetail(null)}
          closeOnBack
          panelClassName="max-w-lg"
        >
          <div className="flex items-start justify-between gap-3">
            {kickerLine(detail)}
            <button
              type="button"
              onClick={() => setDetail(null)}
              aria-label={t["job.detailClose"]}
              className="aks-icon-btn -mr-2 -mt-1 shrink-0"
            >
              {toolbarIcon("M6 6l12 12M18 6L6 18")}
            </button>
          </div>
          <h2 className="mt-1 break-words font-reader text-[24px] font-bold leading-snug text-ink dark:text-white">
            {detail.displayName}
          </h2>
          {detail.headline && (
            <p className="mt-2 text-[15px] leading-[1.65] text-ink/85 dark:text-white/85">
              {detail.headline}
            </p>
          )}
          {metaLine(detail) && (
            <p className="aks-meta mt-3 font-semibold">{metaLine(detail)}</p>
          )}
          <div className="mt-3">
            <TalentPackageList packages={detail.packages} />
          </div>
          {detail.sampleUrl && (
            <audio
              controls
              preload="none"
              src={`${API_URL}${detail.sampleUrl}`}
              className="mt-4 min-h-[44px] w-full"
              aria-label={L(
                `Contoh suara ${detail.displayName}`,
                `Voice sample by ${detail.displayName}`,
              )}
            />
          )}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <Link
              href={`/users/${encodeURIComponent(detail.userId)}`}
              className="aks-btn-ghost"
            >
              {L("Lihat Profil", "View Profile")}
            </Link>
            <Link href={recruitHref(detail)} className="aks-btn-primary">
              {t["job.recruit"]}
            </Link>
          </div>
        </ModalShell>
      )}
    </section>
  );
}
