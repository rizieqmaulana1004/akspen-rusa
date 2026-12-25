"use client";

// Shared adaptation UI (jalur 5): one component family for every
// surface — catalog cards + kind filter (Beranda/Jelajahi), the
// adaptation's own page (comic pages / audiobook player / fanfic
// text), novel-detail section, reader audiobook sheet, author
// license settings + recommendation picker + offers inbox, and the
// creator panels (Ilustrator comic, VO audiobook + subscription +
// bundle, Translator license view). Role studios mount these inside
// their existing frame; no new shell, no per-role copies.
//
// Honest states only: when the adaptation API is not up yet every
// surface renders its empty/error state, never invented rows.
// Share rules shown to users: platform 30%, author max 20%
// (translation max 50%), creator keeps the rest.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModalShell } from "@/components/ModalShell";
import { NovelCover } from "@/components/NovelCover";
import { useAuth } from "@/lib/auth";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  ADAPTATION_KINDS,
  CATALOG_KINDS,
  PLATFORM_SHARE_PERCENT,
  bundlePriceCoins,
  bundleUnlockChapter,
  canRecommend,
  clampAuthorSharePercent,
  createAdaptation,
  createAdaptationChapter,
  creatorSharePercent,
  fetchAdaptation,
  fetchAdaptationChapters,
  fetchAudiobookOptions,
  fetchAuthorLicenses,
  fetchCatalog,
  fetchMyAdaptationOffers,
  fetchMyAdaptations,
  fetchMyVoSubscriptions,
  fetchNovelAdaptations,
  fetchNovelLicenses,
  fetchVoSubscriptionPlan,
  maxAuthorSharePercent,
  novelAdaptationSection,
  patchAdaptationChapter,
  recommendAdaptation,
  respondAdaptationOffer,
  saveAuthorLicense,
  saveBundleConfig,
  saveVoSubscriptionPlan,
  subscribeToVoice,
  unlockAdaptationChapter,
  type Adaptation,
  type AdaptationChapter,
  type AdaptationKind,
  type AdaptationLicense,
  type AdaptationOffer,
  type AudiobookOption,
  type CatalogItem,
  type CatalogKind,
  type VoSubscription,
  type VoSubscriptionPlan,
} from "@/lib/adaptations";
import { uploadCover, uploadVoiceSample } from "@/lib/studio";

type Lang = "id" | "en";
const L = (lang: Lang, id: string, en: string) => (lang === "id" ? id : en);

export function adaptationKindLabel(kind: AdaptationKind, lang: Lang): string {
  switch (kind) {
    case "audiobook":
      return "Audiobook";
    case "comic":
      return L(lang, "Komik", "Comic");
    case "fanfic":
      return "Fanfic";
    case "translation":
      return L(lang, "Terjemahan", "Translation");
  }
}

export function catalogKindLabel(kind: CatalogKind, lang: Lang): string {
  if (kind === "all") return L(lang, "Semua", "All");
  if (kind === "novel") return "Novel";
  return adaptationKindLabel(kind, lang);
}

function coinLabel(coins: number, lang: Lang): string {
  return `${formatCount(coins, lang)} ${L(lang, "koin", "coins")}`;
}

function errText(err: unknown, lang: Lang): string {
  const message =
    err instanceof Error && err.message && !/^HTTP \d+$/.test(err.message)
      ? err.message
      : null;
  return (
    message ??
    L(
      lang,
      "Gagal memuat. Coba lagi sebentar.",
      "Failed to load. Please try again shortly.",
    )
  );
}

/** Kind chip anchored on the cover, same badge family as novel cards. */
export function AdaptationKindBadge({
  kind,
  recommended = false,
}: {
  kind: AdaptationKind | "novel";
  recommended?: boolean;
}) {
  const { lang } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="aks-badge bg-ice-calm text-white">
        {kind === "novel" ? "Novel" : adaptationKindLabel(kind, lang)}
      </span>
      {recommended && kind !== "fanfic" && (
        <span className="aks-badge aks-badge-ice">
          {L(lang, "Rekomendasi Penulis", "Author's Pick")}
        </span>
      )}
    </span>
  );
}

/** Catalog card: same framed 2:3 model as NovelCard, kind-labeled. */
export function CatalogCard({ item }: { item: CatalogItem }) {
  const { lang } = useI18n();
  return (
    <article className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={item.href}
        aria-label={`${item.title}, ${catalogKindLabel(
          item.kind === "novel" ? "novel" : item.kind,
          lang,
        )}`}
        className="flex w-full flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
      >
        <span className="relative block overflow-hidden">
          <NovelCover
            title={item.title}
            author={item.creatorName}
            genre={catalogKindLabel(item.kind, lang)}
            coverUrl={item.coverUrl}
            coverTone=""
            bare
            card
            alt=""
            className="aks-novel-cover aspect-[2/3] w-full"
          />
          <span className="absolute left-2 top-2">
            <AdaptationKindBadge kind={item.kind} recommended={item.recommended} />
          </span>
          {item.chapterCount !== null && (
            <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-1 text-[11px] font-bold leading-none text-white backdrop-blur-sm">
              {`${formatCount(item.chapterCount, lang)} ${L(lang, "bab", "chapters")}`}
            </span>
          )}
        </span>
        <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
          <span className="line-clamp-2 min-h-[2.625rem] break-words text-[15px] font-semibold leading-snug text-ink dark:text-white">
            {item.title}
          </span>
          <span className="mt-0.5 block truncate text-[12px] leading-snug text-ink/55 dark:text-white/55">
            {item.creatorName}
            {item.sourceTitle
              ? ` · ${L(lang, "dari", "from")} ${item.sourceTitle}`
              : ""}
          </span>
          <span className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-[13px] tabular-nums text-ink/60 dark:text-white/60">
            <span>
              {item.priceCoins !== null && item.priceCoins > 0
                ? `${coinLabel(item.priceCoins, lang)}/${L(lang, "bab", "chapter")}`
                : L(lang, "Gratis", "Free")}
            </span>
            {item.readsCount !== null && (
              <span>{formatCount(item.readsCount, lang)}</span>
            )}
          </span>
        </span>
      </Link>
    </article>
  );
}

/** Klasifikasi filter: Semua/Novel/Komik/Audiobook/Fanfic, one row. */
export function CatalogKindFilter({
  value,
  onChange,
}: {
  value: CatalogKind;
  onChange: (kind: CatalogKind) => void;
}) {
  const { lang } = useI18n();
  return (
    <div
      role="tablist"
      aria-label={L(lang, "Klasifikasi katalog", "Catalog classification")}
      className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {CATALOG_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="tab"
          aria-selected={value === kind}
          onClick={() => onChange(kind)}
          className={`aks-pill shrink-0 ${value === kind ? "aks-pill-active" : ""}`}
        >
          {catalogKindLabel(kind, lang)}
        </button>
      ))}
    </div>
  );
}

function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3">
      <div aria-hidden="true" className="aks-skeleton h-11" />
      <div aria-hidden="true" className="aks-skeleton h-24" />
      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">{label}</p>
    </div>
  );
}

function ErrorRetry({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { lang } = useI18n();
  return (
    <div
      role="alert"
      className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
    >
      <p>{message}</p>
      <button type="button" onClick={onRetry} className="aks-btn-danger aks-btn-sm mt-3">
        {L(lang, "Coba Lagi", "Retry")}
      </button>
    </div>
  );
}

function Notice({ message, tone }: { message: string; tone: "ok" | "err" }) {
  return (
    <p
      role={tone === "err" ? "alert" : "status"}
      className={
        tone === "err"
          ? "rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
          : "rounded-lg border border-ice/40 bg-ice-soft px-4 py-3 font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
      }
    >
      {message}
    </p>
  );
}

/** Split line shared by license/create/offer surfaces. */
function SplitLine({
  kind,
  authorPercent,
}: {
  kind: AdaptationKind;
  authorPercent: number;
}) {
  const { lang } = useI18n();
  return (
    <p className="aks-meta tabular-nums">
      {`${L(lang, "Penulis", "Author")} ${authorPercent}% · ${L(lang, "Pembuat", "Creator")} ${creatorSharePercent(authorPercent)}% · Platform ${PLATFORM_SHARE_PERCENT}% · ${kind === "translation" ? L(lang, "penulis maks 50%", "author max 50%") : L(lang, "penulis maks 20%", "author max 20%")}`}
    </p>
  );
}

// --- Katalog campur (Beranda + Jelajahi) -----------------------------------

export function CatalogGrid({
  kind,
  q,
  limit,
}: {
  kind: CatalogKind;
  q?: string;
  limit?: number;
}) {
  const { lang } = useI18n();
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setError(null);
    fetchCatalog(kind, q)
      .then((rows) => {
        if (alive) setItems(rows);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [kind, q, reloadKey, lang]);

  if (error) {
    return (
      <div className="mt-6">
        <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
      </div>
    );
  }
  if (items === null) {
    return (
      <div className="mt-6">
        <LoadingRows label={L(lang, "Memuat katalog…", "Loading catalog…")} />
      </div>
    );
  }
  const shown = limit ? items.slice(0, limit) : items;
  if (shown.length === 0) {
    return (
      <div className="aks-empty mt-6">
        <p className="aks-empty-title">
          {kind === "all"
            ? L(lang, "Katalog masih kosong.", "The catalog is still empty.")
            : L(
                lang,
                `Belum ada ${catalogKindLabel(kind, lang).toLowerCase()}.`,
                `No ${catalogKindLabel(kind, lang).toLowerCase()} yet.`,
              )}
        </p>
        <p className="aks-empty-sub">
          {L(
            lang,
            "Adaptasi muncul di sini setelah kreator menerbitkannya dari novel berizin.",
            "Adaptations appear here once creators publish them from licensed novels.",
          )}
        </p>
      </div>
    );
  }
  return (
    <div className="aks-stagger mt-6 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5">
      {shown.map((item) => (
        <CatalogCard key={`${item.kind}-${item.id}`} item={item} />
      ))}
    </div>
  );
}

/** Beranda: klasifikasi + pratinjau katalog campur, klik ke Jelajahi. */
export function CatalogHomeSection() {
  const { lang } = useI18n();
  const [kind, setKind] = useState<CatalogKind>("all");
  return (
    <section
      aria-label={L(lang, "Katalog Novelovia", "Novelovia catalog")}
      className="mt-10 sm:mt-14"
    >
      <div className="flex items-end justify-between gap-4">
        <h2 className="aks-section-title">
          {L(lang, "Novel, Komik & Audiobook", "Novels, Comics & Audiobooks")}
        </h2>
        <Link
          href={`/jelajahi?kind=${kind}`}
          className="aks-link shrink-0 pb-1 font-semibold"
        >
          {L(lang, "Lihat Semua", "View All")}
        </Link>
      </div>
      <div className="mt-4">
        <CatalogKindFilter value={kind} onChange={setKind} />
      </div>
      <CatalogGrid kind={kind} limit={10} />
    </section>
  );
}

// --- Detail novel: section Adaptasi ----------------------------------------

function AdaptationRow({
  adaptation,
  highlight = false,
}: {
  adaptation: Adaptation;
  highlight?: boolean;
}) {
  const { lang } = useI18n();
  return (
    <li>
      <Link
        href={`/adaptasi/${encodeURIComponent(adaptation.id)}`}
        className={`flex min-h-[44px] items-center gap-3 rounded-lg border px-3 py-2.5 transition hover:border-ice/60 ${
          highlight
            ? "border-ice/50 bg-ice-soft dark:bg-ice/15"
            : "border-ink/10 bg-white dark:border-white/10 dark:bg-graphite-surface"
        }`}
      >
        <span className="w-11 shrink-0 overflow-hidden rounded-md">
          <NovelCover
            title={adaptation.title}
            author={adaptation.creator.displayName}
            genre={adaptationKindLabel(adaptation.kind, lang)}
            coverUrl={adaptation.coverUrl}
            coverTone=""
            bare
            compact
            alt=""
            className="aspect-[2/3] w-full"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink dark:text-white">
            {adaptation.title}
          </span>
          <span className="aks-meta block truncate">
            {adaptation.creator.displayName}
            {adaptation.chapterCount !== null
              ? ` · ${formatCount(adaptation.chapterCount, lang)} ${L(lang, "bab", "chapters")}`
              : ""}
            {adaptation.priceCoins !== null && adaptation.priceCoins > 0
              ? ` · ${coinLabel(adaptation.priceCoins, lang)}/${L(lang, "bab", "chapter")}`
              : ""}
          </span>
        </span>
        <AdaptationKindBadge
          kind={adaptation.kind}
          recommended={adaptation.recommended}
        />
      </Link>
    </li>
  );
}

/**
 * Detail novel — Adaptasi: rekomendasi komik pilihan penulis paling
 * atas, lalu daftar komik/audiobook lain. Fanfic tidak pernah tampil
 * sebagai rekomendasi (dan tidak masuk section ini).
 */
export function NovelAdaptationsSection({ slug }: { slug: string }) {
  const { lang } = useI18n();
  const [items, setItems] = useState<Adaptation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    fetchNovelAdaptations(slug)
      .then((rows) => {
        if (alive) setItems(rows);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [slug, reloadKey, lang]);

  const { recommendedComic, others } = novelAdaptationSection(items ?? []);
  return (
    <section
      aria-label={L(lang, "Adaptasi", "Adaptations")}
      className="mt-12 min-w-0 lg:mt-10"
    >
      <h2 className="aks-section-title">{L(lang, "Adaptasi", "Adaptations")}</h2>
      {error ? (
        <div className="mt-4">
          <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        </div>
      ) : items === null ? (
        <div className="mt-4">
          <LoadingRows label={L(lang, "Memuat adaptasi…", "Loading adaptations…")} />
        </div>
      ) : !recommendedComic && others.length === 0 ? (
        <p className="aks-meta mt-3">
          {L(
            lang,
            "Belum ada komik atau audiobook dari novel ini.",
            "No comic or audiobook of this novel yet.",
          )}
        </p>
      ) : (
        <ul className="mt-4 grid gap-2.5">
          {recommendedComic && (
            <AdaptationRow adaptation={recommendedComic} highlight />
          )}
          {others.map((adaptation) => (
            <AdaptationRow key={adaptation.id} adaptation={adaptation} />
          ))}
        </ul>
      )}
    </section>
  );
}

// --- Langganan VO -----------------------------------------------------------

export function VoSubscribeCard({
  username,
  displayName,
  initialPlan,
}: {
  username: string | null;
  displayName: string;
  initialPlan?: VoSubscriptionPlan | null;
}) {
  const { lang } = useI18n();
  const { user, refreshBalance } = useAuth();
  const [plan, setPlan] = useState<VoSubscriptionPlan | null | undefined>(
    initialPlan,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!username || initialPlan !== undefined) return;
    let alive = true;
    setPlan(undefined);
    setError(null);
    fetchVoSubscriptionPlan(username)
      .then((row) => {
        if (alive) setPlan(row);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [username, initialPlan, reloadKey, lang]);

  if (!username) return null;
  if (error) {
    return <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  }
  if (plan === undefined) {
    return <LoadingRows label={L(lang, "Memuat langganan…", "Loading subscription…")} />;
  }
  if (!plan || !plan.enabled) {
    return (
      <p className="aks-meta">
        {L(
          lang,
          `${displayName} belum membuka langganan.`,
          `${displayName} has not opened subscriptions yet.`,
        )}
      </p>
    );
  }

  const subscribe = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await subscribeToVoice(username);
      await refreshBalance().catch(() => undefined);
      setNotice(
        L(
          lang,
          `Langganan aktif ${formatCount(plan.durationDays, lang)} hari. Semua audiobook ${displayName} terbuka selama masa langganan.`,
          `Subscribed for ${formatCount(plan.durationDays, lang)} days. All of ${displayName}'s audiobooks are open while it lasts.`,
        ),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="aks-card aks-card-pad">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="aks-h2">
            {L(lang, `Langganan ${displayName}`, `Subscribe to ${displayName}`)}
          </h3>
          <p className="aks-meta mt-1 tabular-nums">
            {`${coinLabel(plan.priceCoins, lang)} / ${formatCount(plan.durationDays, lang)} ${L(lang, "hari", "days")} · ${L(lang, "semua audiobook pengisi suara ini", "all audiobooks by this voice")}`}
          </p>
        </div>
        {user ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void subscribe()}
            className="aks-btn-primary shrink-0"
          >
            {busy
              ? L(lang, "Memproses…", "Processing…")
              : `${L(lang, "Langganan", "Subscribe")} · ${coinLabel(plan.priceCoins, lang)}`}
          </button>
        ) : (
          <Link href="/login" className="aks-btn-primary shrink-0">
            {L(lang, "Masuk untuk Langganan", "Log in to Subscribe")}
          </Link>
        )}
      </div>
      {notice && (
        <div className="mt-3">
          <Notice message={notice} tone="ok" />
        </div>
      )}
    </div>
  );
}

// --- Halaman adaptasi sendiri (/adaptasi/[id]) ------------------------------

export function AdaptationDetailClient({ id }: { id: string }) {
  const { lang } = useI18n();
  const { user, balance, refreshBalance } = useAuth();
  const [adaptation, setAdaptation] = useState<Adaptation | null>(null);
  const [chapters, setChapters] = useState<AdaptationChapter[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openNumber, setOpenNumber] = useState<number | null>(null);
  const [busyNumber, setBusyNumber] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    const [detail, rows] = await Promise.all([
      fetchAdaptation(id),
      fetchAdaptationChapters(id),
    ]);
    setAdaptation(detail);
    setChapters(rows.filter((c) => c.isPublished));
  }, [id]);

  useEffect(() => {
    let alive = true;
    setError(null);
    load().catch((err) => {
      if (alive) setError(errText(err, lang));
    });
    return () => {
      alive = false;
    };
  }, [load, reloadKey, lang]);

  if (error && !adaptation) {
    return (
      <div className="mx-auto mt-10 max-w-3xl">
        <h1 className="aks-page-title">{L(lang, "Adaptasi", "Adaptation")}</h1>
        <div className="mt-6">
          <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        </div>
      </div>
    );
  }
  if (!adaptation || chapters === null) {
    return (
      <div className="mx-auto mt-10 max-w-3xl">
        <LoadingRows label={L(lang, "Memuat adaptasi…", "Loading adaptation…")} />
      </div>
    );
  }

  const buy = async (chapter: AdaptationChapter) => {
    setBusyNumber(chapter.number);
    setNotice(null);
    setError(null);
    try {
      await unlockAdaptationChapter(adaptation.id, chapter.number);
      await refreshBalance().catch(() => undefined);
      await load();
      setOpenNumber(chapter.number);
      setNotice(
        L(lang, "Bab terbuka. Selamat menikmati.", "Chapter unlocked. Enjoy."),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusyNumber(null);
    }
  };

  const openChapter = chapters.find((c) => c.number === openNumber) ?? null;

  return (
    <div className="pb-10">
      <div className="mt-8 grid gap-6 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-8">
        <div className="w-36 overflow-hidden rounded-2xl border border-ink/10 shadow-card dark:border-white/10 sm:w-full">
          <NovelCover
            title={adaptation.title}
            author={adaptation.creator.displayName}
            genre={adaptationKindLabel(adaptation.kind, lang)}
            coverUrl={adaptation.coverUrl}
            coverTone=""
            bare
            card
            alt=""
            className="aspect-[2/3] w-full"
          />
        </div>
        <div className="min-w-0">
          <AdaptationKindBadge
            kind={adaptation.kind}
            recommended={adaptation.recommended}
          />
          <h1 className="aks-page-title mt-3">{adaptation.title}</h1>
          <p className="aks-meta mt-2">
            {L(lang, "oleh", "by")} {adaptation.creator.displayName}
            {adaptation.novel.title
              ? ` · ${L(lang, "dari novel", "from the novel")} ${adaptation.novel.title}`
              : ""}
            {adaptation.novel.authorName
              ? ` ${L(lang, "karya", "by")} ${adaptation.novel.authorName}`
              : ""}
          </p>
          <p className="aks-meta mt-1 tabular-nums">
            {formatCount(chapters.length, lang)} {L(lang, "bab", "chapters")}
            {adaptation.priceCoins !== null && adaptation.priceCoins > 0
              ? ` · ${coinLabel(adaptation.priceCoins, lang)}/${L(lang, "bab", "chapter")}`
              : ""}
            {balance !== null
              ? ` · ${L(lang, "saldo", "balance")} ${coinLabel(balance, lang)}`
              : ""}
          </p>
          {adaptation.synopsis && (
            <p className="mt-4 max-w-3xl leading-7 text-ink/85 dark:text-white/85">
              {adaptation.synopsis}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2.5">
            {adaptation.novel.slug && (
              <Link
                href={`/novel/${encodeURIComponent(adaptation.novel.id || adaptation.novel.slug)}`}
                className="aks-btn-secondary"
              >
                {L(lang, "Lihat Novel Sumber", "View Source Novel")}
              </Link>
            )}
            <Link href={`/jelajahi?kind=${adaptation.kind === "translation" ? "all" : adaptation.kind}`} className="aks-btn-ghost">
              {L(lang, "Jelajahi Lainnya", "Browse More")}
            </Link>
          </div>
        </div>
      </div>

      {notice && (
        <div className="mt-6">
          <Notice message={notice} tone="ok" />
        </div>
      )}
      {error && (
        <div className="mt-6">
          <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        </div>
      )}

      {adaptation.kind === "audiobook" && (
        <div className="mt-8">
          <VoSubscribeCard
            username={adaptation.creator.username}
            displayName={adaptation.creator.displayName}
          />
        </div>
      )}

      <section
        aria-label={L(lang, "Daftar Bab", "Chapter List")}
        className="mt-10"
      >
        <h2 className="aks-section-title">{L(lang, "Daftar Bab", "Chapters")}</h2>
        {chapters.length === 0 ? (
          <div className="aks-empty mt-5">
            <p className="aks-empty-title">
              {L(lang, "Belum ada bab terbit.", "No published chapters yet.")}
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {chapters.map((chapter) => {
              const isOpen = openNumber === chapter.number;
              return (
                <li key={`${chapter.number}-${chapter.id}`} className="py-1">
                  <div className="flex min-h-[52px] items-center gap-3 pr-5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpenNumber(isOpen ? null : chapter.number)
                      }
                      className="min-w-0 flex-1 truncate py-2 text-left font-semibold text-ink transition hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
                    >
                      {`${L(lang, "Bab", "Chapter")} ${chapter.number}${chapter.title ? ` · ${chapter.title}` : ""}`}
                    </button>
                    {chapter.entitled ? (
                      <span className="aks-badge aks-badge-ice shrink-0">
                        {chapter.priceCoins > 0
                          ? L(lang, "Terbuka", "Unlocked")
                          : L(lang, "Gratis", "Free")}
                      </span>
                    ) : user ? (
                      <button
                        type="button"
                        disabled={busyNumber === chapter.number}
                        onClick={() => void buy(chapter)}
                        className="aks-btn-primary aks-btn-sm shrink-0"
                      >
                        {busyNumber === chapter.number
                          ? L(lang, "Memproses…", "Processing…")
                          : `${L(lang, "Buka Bab", "Unlock")} · ${coinLabel(chapter.priceCoins, lang)}`}
                      </button>
                    ) : (
                      <Link href="/login" className="aks-btn-primary aks-btn-sm shrink-0">
                        {`${L(lang, "Masuk · Buka", "Log in · Unlock")} ${coinLabel(chapter.priceCoins, lang)}`}
                      </Link>
                    )}
                  </div>
                  {isOpen && openChapter && (
                    <div className="aks-fade-in pb-5 pr-5">
                      {!openChapter.entitled ? (
                        <p className="aks-meta">
                          {L(
                            lang,
                            "Bab ini terkunci. Buka bab untuk membaca atau mendengarkannya.",
                            "This chapter is locked. Unlock it to read or listen.",
                          )}
                        </p>
                      ) : adaptation.kind === "comic" ? (
                        openChapter.pages.length > 0 ? (
                          <div className="mx-auto grid max-w-2xl gap-3">
                            {openChapter.pages.map((page, i) => (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                key={`${page}-${i}`}
                                src={page}
                                alt={`${L(lang, "Halaman", "Page")} ${i + 1}`}
                                loading="lazy"
                                className="w-full rounded-lg border border-ink/10 dark:border-white/10"
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="aks-meta">
                            {L(lang, "Halaman komik belum tersedia.", "Comic pages are not available yet.")}
                          </p>
                        )
                      ) : adaptation.kind === "audiobook" ? (
                        openChapter.audioUrl ? (
                          <audio
                            controls
                            preload="metadata"
                            src={openChapter.audioUrl}
                            className="w-full max-w-2xl"
                            aria-label={`${adaptation.title} · ${L(lang, "Bab", "Chapter")} ${openChapter.number}`}
                          />
                        ) : (
                          <p className="aks-meta">
                            {L(lang, "Audio belum tersedia.", "Audio is not available yet.")}
                          </p>
                        )
                      ) : openChapter.body ? (
                        <div className="max-w-3xl whitespace-pre-wrap font-reader text-[18px] leading-[1.8] text-ink/90 dark:text-white/90">
                          {openChapter.body}
                        </div>
                      ) : (
                        <p className="aks-meta">
                          {L(lang, "Isi bab belum tersedia.", "Chapter content is not available yet.")}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// --- Halaman baca: tombol Audiobook -> pilihan pengisi suara ----------------

export function AudiobookSheetButton({
  slug,
  chapterNumber,
  novelChapterPriceCoins,
}: {
  slug: string;
  chapterNumber: number;
  /** Unlock price of the novel chapter itself, for bundle math. */
  novelChapterPriceCoins?: number | null;
}) {
  const { lang } = useI18n();
  const { user, refreshBalance } = useAuth();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<AudiobookOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setOptions(null);
    setError(null);
    fetchAudiobookOptions(slug, chapterNumber)
      .then((rows) => {
        if (alive) setOptions(rows);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [open, slug, chapterNumber, reloadKey, lang]);

  const act = async (option: AudiobookOption, bundle: boolean) => {
    const key = `${option.adaptationId}-${bundle ? "bundle" : "single"}`;
    setBusyKey(key);
    setNotice(null);
    setError(null);
    try {
      if (bundle) {
        await bundleUnlockChapter(option.adaptationId, chapterNumber);
      } else {
        await unlockAdaptationChapter(option.adaptationId, chapterNumber);
      }
      await refreshBalance().catch(() => undefined);
      setOptions((prev) =>
        (prev ?? []).map((row) =>
          row.adaptationId === option.adaptationId
            ? { ...row, entitled: true }
            : row,
        ),
      );
      setNotice(
        bundle
          ? L(lang, "Paket hemat terbuka: bab novel + audiobook.", "Bundle unlocked: novel chapter + audiobook.")
          : L(lang, "Audiobook bab ini terbuka.", "This chapter's audiobook is unlocked."),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label="Audiobook"
        title="Audiobook"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex h-12 shrink-0 items-center gap-1.5 rounded-full px-2 text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[22px] w-[22px] shrink-0"
        >
          <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
          <rect x="2.5" y="14" width="4" height="7" rx="1.6" />
          <rect x="17.5" y="14" width="4" height="7" rx="1.6" />
          <path d="M20 21h-4" />
        </svg>
        <span className="hidden text-[13px] font-bold min-[420px]:inline">
          Audiobook
        </span>
      </button>
      {open && (
        <ModalShell
          label={L(lang, "Pilihan Pengisi Suara", "Choose a Voice")}
          onClose={() => setOpen(false)}
          aboveFloatingNav
          panelClassName="max-w-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="aks-h2">
                {L(lang, "Pilihan Pengisi Suara", "Choose a Voice")}
              </h2>
              <p className="aks-meta mt-1">
                {`${L(lang, "Bab", "Chapter")} ${chapterNumber} · ${L(lang, "beli per bab atau paket hemat bab + audiobook", "buy per chapter or the chapter + audiobook bundle")}`}
              </p>
            </div>
            <button
              type="button"
              aria-label={L(lang, "Tutup", "Close")}
              onClick={() => setOpen(false)}
              className="aks-icon-btn shrink-0 text-lg"
            >
              ×
            </button>
          </div>
          <div className="mt-4 grid gap-3">
            {notice && <Notice message={notice} tone="ok" />}
            {error && (
              <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
            )}
            {!error && options === null && (
              <LoadingRows label={L(lang, "Memuat pengisi suara…", "Loading voices…")} />
            )}
            {options !== null && options.length === 0 && (
              <div className="aks-empty">
                <p className="aks-empty-title">
                  {L(lang, "Belum ada audiobook bab ini.", "No audiobook for this chapter yet.")}
                </p>
                <p className="aks-empty-sub">
                  {L(
                    lang,
                    "Pengisi suara bisa membuat audiobook selama penulis membuka izin adaptasi.",
                    "Voice actors can create one while the author keeps adaptation licensing open.",
                  )}
                </p>
              </div>
            )}
            {(options ?? []).map((option) => {
              const bundlePrice =
                option.bundlePriceCoins ??
                (option.bundleDiscountPercent !== null &&
                option.priceCoins !== null &&
                novelChapterPriceCoins != null
                  ? bundlePriceCoins(
                      novelChapterPriceCoins,
                      option.priceCoins,
                      option.bundleDiscountPercent,
                    )
                  : null);
              return (
                <article
                  key={option.adaptationId}
                  className="aks-card aks-card-pad-compact"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-11 shrink-0 overflow-hidden rounded-md">
                      <NovelCover
                        title={option.title || option.voiceName}
                        author={option.voiceName}
                        genre="Audiobook"
                        coverUrl={option.coverUrl}
                        coverTone=""
                        bare
                        compact
                        alt=""
                        className="aspect-[2/3] w-full"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink dark:text-white">
                        {option.voiceName}
                      </p>
                      <p className="aks-meta truncate">
                        {option.title}
                        {option.recommended
                          ? ` · ${L(lang, "Rekomendasi Penulis", "Author's Pick")}`
                          : ""}
                      </p>
                    </div>
                    {option.entitled && (
                      <span className="aks-badge aks-badge-ice shrink-0">
                        {L(lang, "Terbuka", "Unlocked")}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {option.entitled ? (
                      <Link
                        href={`/adaptasi/${encodeURIComponent(option.adaptationId)}`}
                        className="aks-btn-primary aks-btn-sm"
                      >
                        {L(lang, "Dengarkan", "Listen")}
                      </Link>
                    ) : user ? (
                      <>
                        <button
                          type="button"
                          disabled={busyKey !== null || option.priceCoins === null}
                          onClick={() => void act(option, false)}
                          className="aks-btn-primary aks-btn-sm"
                        >
                          {busyKey === `${option.adaptationId}-single`
                            ? L(lang, "Memproses…", "Processing…")
                            : `${L(lang, "Beli Bab Ini", "Buy This Chapter")}${option.priceCoins !== null ? ` · ${coinLabel(option.priceCoins, lang)}` : ""}`}
                        </button>
                        {bundlePrice !== null && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void act(option, true)}
                            className="aks-btn-secondary aks-btn-sm"
                          >
                            {busyKey === `${option.adaptationId}-bundle`
                              ? L(lang, "Memproses…", "Processing…")
                              : `${L(lang, "Paket Hemat", "Bundle")}${option.bundleDiscountPercent ? ` −${option.bundleDiscountPercent}%` : ""} · ${coinLabel(bundlePrice, lang)}`}
                          </button>
                        )}
                      </>
                    ) : (
                      <Link href="/login" className="aks-btn-primary aks-btn-sm">
                        {L(lang, "Masuk untuk Membeli", "Log in to Buy")}
                      </Link>
                    )}
                    <Link
                      href={`/adaptasi/${encodeURIComponent(option.adaptationId)}`}
                      className="aks-btn-ghost aks-btn-sm"
                    >
                      {L(lang, "Detail", "Details")}
                    </Link>
                  </div>
                  {option.subscription?.enabled && option.voiceUsername && (
                    <p className="aks-meta mt-2 tabular-nums">
                      {`${L(lang, "Atau langganan", "Or subscribe")} ${coinLabel(option.subscription.priceCoins, lang)} / ${formatCount(option.subscription.durationDays, lang)} ${L(lang, "hari", "days")} · `}
                      <Link
                        href={`/adaptasi/${encodeURIComponent(option.adaptationId)}`}
                        className="aks-link font-semibold"
                      >
                        {L(lang, "lihat", "view")}
                      </Link>
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </ModalShell>
      )}
    </>
  );
}

// --- Studio Penulis: izin adaptasi per buku + rekomendasi -------------------

export function AdaptationLicenseSettings({ slug }: { slug: string }) {
  const { lang } = useI18n();
  const [licenses, setLicenses] = useState<AdaptationLicense[] | null>(null);
  const [adaptations, setAdaptations] = useState<Adaptation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKind, setBusyKind] = useState<AdaptationKind | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([
      fetchAuthorLicenses(slug),
      fetchNovelAdaptations(slug).catch(() => [] as Adaptation[]),
    ])
      .then(([rows, adapts]) => {
        if (!alive) return;
        setLicenses(rows);
        setAdaptations(adapts);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [slug, reloadKey, lang]);

  const update = (kind: AdaptationKind, patch: Partial<AdaptationLicense>) =>
    setLicenses((prev) =>
      (prev ?? []).map((lic) =>
        lic.kind === kind
          ? {
              ...lic,
              ...patch,
              authorSharePercent: clampAuthorSharePercent(
                kind,
                patch.authorSharePercent ?? lic.authorSharePercent,
              ),
            }
          : lic,
      ),
    );

  const save = async (license: AdaptationLicense) => {
    setBusyKind(license.kind);
    setNotice(null);
    setError(null);
    try {
      const saved = await saveAuthorLicense(slug, license);
      update(license.kind, saved);
      setNotice(
        L(
          lang,
          `Izin ${adaptationKindLabel(license.kind, lang)} tersimpan${saved.enabled ? " dan terbuka" : " dan tertutup"}.`,
          `${adaptationKindLabel(license.kind, lang)} license saved and ${saved.enabled ? "open" : "closed"}.`,
        ),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusyKind(null);
    }
  };

  const recommend = async (adaptation: Adaptation) => {
    setBusyKind(adaptation.kind);
    setNotice(null);
    setError(null);
    try {
      await recommendAdaptation(slug, adaptation.id, !adaptation.recommended);
      setAdaptations((prev) =>
        prev.map((row) =>
          row.kind === adaptation.kind
            ? { ...row, recommended: row.id === adaptation.id && !adaptation.recommended }
            : row,
        ),
      );
      setNotice(
        adaptation.recommended
          ? L(lang, "Rekomendasi dicabut.", "Recommendation removed.")
          : L(
              lang,
              `${adaptation.title} jadi rekomendasi ${adaptationKindLabel(adaptation.kind, lang)} pilihanmu.`,
              `${adaptation.title} is now your recommended ${adaptationKindLabel(adaptation.kind, lang)}.`,
            ),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusyKind(null);
    }
  };

  return (
    <section aria-label={L(lang, "Izin Adaptasi", "Adaptation Licenses")}>
      <h3 className="aks-h2">{L(lang, "Izin Adaptasi", "Adaptation Licenses")}</h3>
      <p className="aks-meta mt-1 max-w-2xl">
        {L(
          lang,
          "Buka izin per jenis adaptasi. Selama izin menyala, siapa pun bisa membuat adaptasi; mereka boleh menawarkan persen penulis lebih kecil dari yang kamu pasang, dan kamu yang memutuskan di Penawaran. Harga per bab ditentukan pembuat adaptasi.",
          "Open a license per adaptation type. While it is on, anyone can create an adaptation; they may offer you a smaller author percent than listed, and you decide in Offers. Chapter prices are set by the creator.",
        )}
      </p>
      <div className="mt-4 grid gap-3">
        {notice && <Notice message={notice} tone="ok" />}
        {error && (
          <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        )}
        {!error && licenses === null && (
          <LoadingRows label={L(lang, "Memuat izin adaptasi…", "Loading licenses…")} />
        )}
        {(licenses ?? []).map((license) => {
          const kindAdaptations = adaptations.filter(
            (a) => a.kind === license.kind,
          );
          return (
            <article key={license.kind} className="aks-card aks-card-pad">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="font-semibold text-ink dark:text-white">
                  {adaptationKindLabel(license.kind, lang)}
                </h4>
                <button
                  type="button"
                  role="switch"
                  aria-checked={license.enabled}
                  aria-label={`${L(lang, "Izin", "License")} ${adaptationKindLabel(license.kind, lang)}`}
                  onClick={() =>
                    update(license.kind, { enabled: !license.enabled })
                  }
                  className={`relative h-8 w-14 shrink-0 rounded-full transition ${
                    license.enabled
                      ? "bg-ice-calm"
                      : "bg-ink/15 dark:bg-white/15"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                      license.enabled ? "translate-x-7" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
                <label className="aks-label">
                  {`${L(lang, "Persen penulis", "Author percent")} (0–${maxAuthorSharePercent(license.kind)}%)`}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maxAuthorSharePercent(license.kind)}
                    value={license.authorSharePercent}
                    onChange={(e) =>
                      update(license.kind, {
                        authorSharePercent: Number(e.target.value),
                      })
                    }
                    className="aks-input tabular-nums"
                  />
                </label>
                <label className="aks-label">
                  {L(lang, "Syarat (opsional)", "Terms (optional)")}
                  <input
                    type="text"
                    value={license.terms}
                    maxLength={300}
                    onChange={(e) =>
                      update(license.kind, { terms: e.target.value })
                    }
                    placeholder={L(
                      lang,
                      "mis. jaga nama tokoh, tanpa konten dewasa",
                      "e.g. keep character names, no adult content",
                    )}
                    className="aks-input"
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <SplitLine
                  kind={license.kind}
                  authorPercent={license.authorSharePercent}
                />
                <button
                  type="button"
                  disabled={busyKind === license.kind}
                  onClick={() => void save(license)}
                  className="aks-btn-primary aks-btn-sm shrink-0"
                >
                  {busyKind === license.kind
                    ? L(lang, "Menyimpan…", "Saving…")
                    : L(lang, "Simpan Izin", "Save License")}
                </button>
              </div>

              {canRecommend(license.kind) ? (
                <div className="mt-4 border-t aks-divider pt-3">
                  <p className="aks-label">
                    {L(
                      lang,
                      `Rekomendasi ${adaptationKindLabel(license.kind, lang)} (maks 1)`,
                      `Recommended ${adaptationKindLabel(license.kind, lang)} (max 1)`,
                    )}
                  </p>
                  {kindAdaptations.length === 0 ? (
                    <p className="aks-meta mt-1.5">
                      {L(
                        lang,
                        "Belum ada adaptasi jenis ini.",
                        "No adaptation of this type yet.",
                      )}
                    </p>
                  ) : (
                    <ul className="mt-2 grid gap-1.5">
                      {kindAdaptations.map((adaptation) => (
                        <li
                          key={adaptation.id}
                          className="flex min-h-[44px] items-center gap-3 pr-5"
                        >
                          <span className="min-w-0 flex-1 truncate font-medium text-ink dark:text-white">
                            {`${adaptation.title} · ${adaptation.creator.displayName}`}
                          </span>
                          {adaptation.recommended && (
                            <span className="aks-badge aks-badge-ice shrink-0">
                              {L(lang, "Rekomendasi Penulis", "Author's Pick")}
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={busyKind === license.kind}
                            onClick={() => void recommend(adaptation)}
                            className="aks-btn-secondary aks-btn-sm shrink-0"
                          >
                            {adaptation.recommended
                              ? L(lang, "Cabut", "Remove")
                              : L(lang, "Rekomendasikan", "Recommend")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <p className="aks-meta mt-4 border-t aks-divider pt-3">
                  {L(
                    lang,
                    "Fanfic tidak direkomendasikan di halaman novel ini.",
                    "Fanfic is not recommended on this novel's page.",
                  )}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// --- Penawaran persen adaptasi (inbox penulis / status kreator) -------------

export function AdaptationOffersInbox({
  mode = "author",
}: {
  /** author: accept/reject/counter. creator: read-only status. */
  mode?: "author" | "creator";
}) {
  const { lang } = useI18n();
  const [offers, setOffers] = useState<AdaptationOffer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterPercent, setCounterPercent] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    fetchMyAdaptationOffers()
      .then((rows) => {
        if (alive) setOffers(rows);
      })
      .catch((err) => {
        if (alive) setError(errText(err, lang));
      });
    return () => {
      alive = false;
    };
  }, [reloadKey, lang]);

  const respond = async (
    offer: AdaptationOffer,
    action: "accept" | "reject" | "counter",
  ) => {
    setBusyId(offer.id);
    setNotice(null);
    setError(null);
    try {
      const updated = await respondAdaptationOffer(
        offer.id,
        action,
        action === "counter"
          ? clampAuthorSharePercent(offer.kind, counterPercent)
          : undefined,
      );
      setOffers((prev) =>
        (prev ?? []).map((row) =>
          row.id === offer.id
            ? {
                ...row,
                status:
                  updated.status !== "pending"
                    ? updated.status
                    : action === "accept"
                      ? "accepted"
                      : action === "reject"
                        ? "rejected"
                        : "countered",
                counterAuthorSharePercent:
                  action === "counter"
                    ? clampAuthorSharePercent(offer.kind, counterPercent)
                    : row.counterAuthorSharePercent,
              }
            : row,
        ),
      );
      setCounterFor(null);
      setNotice(
        action === "accept"
          ? L(lang, "Penawaran diterima. Adaptasi berjalan dengan persen itu.", "Offer accepted. The adaptation runs at that percent.")
          : action === "reject"
            ? L(lang, "Penawaran ditolak.", "Offer rejected.")
            : L(lang, "Tawaran balik terkirim.", "Counter-offer sent."),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  // Inbox dua sisi dari satu endpoint: mode author hanya tawaran
  // masuk (keputusan penulis sumber), mode creator hanya tawaran
  // keluarnya sendiri. Direction kosong (respons lama) tetap
  // ditampilkan supaya tidak ada tawaran hilang diam-diam.
  const visibleOffers = (offers ?? []).filter((offer) =>
    mode === "author"
      ? offer.direction !== "outgoing"
      : offer.direction !== "incoming",
  );

  const statusLabel = (status: string) =>
    status === "accepted"
      ? L(lang, "Diterima", "Accepted")
      : status === "rejected"
        ? L(lang, "Ditolak", "Rejected")
        : status === "countered"
          ? L(lang, "Ditawar Balik", "Countered")
          : L(lang, "Menunggu Keputusan", "Awaiting Decision");

  return (
    <section aria-label={L(lang, "Penawaran Adaptasi", "Adaptation Offers")}>
      <h3 className="aks-h2">{L(lang, "Penawaran Adaptasi", "Adaptation Offers")}</h3>
      <p className="aks-meta mt-1 max-w-2xl">
        {mode === "author"
          ? L(
              lang,
              "Kreator boleh menawarkan persen penulis lebih kecil dari izinmu. Terima, tolak, atau tawar balik.",
              "Creators may offer a smaller author percent than your license. Accept, reject, or counter.",
            )
          : L(
              lang,
              "Status penawaran persen adaptasimu ke penulis novel sumber.",
              "Status of your adaptation percent offers to source authors.",
            )}
      </p>
      <div className="mt-4 grid gap-3">
        {notice && <Notice message={notice} tone="ok" />}
        {error && (
          <ErrorRetry message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        )}
        {!error && offers === null && (
          <LoadingRows label={L(lang, "Memuat penawaran…", "Loading offers…")} />
        )}
        {offers !== null && visibleOffers.length === 0 && (
          <div className="aks-empty">
            <p className="aks-empty-title">
              {L(lang, "Belum ada penawaran adaptasi.", "No adaptation offers yet.")}
            </p>
          </div>
        )}
        {visibleOffers.map((offer) => {
          const pending = offer.status === "pending" || offer.status === "countered";
          return (
            <article key={offer.id} className="aks-card aks-card-pad">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-ink dark:text-white">
                    {offer.adaptationTitle ||
                      adaptationKindLabel(offer.kind, lang)}
                  </p>
                  <p className="aks-meta mt-0.5">
                    {adaptationKindLabel(offer.kind, lang)}
                    {offer.novelTitle
                      ? ` · ${L(lang, "dari", "from")} ${offer.novelTitle}`
                      : ""}
                    {offer.creatorName ? ` · ${offer.creatorName}` : ""}
                  </p>
                </div>
                <span
                  className={`aks-badge shrink-0 ${pending ? "aks-badge-warning" : "aks-badge-muted"}`}
                >
                  {statusLabel(offer.status)}
                </span>
              </div>
              <p className="aks-meta mt-2 tabular-nums">
                {offer.offeredAuthorSharePercent !== null
                  ? `${L(lang, "Ditawarkan penulis", "Offered to author")} ${offer.offeredAuthorSharePercent}%`
                  : L(lang, "Persen belum tercantum", "Percent not listed")}
                {offer.listedAuthorSharePercent !== null
                  ? ` · ${L(lang, "izinmu", "your license")} ${offer.listedAuthorSharePercent}%`
                  : ""}
                {offer.counterAuthorSharePercent !== null
                  ? ` · ${L(lang, "tawaran balik", "counter")} ${offer.counterAuthorSharePercent}%`
                  : ""}
              </p>
              {offer.offeredAuthorSharePercent !== null && (
                <div className="mt-1">
                  <SplitLine
                    kind={offer.kind}
                    authorPercent={offer.offeredAuthorSharePercent}
                  />
                </div>
              )}
              {mode === "author" && offer.status === "pending" && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => void respond(offer, "accept")}
                    className="aks-btn-primary aks-btn-sm"
                  >
                    {L(lang, "Terima", "Accept")}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => {
                      setCounterFor(counterFor === offer.id ? null : offer.id);
                      setCounterPercent(
                        offer.listedAuthorSharePercent ??
                          offer.offeredAuthorSharePercent ??
                          0,
                      );
                    }}
                    aria-expanded={counterFor === offer.id}
                    className="aks-btn-secondary aks-btn-sm"
                  >
                    {L(lang, "Tawar Balik", "Counter")}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => void respond(offer, "reject")}
                    className="aks-btn-danger aks-btn-sm"
                  >
                    {L(lang, "Tolak", "Reject")}
                  </button>
                  {offer.adaptationId && (
                    <Link
                      href={`/adaptasi/${encodeURIComponent(offer.adaptationId)}`}
                      className="aks-btn-ghost aks-btn-sm"
                    >
                      {L(lang, "Lihat Adaptasi", "View Adaptation")}
                    </Link>
                  )}
                </div>
              )}
              {mode === "author" && counterFor === offer.id && (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="aks-label">
                    {`${L(lang, "Persen penulis tawaran balik", "Counter author percent")} (0–${maxAuthorSharePercent(offer.kind)}%)`}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={maxAuthorSharePercent(offer.kind)}
                      value={counterPercent}
                      onChange={(e) => setCounterPercent(Number(e.target.value))}
                      className="aks-input w-36 tabular-nums"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => void respond(offer, "counter")}
                    className="aks-btn-primary aks-btn-sm"
                  >
                    {busyId === offer.id
                      ? L(lang, "Mengirim…", "Sending…")
                      : L(lang, "Kirim Tawaran Balik", "Send Counter")}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// --- Panel kreator: buat adaptasi + kelola bab ------------------------------

function MyAdaptationChapters({
  adaptation,
  onChanged,
}: {
  adaptation: Adaptation;
  onChanged: () => void;
}) {
  const { lang } = useI18n();
  const [chapters, setChapters] = useState<AdaptationChapter[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState((adaptation.chapterCount ?? 0) + 1);
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState(adaptation.priceCoins ?? 0);
  const [pagesText, setPagesText] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [body, setBody] = useState("");
  const [publish, setPublish] = useState(true);
  const [discount, setDiscount] = useState(
    adaptation.bundleDiscountPercent ?? 10,
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const rows = await fetchAdaptationChapters(adaptation.id);
    setChapters(rows);
    if (rows.length > 0) {
      setNumber(Math.max(...rows.map((c) => c.number)) + 1);
    }
  }, [adaptation.id]);

  useEffect(() => {
    let alive = true;
    load().catch((err) => {
      if (alive) setError(errText(err, lang));
    });
    return () => {
      alive = false;
    };
  }, [load, lang]);

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      if (adaptation.kind === "comic") {
        const urls: string[] = [];
        for (const file of Array.from(files)) {
          urls.push(await uploadCover(file));
        }
        setPagesText((prev) =>
          [prev.trim(), ...urls].filter(Boolean).join("\n"),
        );
      } else if (adaptation.kind === "audiobook") {
        setAudioUrl(await uploadVoiceSample(files[0]));
      }
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const addChapter = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await createAdaptationChapter(adaptation.id, {
        number,
        title: title.trim(),
        priceCoins: price,
        pages:
          adaptation.kind === "comic"
            ? pagesText.split("\n").map((s) => s.trim()).filter(Boolean)
            : undefined,
        audioUrl:
          adaptation.kind === "audiobook" ? audioUrl.trim() : undefined,
        body:
          adaptation.kind === "translation" || adaptation.kind === "fanfic"
            ? body
            : undefined,
        isPublished: publish,
      });
      setTitle("");
      setPagesText("");
      setAudioUrl("");
      setBody("");
      await load();
      onChanged();
      setNotice(
        publish
          ? L(lang, "Bab terbit.", "Chapter published.")
          : L(lang, "Bab tersimpan sebagai draf.", "Chapter saved as draft."),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const togglePublish = async (chapter: AdaptationChapter) => {
    setBusy(true);
    setError(null);
    try {
      await patchAdaptationChapter(adaptation.id, chapter.number, {
        isPublished: !chapter.isPublished,
      });
      await load();
      onChanged();
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const saveBundle = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await saveBundleConfig(adaptation.id, discount, true);
      setNotice(
        L(
          lang,
          `Paket hemat aktif: potongan ${discount}% untuk bab novel + audiobook.`,
          `Bundle active: ${discount}% off novel chapter + audiobook.`,
        ),
      );
      onChanged();
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 border-t aks-divider pt-3">
      <div className="grid gap-3">
        {notice && <Notice message={notice} tone="ok" />}
        {error && <ErrorRetry message={error} onRetry={() => void load()} />}
        {chapters === null && !error && (
          <LoadingRows label={L(lang, "Memuat bab…", "Loading chapters…")} />
        )}
        {chapters !== null && chapters.length > 0 && (
          <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {chapters.map((chapter) => (
              <li
                key={`${chapter.number}-${chapter.id}`}
                className="flex min-h-[44px] items-center gap-3 pr-5"
              >
                <span className="min-w-0 flex-1 truncate font-medium text-ink dark:text-white">
                  {`${L(lang, "Bab", "Chapter")} ${chapter.number}${chapter.title ? ` · ${chapter.title}` : ""}`}
                </span>
                <span className="aks-meta shrink-0 tabular-nums">
                  {chapter.priceCoins > 0
                    ? coinLabel(chapter.priceCoins, lang)
                    : L(lang, "Gratis", "Free")}
                </span>
                <span
                  className={`aks-badge shrink-0 ${chapter.isPublished ? "aks-badge-ice" : "aks-badge-muted"}`}
                >
                  {chapter.isPublished
                    ? L(lang, "Terbit", "Published")
                    : L(lang, "Draf", "Draft")}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void togglePublish(chapter)}
                  className="aks-btn-ghost aks-btn-sm shrink-0"
                >
                  {chapter.isPublished
                    ? L(lang, "Jadikan Draf", "Unpublish")
                    : L(lang, "Terbitkan", "Publish")}
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="aks-label">
            {L(lang, "Nomor bab", "Chapter number")}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={number}
              onChange={(e) => setNumber(Number(e.target.value))}
              className="aks-input tabular-nums"
            />
          </label>
          <label className="aks-label">
            {L(lang, "Judul bab", "Chapter title")}
            <input
              type="text"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              className="aks-input"
            />
          </label>
          <label className="aks-label">
            {`${L(lang, "Harga bab", "Chapter price")} (${L(lang, "koin", "coins")})`}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="aks-input tabular-nums"
            />
          </label>
        </div>

        {adaptation.kind === "comic" && (
          <>
            <label className="aks-label">
              {L(lang, "Halaman komik (URL, satu per baris)", "Comic pages (URLs, one per line)")}
              <textarea
                value={pagesText}
                onChange={(e) => setPagesText(e.target.value)}
                rows={4}
                placeholder="https://…/halaman-1.jpg"
                className="aks-input"
              />
            </label>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                aria-label={L(lang, "Unggah halaman komik", "Upload comic pages")}
                onChange={(e) => void onFiles(e.target.files)}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="aks-btn-secondary aks-btn-sm"
              >
                {L(lang, "Unggah Halaman", "Upload Pages")}
              </button>
            </div>
          </>
        )}
        {adaptation.kind === "audiobook" && (
          <>
            <label className="aks-label">
              {L(lang, "URL audio bab", "Chapter audio URL")}
              <input
                type="url"
                value={audioUrl}
                onChange={(e) => setAudioUrl(e.target.value)}
                placeholder="https://…/bab-1.mp3"
                className="aks-input"
              />
            </label>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="audio/*"
                className="hidden"
                aria-label={L(lang, "Unggah audio bab", "Upload chapter audio")}
                onChange={(e) => void onFiles(e.target.files)}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="aks-btn-secondary aks-btn-sm"
              >
                {L(lang, "Unggah Audio", "Upload Audio")}
              </button>
            </div>
          </>
        )}
        {(adaptation.kind === "translation" || adaptation.kind === "fanfic") && (
          <label className="aks-label">
            {L(lang, "Isi bab", "Chapter text")}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              className="aks-input font-reader"
            />
          </label>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-[44px] items-center gap-2 font-medium text-ink dark:text-white">
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => setPublish(e.target.checked)}
              className="h-5 w-5 accent-[#0284c7]"
            />
            {L(lang, "Terbitkan langsung", "Publish immediately")}
          </label>
          <button
            type="button"
            disabled={busy || number < 1}
            onClick={() => void addChapter()}
            className="aks-btn-primary aks-btn-sm"
          >
            {busy
              ? L(lang, "Menyimpan…", "Saving…")
              : L(lang, "Tambah Bab", "Add Chapter")}
          </button>
          <Link
            href={`/adaptasi/${encodeURIComponent(adaptation.id)}`}
            className="aks-btn-ghost aks-btn-sm"
          >
            {L(lang, "Lihat Halaman Adaptasi", "View Adaptation Page")}
          </Link>
        </div>

        {adaptation.kind === "audiobook" && (
          <div className="flex flex-wrap items-end gap-2 border-t aks-divider pt-3">
            <label className="aks-label">
              {L(lang, "Potongan paket hemat bab + audiobook (%)", "Chapter + audiobook bundle discount (%)")}
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={90}
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
                className="aks-input w-36 tabular-nums"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveBundle()}
              className="aks-btn-secondary aks-btn-sm"
            >
              {L(lang, "Simpan Paket Hemat", "Save Bundle")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function VoPlanSettings() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const [price, setPrice] = useState(0);
  const [days, setDays] = useState(30);
  const [enabled, setEnabled] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [subscriptions, setSubscriptions] = useState<VoSubscription[] | null>(null);

  useEffect(() => {
    let alive = true;
    if (user?.username) {
      fetchVoSubscriptionPlan(user.username)
        .then((plan) => {
          if (!alive) return;
          if (plan) {
            setPrice(plan.priceCoins);
            setDays(plan.durationDays || 30);
            setEnabled(plan.enabled);
          }
          setLoaded(true);
        })
        .catch(() => {
          if (alive) setLoaded(true);
        });
    } else {
      setLoaded(true);
    }
    fetchMyVoSubscriptions()
      .then((rows) => {
        if (alive) setSubscriptions(rows);
      })
      .catch(() => {
        if (alive) setSubscriptions([]);
      });
    return () => {
      alive = false;
    };
  }, [user?.username]);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await saveVoSubscriptionPlan({
        priceCoins: price,
        durationDays: days,
        enabled,
      });
      setNotice(
        enabled
          ? L(lang, "Langganan tersimpan dan terbuka untuk pembaca.", "Subscription saved and open to readers.")
          : L(lang, "Langganan tersimpan dan tertutup.", "Subscription saved and closed."),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={L(lang, "Langganan Pengisi Suara", "Voice Subscription")} className="aks-card aks-card-pad">
      <h3 className="aks-h2">{L(lang, "Langganan Pengisi Suara", "Voice Subscription")}</h3>
      <p className="aks-meta mt-1">
        {L(
          lang,
          "Harga dan durasi kamu yang tentukan. Pelanggan membuka semua audiobookmu selama masa langganan. Bagi hasil: platform 30%, penulis asli sesuai lisensi adaptasi, kamu sisanya.",
          "You set the price and duration. Subscribers unlock all your audiobooks while it lasts. Revenue share: platform 30%, original authors per adaptation license, you keep the rest.",
        )}
      </p>
      <div className="mt-4 grid gap-3">
        {notice && <Notice message={notice} tone="ok" />}
        {error && <Notice message={error} tone="err" />}
        {!loaded ? (
          <LoadingRows label={L(lang, "Memuat langganan…", "Loading subscription…")} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="aks-label">
                {`${L(lang, "Harga", "Price")} (${L(lang, "koin", "coins")})`}
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="aks-input tabular-nums"
                />
              </label>
              <label className="aks-label">
                {L(lang, "Durasi (hari)", "Duration (days)")}
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="aks-input tabular-nums"
                />
              </label>
              <label className="flex min-h-[44px] items-end gap-2 pb-1 font-medium text-ink dark:text-white">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-5 w-5 accent-[#0284c7]"
                />
                {L(lang, "Buka langganan", "Open subscriptions")}
              </label>
            </div>
            <div>
              <button
                type="button"
                disabled={busy || days < 1}
                onClick={() => void save()}
                className="aks-btn-primary aks-btn-sm"
              >
                {busy ? L(lang, "Menyimpan…", "Saving…") : L(lang, "Simpan Langganan", "Save Subscription")}
              </button>
            </div>
          </>
        )}
        {subscriptions !== null && subscriptions.length > 0 && (
          <div className="border-t aks-divider pt-3">
            <p className="aks-label">{L(lang, "Langganan yang kamu beli", "Subscriptions you bought")}</p>
            <ul className="mt-2 grid gap-1.5">
              {subscriptions.map((sub) => (
                <li key={sub.id} className="flex min-h-[44px] items-center gap-3 pr-5">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink dark:text-white">
                    {sub.voiceName || sub.voiceUsername}
                  </span>
                  <span className="aks-meta shrink-0">
                    {sub.expiresAt
                      ? `${L(lang, "sampai", "until")} ${new Date(sub.expiresAt).toLocaleDateString(lang === "id" ? "id-ID" : "en-US")}`
                      : sub.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

export function CreateAdaptationPanel({ kind }: { kind: AdaptationKind }) {
  const { lang } = useI18n();
  const [novels, setNovels] = useState<CatalogItem[]>([]);
  const [slug, setSlug] = useState("");
  const [license, setLicense] = useState<AdaptationLicense | null>(null);
  const [licenseChecked, setLicenseChecked] = useState(false);
  const [title, setTitle] = useState("");
  const [offerPercent, setOfferPercent] = useState(0);
  const [price, setPrice] = useState(0);
  const [coverUrl, setCoverUrl] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [mine, setMine] = useState<Adaptation[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const coverRef = useRef<HTMLInputElement>(null);

  const loadMine = useCallback(async () => {
    const rows = await fetchMyAdaptations(kind);
    setMine(rows);
  }, [kind]);

  useEffect(() => {
    let alive = true;
    fetchCatalog("novel")
      .then((rows) => {
        if (alive) setNovels(rows.filter((row) => row.novelSlug));
      })
      .catch(() => {
        if (alive) setNovels([]);
      });
    loadMine().catch((err) => {
      if (alive) setError(errText(err, lang));
    });
    return () => {
      alive = false;
    };
  }, [loadMine, reloadKey, lang]);

  const checkLicense = async (nextSlug: string) => {
    const clean = nextSlug.trim();
    setSlug(clean);
    setLicense(null);
    setLicenseChecked(false);
    if (!clean) return;
    setBusy(true);
    setError(null);
    try {
      const rows = await fetchNovelLicenses(clean);
      const row = rows.find((lic) => lic.kind === kind) ?? null;
      setLicense(row);
      setLicenseChecked(true);
      if (row) setOfferPercent(row.authorSharePercent);
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!license?.enabled || !slug.trim() || !title.trim()) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const created = await createAdaptation(slug.trim(), {
        kind,
        title: title.trim(),
        authorSharePercent: Math.min(
          offerPercent,
          license.authorSharePercent,
        ),
        priceCoins: price,
        coverUrl: coverUrl.trim() || undefined,
        synopsis: synopsis.trim() || undefined,
      });
      setTitle("");
      setSynopsis("");
      await loadMine().catch(() => undefined);
      if (created.id) setOpenId(created.id);
      setNotice(
        offerPercent < license.authorSharePercent
          ? L(
              lang,
              "Adaptasi dibuat dan penawaran persenmu terkirim ke penulis. Statusnya ada di Penawaran Adaptasi di bawah.",
              "Adaptation created and your percent offer was sent to the author. Its status is in Adaptation Offers below.",
            )
          : L(
              lang,
              "Adaptasi dibuat dengan persen izin penulis. Tambah bab pertamamu di bawah.",
              "Adaptation created at the author's listed percent. Add your first chapter below.",
            ),
      );
    } catch (err) {
      setError(errText(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const kindLabel = adaptationKindLabel(kind, lang);
  return (
    <section
      aria-label={L(lang, `Adaptasi ${kindLabel}`, `${kindLabel} Adaptations`)}
      className="mt-10 border-t aks-divider pt-6"
    >
      <h2 className="aks-h2">
        {kind === "translation"
          ? L(lang, "Izin Terjemahan & Adaptasi", "Translation License & Adaptations")
          : L(lang, `Buat ${kindLabel} Adaptasi`, `Create a ${kindLabel} Adaptation`)}
      </h2>
      <p className="aks-meta mt-1 max-w-2xl">
        {L(
          lang,
          `Pilih novel yang penulisnya membuka izin ${kindLabel.toLowerCase()}. Kamu menentukan harga per bab; persen penulis boleh kamu tawarkan lebih kecil dari izin, penulis yang memutuskan.`,
          `Pick a novel whose author opened the ${kindLabel.toLowerCase()} license. You set chapter prices; you may offer a smaller author percent than listed, and the author decides.`,
        )}
      </p>

      <div className="mt-4 grid gap-3">
        {notice && <Notice message={notice} tone="ok" />}
        {error && <Notice message={error} tone="err" />}

        <div className="aks-card aks-card-pad">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="aks-label">
              {L(lang, "Novel sumber", "Source novel")}
              <select
                value={slug}
                onChange={(e) => void checkLicense(e.target.value)}
                className="aks-input"
              >
                <option value="">
                  {novels.length > 0
                    ? L(lang, "Pilih novel…", "Choose a novel…")
                    : L(lang, "Katalog novel belum termuat", "Novel catalog not loaded")}
                </option>
                {novels.map((novel) => (
                  <option key={novel.id} value={novel.novelSlug}>
                    {novel.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="aks-label">
              {L(lang, "atau slug novel", "or novel slug")}
              <span className="flex gap-2">
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value);
                    setLicenseChecked(false);
                  }}
                  placeholder="slug-novel"
                  className="aks-input"
                />
                <button
                  type="button"
                  disabled={busy || !slug.trim()}
                  onClick={() => void checkLicense(slug)}
                  className="aks-btn-secondary aks-btn-sm mt-1.5 shrink-0"
                >
                  {L(lang, "Cek Izin", "Check License")}
                </button>
              </span>
            </label>
          </div>

          {licenseChecked && license && (
            <div className="mt-4 rounded-lg border border-ink/10 bg-ice-soft px-4 py-3 dark:border-white/10 dark:bg-ice/15">
              {license.enabled ? (
                <>
                  <p className="font-semibold text-ice-deep dark:text-ice-bright">
                    {L(
                      lang,
                      `Izin ${kindLabel.toLowerCase()} terbuka · persen penulis ${license.authorSharePercent}%`,
                      `${kindLabel} license open · author percent ${license.authorSharePercent}%`,
                    )}
                  </p>
                  {license.terms && (
                    <p className="aks-meta mt-1 italic">{license.terms}</p>
                  )}
                  <div className="mt-2">
                    <SplitLine kind={kind} authorPercent={license.authorSharePercent} />
                  </div>
                </>
              ) : (
                <p className="font-semibold text-ink/75 dark:text-white/75">
                  {L(
                    lang,
                    `Penulis belum membuka izin ${kindLabel.toLowerCase()} untuk novel ini.`,
                    `The author has not opened the ${kindLabel.toLowerCase()} license for this novel.`,
                  )}
                </p>
              )}
            </div>
          )}

          {license?.enabled && (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="aks-label">
                  {L(lang, `Judul ${kindLabel.toLowerCase()}`, `${kindLabel} title`)}
                  <input
                    type="text"
                    value={title}
                    maxLength={120}
                    onChange={(e) => setTitle(e.target.value)}
                    className="aks-input"
                  />
                </label>
                <label className="aks-label">
                  {`${L(lang, "Harga per bab", "Price per chapter")} (${L(lang, "koin", "coins")})`}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="aks-input tabular-nums"
                  />
                </label>
                <label className="aks-label">
                  {`${L(lang, "Persen penulis yang kamu tawarkan", "Author percent you offer")} (0–${license.authorSharePercent}%)`}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={license.authorSharePercent}
                    value={offerPercent}
                    onChange={(e) =>
                      setOfferPercent(
                        Math.min(
                          license.authorSharePercent,
                          Math.max(0, Number(e.target.value) || 0),
                        ),
                      )
                    }
                    className="aks-input tabular-nums"
                  />
                </label>
                <label className="aks-label">
                  {L(lang, "Cover (URL, opsional)", "Cover (URL, optional)")}
                  <span className="flex gap-2">
                    <input
                      type="url"
                      value={coverUrl}
                      onChange={(e) => setCoverUrl(e.target.value)}
                      placeholder="https://…"
                      className="aks-input"
                    />
                    <input
                      ref={coverRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      aria-label={L(lang, "Unggah cover", "Upload cover")}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setBusy(true);
                        uploadCover(file)
                          .then(setCoverUrl)
                          .catch((err) => setError(errText(err, lang)))
                          .finally(() => setBusy(false));
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => coverRef.current?.click()}
                      className="aks-btn-secondary aks-btn-sm mt-1.5 shrink-0"
                    >
                      {L(lang, "Unggah", "Upload")}
                    </button>
                  </span>
                </label>
              </div>
              <label className="aks-label mt-3">
                {L(lang, "Sinopsis (opsional)", "Synopsis (optional)")}
                <textarea
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  rows={3}
                  maxLength={600}
                  className="aks-input"
                />
              </label>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <SplitLine kind={kind} authorPercent={offerPercent} />
                <button
                  type="button"
                  disabled={busy || !title.trim()}
                  onClick={() => void create()}
                  className="aks-btn-primary shrink-0"
                >
                  {busy
                    ? L(lang, "Membuat…", "Creating…")
                    : L(lang, `Buat ${kindLabel}`, `Create ${kindLabel}`)}
                </button>
              </div>
            </>
          )}
        </div>

        <div>
          <h3 className="aks-h2">
            {L(lang, `${kindLabel} Adaptasiku`, `My ${kindLabel} Adaptations`)}
          </h3>
          <div className="mt-3 grid gap-3">
            {mine === null && !error && (
              <LoadingRows label={L(lang, "Memuat adaptasimu…", "Loading your adaptations…")} />
            )}
            {mine !== null && mine.length === 0 && (
              <div className="aks-empty">
                <p className="aks-empty-title">
                  {L(lang, `Belum ada ${kindLabel.toLowerCase()} adaptasi.`, `No ${kindLabel.toLowerCase()} adaptations yet.`)}
                </p>
                <p className="aks-empty-sub">
                  {L(lang, "Buat dari novel berizin di atas.", "Create one from a licensed novel above.")}
                </p>
              </div>
            )}
            {(mine ?? []).map((adaptation) => (
              <article key={adaptation.id} className="aks-card aks-card-pad">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-11 shrink-0 overflow-hidden rounded-md">
                    <NovelCover
                      title={adaptation.title}
                      author={adaptation.creator.displayName}
                      genre={kindLabel}
                      coverUrl={adaptation.coverUrl}
                      coverTone=""
                      bare
                      compact
                      alt=""
                      className="aspect-[2/3] w-full"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink dark:text-white">
                      {adaptation.title}
                    </p>
                    <p className="aks-meta truncate">
                      {adaptation.novel.title
                        ? `${L(lang, "dari", "from")} ${adaptation.novel.title} · `
                        : ""}
                      {adaptation.chapterCount !== null
                        ? `${formatCount(adaptation.chapterCount, lang)} ${L(lang, "bab", "chapters")} · `
                        : ""}
                      {adaptation.status}
                      {adaptation.recommended
                        ? ` · ${L(lang, "Rekomendasi Penulis", "Author's Pick")}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={openId === adaptation.id}
                    onClick={() =>
                      setOpenId(openId === adaptation.id ? null : adaptation.id)
                    }
                    className="aks-btn-secondary aks-btn-sm shrink-0"
                  >
                    {openId === adaptation.id
                      ? L(lang, "Tutup Bab", "Close Chapters")
                      : L(lang, "Kelola Bab", "Manage Chapters")}
                  </button>
                </div>
                {openId === adaptation.id && (
                  <MyAdaptationChapters
                    adaptation={adaptation}
                    onChanged={() => setReloadKey((k) => k + 1)}
                  />
                )}
              </article>
            ))}
          </div>
        </div>

        {kind === "audiobook" && <VoPlanSettings />}
        <AdaptationOffersInbox mode="creator" />
      </div>
    </section>
  );
}

// Re-exported for surfaces that only need the kind list.
export { ADAPTATION_KINDS };
