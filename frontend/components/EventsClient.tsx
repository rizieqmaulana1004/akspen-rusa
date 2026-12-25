"use client";

// Event (/acara) — Maulana, 2026-12-17: no headline, no balance,
// no check-in/streak/referral tabs here. Just the admin-posted
// events under Sedang Berlangsung | Mendatang | Berakhir, as
// full-width cards: banner, name, participants + period meta,
// Detail + Bergabung actions. Reward claiming lives in the
// detail modal so the existing claim flow is never lost.
// Filter/search icons sit at the right end of the tab navbar
// (same as Pekerjaan) and act on the open tab only: query +
// category/genre state is kept per tab.

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ModalShell } from "@/components/ModalShell";
import {
  TabPanel,
  TabToolbarIcons,
  UnderlineTabs,
  LoginPrompt,
  filterSelectClass,
  labelClass,
} from "@/components/MarketplaceUi";
import { resolveCoverUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanizeKey } from "@/lib/apiShape";
import {
  claimCoinEvent,
  fetchCoinEvents,
  fetchEventContest,
  fetchReferral,
  fetchStreak,
  joinCoinEvent,
  type CoinEvent,
  type CoinEventFacets,
  type ContestEntry,
  type ReferralInfo,
  type StreakInfo,
} from "@/lib/coinsApi";
import { formatCount, useI18n, type Dict } from "@/lib/i18n";
import { localizeHref } from "@/lib/locale";

type EventTab = "ongoing" | "upcoming";

/** Search/filter state per tab — switching tabs never loses it. */
interface EventTabState {
  q: string;
  category: string;
  genre: string;
  filterOpen: boolean;
  searchOpen: boolean;
}

const EMPTY_TAB_STATE: EventTabState = {
  q: "",
  category: "",
  genre: "",
  filterOpen: false,
  searchOpen: false,
};

function Icon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-[18px] w-[18px] shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  calendar:
    "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm0 5h14M8 3v4M16 3v4",
  check: "M20 6 9 17l-5-5",
  close: "M6 6l12 12M18 6L6 18",
  gift: "M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM3 7h18v4H3zM12 7v14M12 7a3 3 0 1 1 3-3c0 2-3 3-3 3zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3z",
};

function formatPeriod(event: CoinEvent, lang: "id" | "en", t: Dict): string {
  const fmt = new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
  return t["ev.period"]
    .replace("{start}", fmt.format(start))
    .replace("{end}", fmt.format(end));
}

function eventTitle(event: CoinEvent, lang: "id" | "en"): string {
  return (lang === "id" ? event.titleId : event.titleEn) || event.titleId;
}

function eventDescription(event: CoinEvent, lang: "id" | "en"): string {
  return (
    (lang === "id" ? event.descriptionId : event.descriptionEn) ||
    event.descriptionId
  );
}

function eventTerms(event: CoinEvent, lang: "id" | "en"): string {
  return (lang === "id" ? event.termsId : event.termsEn) || event.termsId;
}

export function EventsClient() {
  const { t, lang } = useI18n();
  // Deep link from the Komunitas sidebar: /acara?event=<id> opens
  // that event's detail once the ongoing list lands.
  const deepEventId = useSearchParams().get("event");
  const deepEventHandledRef = useRef<string | null>(null);
  const {
    user,
    loading: authLoading,
    setBalance,
    refreshBalance,
    checkIn,
    checkedInToday,
  } = useAuth();
  const [tab, setTab] = useState<EventTab>("ongoing");
  const [tabStates, setTabStates] = useState<
    Record<EventTab, EventTabState>
  >({
    ongoing: { ...EMPTY_TAB_STATE },
    upcoming: { ...EMPTY_TAB_STATE },
  });
  const [events, setEvents] = useState<CoinEvent[] | null>(null);
  const [facets, setFacets] = useState<CoinEventFacets>({
    categories: [],
    genres: [],
  });
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detail, setDetail] = useState<CoinEvent | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [claimNotice, setClaimNotice] = useState("");
  const [claimError, setClaimError] = useState("");
  const [referral, setReferral] = useState<ReferralInfo | null>(null);
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  const [shareNotice, setShareNotice] = useState("");
  const [contestEntries, setContestEntries] = useState<ContestEntry[] | null>(
    null,
  );
  const [checkingIn, setCheckingIn] = useState(false);
  const seqRef = useRef(0);
  const tabStatesRef = useRef(tabStates);
  tabStatesRef.current = tabStates;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const current = tabStates[tab];
  const hasFilters = Boolean(current.category || current.genre);
  const isFiltered = hasFilters || current.q.trim() !== "";

  useEffect(() => {
    if (current.searchOpen) searchInputRef.current?.focus();
  }, [current.searchOpen, tab]);

  const load = useCallback(
    async (status: EventTab, state: EventTabState, silent = false) => {
      const seq = ++seqRef.current;
      if (!silent) setEvents(null);
      else setRefreshing(true);
      setLoadError(false);
      try {
        const page = await fetchCoinEvents({
          status,
          q: state.q.trim() || undefined,
          category: state.category || undefined,
          genre: state.genre || undefined,
          audience: "reader",
          sort: status === "upcoming" ? "starting" : "ending",
          limit: 50,
          offset: 0,
        });
        if (seqRef.current !== seq) return;
        setEvents(page.events);
        // Facets count all active events server-side; merge so
        // options never vanish mid-filter.
        setFacets((prev) => {
          const merge = (
            oldRows: CoinEventFacets["categories"],
            newRows: CoinEventFacets["categories"],
          ) => {
            const byValue = new Map(oldRows.map((row) => [row.value, row]));
            for (const row of newRows) {
              const old = byValue.get(row.value);
              byValue.set(row.value, {
                value: row.value,
                count: Math.max(old?.count ?? 0, row.count),
              });
            }
            return [...byValue.values()];
          };
          return {
            categories: merge(prev.categories, page.facets.categories),
            genres: merge(prev.genres, page.facets.genres),
          };
        });
      } catch {
        if (seqRef.current !== seq) return;
        setLoadError(true);
        if (!silent) setEvents([]);
      } finally {
        if (seqRef.current === seq) setRefreshing(false);
      }
    },
    [],
  );

  // Initial load once the session resolves; tab switches and
  // filter/search changes load explicitly in their handlers so
  // each tab keeps (and re-applies) its own state.
  const initialLoadRef = useRef(false);
  useEffect(() => {
    if (authLoading || !user || initialLoadRef.current) return;
    initialLoadRef.current = true;
    void load(tab, tabStates[tab]);
    void fetchReferral().then(setReferral).catch(() => undefined);
    void fetchStreak().then(setStreak).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);

  const updateTabState = useCallback(
    (status: EventTab, patch: Partial<EventTabState>): EventTabState => {
      const next = { ...tabStates[status], ...patch };
      setTabStates((prev) => ({ ...prev, [status]: next }));
      return next;
    },
    [tabStates],
  );

  const selectTab = (next: EventTab) => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    setTab(next);
    void load(next, tabStates[next]);
  };

  const onSearchChange = (value: string) => {
    updateTabState(tab, { q: value });
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      // Read the newest state: a filter picked during the debounce
      // window is part of this search, not overwritten by it.
      void load(tab, tabStatesRef.current[tab], true);
    }, 300);
  };

  const closeSearch = () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    const next = updateTabState(tab, { searchOpen: false, q: "" });
    void load(tab, next, true);
  };

  const onFilterChange = (patch: Partial<EventTabState>) => {
    const next = updateTabState(tab, patch);
    void load(tab, next, true);
  };

  const clearFilters = () => onFilterChange({ category: "", genre: "" });

  const patchEvent = useCallback((id: string, patch: Partial<CoinEvent>) => {
    setEvents((prev) =>
      (prev ?? []).map((ev) => (ev.id === id ? { ...ev, ...patch } : ev)),
    );
    setDetail((prev) =>
      prev && prev.id === id ? { ...prev, ...patch } : prev,
    );
  }, []);

  async function onJoin(event: CoinEvent) {
    if (event.joined || joiningId) return;
    setJoiningId(event.id);
    setJoinError("");
    try {
      const result = await joinCoinEvent(event.id);
      patchEvent(event.id, {
        joined: true,
        participantsCount: result.participantsCount,
      });
    } catch {
      setJoinError(t["ev.joinError"]);
    } finally {
      setJoiningId(null);
    }
  }

  async function onClaim(event: CoinEvent) {
    if (claiming || event.claimed) return;
    setClaiming(true);
    setClaimError("");
    setClaimNotice("");
    try {
      const result = await claimCoinEvent(event.id);
      patchEvent(event.id, { claimed: true });
      if (result.balance > 0) setBalance(result.balance);
      void refreshBalance();
      setClaimNotice(
        t["ev.claimSuccess"].replace(
          "{coins}",
          formatCount(result.rewardCoins || event.rewardCoins, lang),
        ),
      );
    } catch {
      setClaimError(t["ev.claimError"]);
    } finally {
      setClaiming(false);
    }
  }

  const joinButton = (event: CoinEvent) => {
    const ended = new Date(event.endsAt).getTime() < Date.now();
    const full =
      event.maxParticipants !== null &&
      event.participantsCount >= event.maxParticipants;
    if (event.joined) {
      return (
        <button
          type="button"
          disabled
          className="aks-btn-secondary shrink-0"
          aria-label={t["ev.joined"]}
        >
          <Icon d={ICONS.check} />
          {t["ev.joined"]}
        </button>
      );
    }
    return (
      <button
        type="button"
        disabled={ended || full || joiningId === event.id}
        onClick={() => void onJoin(event)}
        className="aks-btn-primary shrink-0 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {joiningId === event.id
          ? t["ev.joining"]
          : full
            ? t["ev.full"]
            : t["ev.join"]}
      </button>
    );
  };

  const metaRow = (event: CoinEvent) => (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium text-ink/65 dark:text-white/65">
      <span className="inline-flex items-center gap-1.5">
        <Icon d={ICONS.users} />
        {t["ev.participants"].replace(
          "{count}",
          formatCount(event.participantsCount, lang),
        )}
      </span>
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <Icon d={ICONS.calendar} />
        <span className="min-w-0">{formatPeriod(event, lang, t)}</span>
      </span>
    </div>
  );

  const banner = (event: CoinEvent, tall = false) => {
    const src = event.bannerUrl ? resolveCoverUrl(event.bannerUrl) : null;
    if (!src) return null;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={t["ev.bannerAlt"].replace("{title}", eventTitle(event, lang))}
        loading="lazy"
        className={`w-full object-cover ${tall ? "max-h-[320px]" : "aspect-[16/7] max-h-[260px]"}`}
      />
    );
  };

  // --- Campaign cards (Rizieq 2026-12-20, gaya disetujui) ---
  const rewardBadge = (event: CoinEvent) => (
    <span className="shrink-0 rounded-full bg-[#fff3d6] px-2.5 py-1 text-xs font-extrabold text-[#8a6100] dark:bg-[#f5b301]/15 dark:text-[#f5b301]">
      {t["ev.rewardBadge"].replace(
        "{coins}",
        formatCount(event.rewardCoins, lang),
      )}
    </span>
  );

  const daysLabel = (event: CoinEvent): string => {
    const now = Date.now();
    const start = new Date(event.startsAt).getTime();
    const end = new Date(event.endsAt).getTime();
    if (Number.isFinite(start) && start > now) {
      const days = Math.ceil((start - now) / 86400000);
      return t["ev.startsIn"].replace("{days}", formatCount(days, lang));
    }
    if (!Number.isFinite(end)) return "";
    const days = Math.ceil((end - now) / 86400000);
    if (days <= 0) return t["ev.endsToday"];
    return t["ev.daysLeft"].replace("{days}", formatCount(days, lang));
  };

  const recurrenceLabel = (event: CoinEvent): string =>
    event.recurrence === "daily"
      ? t["ev.recurringDaily"]
      : event.recurrence === "weekly"
        ? t["ev.recurringWeekly"]
        : event.recurrence === "monthly"
          ? t["ev.recurringMonthly"]
          : "";

  const metricLabel = (metric: string): string =>
    metric === "likes"
      ? t["ev.metricLikes"]
      : metric === "comments"
        ? t["ev.metricComments"]
        : metric === "shares"
          ? t["ev.metricShares"]
          : t["ev.metricGifts"];

  const progressBar = (event: CoinEvent) => {
    const pct =
      event.target > 0
        ? Math.min(100, Math.round((event.progress / event.target) * 100))
        : 0;
    return (
      <div>
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="font-medium text-ink/60 dark:text-white/60">
            {t["ev.progressLabel"]}
          </span>
          <span className="font-bold tabular-nums text-ink dark:text-white">
            {t["cn.eventProgress"]
              .replace("{progress}", formatCount(event.progress, lang))
              .replace("{target}", formatCount(event.target, lang))}
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/10"
        >
          <div
            className="h-full rounded-full bg-ice aks-progress-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  const openDetail = (event: CoinEvent) => {
    setDetail(event);
    setClaimNotice("");
    setClaimError("");
    setContestEntries(null);
    if (event.type === "fansart_contest") {
      void fetchEventContest(event.id)
        .then(setContestEntries)
        .catch(() => setContestEntries([]));
    }
  };

  // ?event=<id>: open the linked event once (sidebar links).
  // Not in the ongoing list (ended/upcoming/unknown) = plain list.
  useEffect(() => {
    if (!deepEventId || !events || deepEventHandledRef.current === deepEventId) return;
    const target = events.find((event) => event.id === deepEventId);
    if (!target) return;
    deepEventHandledRef.current = deepEventId;
    openDetail(target);
    // openDetail is recreated per render; the ref guards re-entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepEventId, events]);

  const detailButton = (event: CoinEvent, label?: string) => (
    <button
      type="button"
      onClick={() => openDetail(event)}
      className="aks-btn-secondary shrink-0"
    >
      {label ?? t["ev.detail"]}
    </button>
  );

  const claimButton = (event: CoinEvent) =>
    event.type !== "fansart_contest" &&
    tab === "ongoing" &&
    !event.claimed &&
    event.progress >= event.target ? (
      <button
        type="button"
        disabled={claiming}
        onClick={() => void onClaim(event)}
        className="aks-btn-primary shrink-0"
      >
        {claiming ? t["ev.claiming"] : t["ev.claim"]}
      </button>
    ) : null;

  async function onShareInvite() {
    if (!referral) return;
    const url = `${window.location.origin}${localizeHref(referral.linkPath, lang)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: t["ev.inviteTitle"], url });
        return;
      }
      throw new Error("no-share");
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        setShareNotice(t["ev.shareCopied"]);
      } catch {
        setShareNotice(url);
      }
    }
  }

  async function onClaimToday(event: CoinEvent) {
    if (checkingIn) return;
    if (event.progress >= event.target && !event.claimed) {
      await onClaim(event);
      return;
    }
    setCheckingIn(true);
    try {
      await checkIn();
      setStreak(await fetchStreak().catch(() => streak));
      void load(tab, tabStatesRef.current[tab], true);
    } catch {
      setJoinError(t["ev.joinError"]);
    } finally {
      setCheckingIn(false);
    }
  }

  /** Undang Teman: kode putus-putus + Bagikan + teman bergabung. */
  const inviteCard = (event: CoinEvent) => (
    <li key={event.id} className="aks-card flex h-full min-w-0 flex-col overflow-hidden">
      <div className="aks-card-pad flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
            {eventTitle(event, lang)}
          </h2>
          {rewardBadge(event)}
        </div>
        {eventDescription(event, lang) && (
          <p className="mt-1 text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {eventDescription(event, lang)}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate rounded-xl border border-dashed border-ice/60 bg-ice-soft/50 px-3.5 py-2.5 text-center font-mono text-[15px] font-bold tracking-widest text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
            {referral?.code || "—"}
          </span>
          <button
            type="button"
            disabled={!referral?.code}
            onClick={() => void onShareInvite()}
            className="aks-btn-primary shrink-0"
          >
            {t["ev.share"]}
          </button>
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3">
          <span className="text-sm font-medium text-ink/65 dark:text-white/65">
            {t["ev.inviteJoined"].replace(
              "{count}",
              formatCount(referral?.stats.invited ?? event.progress, lang),
            )}
            {recurrenceLabel(event) ? ` · ${recurrenceLabel(event)}` : ""}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {detailButton(event)}
            {claimButton(event) ?? joinButton(event)}
          </span>
        </div>
        {shareNotice && (
          <p role="status" className="mt-2 break-all text-sm font-medium text-ice-deep dark:text-ice-bright">
            {shareNotice}
          </p>
        )}
      </div>
    </li>
  );

  /** Login Harian: grid 7 hari, selesai ice centang, hari ini
   *  bingkai ice, hari 7 emas, tombol Klaim Hari Ini. */
  const dailyLoginCard = (event: CoinEvent) => {
    const done = Math.min(7, Math.max(0, event.progress));
    const todayDone = checkedInToday || streak?.todayCheckedIn || event.claimed;
    return (
      <li key={event.id} className="aks-card flex h-full min-w-0 flex-col overflow-hidden">
        <div className="aks-card-pad flex min-h-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 break-words font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
              {eventTitle(event, lang)}
            </h2>
            {rewardBadge(event)}
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1.5 sm:gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((day) => {
              const completed = day <= done;
              const isToday = !todayDone && day === done + 1;
              const gold = day === 7;
              return (
                <span
                  key={day}
                  aria-label={t["ev.dayN"].replace("{day}", String(day))}
                  className={`flex aspect-square min-w-0 flex-col items-center justify-center rounded-xl text-xs font-bold tabular-nums ${
                    completed
                      ? gold
                        ? "bg-[#f5b301] text-[#3a2a00]"
                        : "bg-ice text-white"
                      : gold
                        ? "bg-[#fff3d6] text-[#8a6100] dark:bg-[#f5b301]/15 dark:text-[#f5b301]"
                        : "bg-ink/[0.05] text-ink/55 dark:bg-white/[0.06] dark:text-white/55"
                  } ${isToday ? "ring-2 ring-ice ring-offset-2 ring-offset-white dark:ring-offset-graphite" : ""}`}
                >
                  {completed ? (
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : (
                    day
                  )}
                </span>
              );
            })}
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3">
            <span className="text-sm font-medium text-ink/65 dark:text-white/65">
              {t["cn.eventProgress"]
                .replace("{progress}", formatCount(event.progress, lang))
                .replace("{target}", formatCount(event.target, lang))}
              {recurrenceLabel(event) ? ` · ${recurrenceLabel(event)}` : ""}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {detailButton(event)}
              <button
                type="button"
                disabled={checkingIn || claiming || (todayDone && event.progress < event.target)}
                onClick={() => void onClaimToday(event)}
                className="aks-btn-primary shrink-0"
              >
                {todayDone && event.progress < event.target
                  ? t["ev.checkedToday"]
                  : t["ev.claimToday"]}
              </button>
            </span>
          </div>
        </div>
      </li>
    );
  };

  /** B banner blur: kontes fansart + event unggulan. */
  const bannerCard = (event: CoinEvent) => {
    const src = event.bannerUrl ? resolveCoverUrl(event.bannerUrl) : null;
    const contest = event.type === "fansart_contest";
    return (
      <li
        key={event.id}
        className="relative h-full min-w-0 overflow-hidden rounded-2xl bg-graphite text-white shadow-[0_10px_28px_rgba(15,44,66,0.18)] md:col-span-2 xl:col-span-3"
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-md"
          />
        )}
        <div className="relative flex h-full flex-col justify-center p-5 sm:p-6">
          <p className="text-[11px] font-extrabold tracking-[0.14em] text-[#bfe3f5]">
            {contest
              ? t["ev.contestFansart"]
              : tab === "ongoing"
                ? t["ev.tabOngoing"].toUpperCase()
                : t["ev.tabUpcoming"].toUpperCase()}
          </p>
          <h2 className="mt-1 break-words font-reader text-[22px] font-bold leading-snug">
            {eventTitle(event, lang)}
          </h2>
          {eventDescription(event, lang) && (
            <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[#cfe9f7]">
              {eventDescription(event, lang)}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={() => openDetail(event)}
              className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-extrabold text-graphite transition hover:bg-[#e3f2fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
            >
              {contest ? t["ev.viewRanking"] : t["ev.detail"]}
            </button>
            {joinButton(event)}
            <span className="text-xs font-semibold text-[#cfe9f7]">
              {t["cn.eventReward"].replace(
                "{coins}",
                formatCount(event.rewardCoins, lang),
              )}
              {daysLabel(event) ? ` · ${daysLabel(event)}` : ""}
              {` · ${t["ev.participants"].replace("{count}", formatCount(event.participantsCount, lang))}`}
            </span>
          </div>
        </div>
      </li>
    );
  };

  /** C baris ringkas + progres (Tantangan Baca). */
  const rowCard = (event: CoinEvent) => (
    <li key={event.id} className="aks-card flex h-full min-w-0 flex-col overflow-hidden">
      <div className="aks-card-pad flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            <Icon d={ICONS.gift} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-reader text-[17px] font-bold leading-snug text-ink dark:text-white">
              {eventTitle(event, lang)}
            </h2>
            <p className="truncate text-xs font-medium text-ink/60 dark:text-white/60">
              {t["ev.participants"].replace(
                "{count}",
                formatCount(event.participantsCount, lang),
              )}
              {recurrenceLabel(event) ? ` · ${recurrenceLabel(event)}` : ""}
            </p>
          </div>
          <span className="shrink-0 text-right">
            {rewardBadge(event)}
            {daysLabel(event) && (
              <span className="mt-1 block text-xs font-bold text-ice-deep dark:text-ice-bright">
                {daysLabel(event)}
              </span>
            )}
          </span>
        </div>
        <div className="mt-3">{progressBar(event)}</div>
        <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-3">
          {detailButton(event)}
          {claimButton(event) ?? joinButton(event)}
        </div>
      </div>
    </li>
  );

  /** A card progres + badge hadiah (default). */
  const progressCard = (event: CoinEvent) => (
    <li key={event.id} className="aks-card flex h-full min-w-0 flex-col overflow-hidden">
      {banner(event)}
      <div className="aks-card-pad flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">
            {eventTitle(event, lang)}
          </h2>
          {rewardBadge(event)}
        </div>
        {eventDescription(event, lang) && (
          <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {eventDescription(event, lang)}
          </p>
        )}
        <div className="mt-3">{progressBar(event)}</div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3">
          <span className="text-sm font-medium text-ink/65 dark:text-white/65">
            {t["ev.participants"].replace(
              "{count}",
              formatCount(event.participantsCount, lang),
            )}
            {daysLabel(event) ? ` · ${daysLabel(event)}` : ""}
            {recurrenceLabel(event) ? ` · ${recurrenceLabel(event)}` : ""}
            {event.maxParticipants !== null &&
            event.participantsCount >= event.maxParticipants &&
            !event.joined
              ? ` · ${t["ev.full"]}`
              : ""}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {detailButton(event)}
            {claimButton(event) ?? joinButton(event)}
          </span>
        </div>
      </div>
    </li>
  );

  const eventCard = (event: CoinEvent) => {
    if (event.type === "invite_friends") return inviteCard(event);
    if (event.type === "checkin_days" || event.type === "streak_days")
      return dailyLoginCard(event);
    if (event.type === "fansart_contest" || event.template === "banner")
      return bannerCard(event);
    if (event.template === "row" || event.type === "read_chapters")
      return rowCard(event);
    return progressCard(event);
  };

  if (!authLoading && !user) {
    return <LoginPrompt next="/acara" title={t.gateEventTitle} description={t.gateEventBody} />;
  }

  const emptyLabel =
    tab === "ongoing" ? t["ev.emptyOngoing"] : t["ev.emptyUpcoming"];

  return (
    <div className="mx-auto w-full max-w-[760px] min-w-0 py-4 sm:py-8 lg:max-w-none">
      <UnderlineTabs
        variant="pill"
        idPrefix="event"
        label={t.navEvents}
        tabs={[
          {
            key: "ongoing",
            label: t["ev.tabOngoing"],
            icon: "M5 3l14 9-14 9V3z",
          },
          {
            key: "upcoming",
            label: t["ev.tabUpcoming"],
            icon: ICONS.calendar,
          },
        ]}
        active={tab}
        onChange={selectTab}
        trailing={
          <TabToolbarIcons
            pill
            filterLabel={t["ev.filter"]}
            searchLabel={t["ev.search"]}
            filterOpen={current.filterOpen}
            searchOpen={current.searchOpen}
            hasFilters={hasFilters}
            onToggleFilter={() =>
              updateTabState(tab, { filterOpen: !current.filterOpen })
            }
            onToggleSearch={() => {
              if (current.searchOpen) closeSearch();
              else updateTabState(tab, { searchOpen: true });
            }}
          />
        }
      />

      {current.searchOpen && (
        <div className="aks-panel-in relative mt-3">
          <input
            ref={searchInputRef}
            type="search"
            value={current.q}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t["ev.searchPlaceholder"]}
            aria-label={t["ev.search"]}
            className="aks-input mt-0 min-h-[44px] rounded-full pl-4 pr-12"
          />
          <button
            type="button"
            onClick={closeSearch}
            aria-label={t["ev.searchClose"]}
            className="aks-icon-btn absolute right-0.5 top-1/2 h-11 w-11 -translate-y-1/2"
          >
            <Icon d={ICONS.close} />
          </button>
        </div>
      )}
      {current.filterOpen && (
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
          <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-3">
            <div>
              <label htmlFor="event-filter-category" className={labelClass}>
                {t["ev.filterCategory"]}
              </label>
              <select
                id="event-filter-category"
                value={current.category}
                disabled={facets.categories.length === 0}
                onChange={(e) => onFilterChange({ category: e.target.value })}
                className={filterSelectClass}
              >
                <option value="">{t["ev.categoryAll"]}</option>
                {facets.categories.map((facet) => (
                  <option key={facet.value} value={facet.value}>
                    {`${humanizeKey(facet.value, lang)} (${formatCount(facet.count, lang)})`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="event-filter-genre" className={labelClass}>
                {t["ev.filterGenre"]}
              </label>
              <select
                id="event-filter-genre"
                value={current.genre}
                disabled={facets.genres.length === 0}
                onChange={(e) => onFilterChange({ genre: e.target.value })}
                className={filterSelectClass}
              >
                <option value="">{t["ev.genreAll"]}</option>
                {facets.genres.map((facet) => (
                  <option key={facet.value} value={facet.value}>
                    {`${humanizeKey(facet.value, lang)} (${formatCount(facet.count, lang)})`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      <TabPanel idPrefix="event" tabKey={tab} active={tab}>
        <div className="pt-4">
          {joinError && !detail && (
            <p
              role="alert"
              className="mb-4 text-sm font-medium text-danger dark:text-danger-bright"
            >
              {joinError}
            </p>
          )}
          {events === null ? (
            <div role="status" aria-label={t["ev.loading"]} aria-busy="true">
              <span className="sr-only">{t["ev.loading"]}</span>
              <div aria-hidden="true" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="aks-card overflow-hidden">
                    <div className="aks-skeleton aspect-[16/7] w-full" />
                    <div className="aks-card-pad flex min-h-0 flex-1 flex-col">
                      <div className="aks-skeleton h-5 w-1/2" />
                      <div className="aks-skeleton mt-2 h-4 w-2/3" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : loadError ? (
            <div className="aks-empty">
              <p className="aks-empty-title">{t["ev.loadError"]}</p>
              <button
                type="button"
                onClick={() => void load(tab, current)}
                className="aks-btn-secondary mt-4"
              >
                {t.retry}
              </button>
            </div>
          ) : events.length === 0 ? (
            isFiltered ? (
              <div className="aks-empty">
                <p className="aks-empty-title">{t["cn.eventsNoMatch"]}</p>
                <button
                  type="button"
                  onClick={() => {
                    if (searchTimerRef.current)
                      clearTimeout(searchTimerRef.current);
                    const next = updateTabState(tab, {
                      q: "",
                      category: "",
                      genre: "",
                    });
                    void load(tab, next, true);
                  }}
                  className="aks-btn-secondary mt-4"
                >
                  {t["ev.resetFilters"]}
                </button>
              </div>
            ) : (
              <div className="aks-empty">
                <p className="aks-empty-title">{emptyLabel}</p>
                <p className="aks-empty-sub">{t["ev.emptyHint"]}</p>
              </div>
            )
          ) : (
            <ul key={tab} aria-busy={refreshing} className={`aks-stagger grid gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3 ${refreshing ? "opacity-60" : ""}`}>
              {events.map((event) => eventCard(event))}
            </ul>
          )}
        </div>
      </TabPanel>

      {detail && (
        <ModalShell
          label={eventTitle(detail, lang)}
          onClose={() => setDetail(null)}
          closeOnBack
          panelClassName="max-w-3xl max-sm:h-[96dvh] max-sm:rounded-t-3xl"
        >
          <div className="-mx-5 -mt-5 overflow-hidden rounded-t-lg sm:-mx-6 sm:-mt-6 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:-mt-4">
            {banner(detail, true)}
          </div>
          <div className="mt-4 flex items-start justify-between gap-3">
            <h2 className="min-w-0 break-words font-reader text-[24px] font-bold leading-snug text-ink dark:text-white">
              {eventTitle(detail, lang)}
            </h2>
            <button
              type="button"
              onClick={() => setDetail(null)}
              aria-label={t["ev.closeDetail"]}
              className="aks-icon-btn -mr-2 shrink-0"
            >
              <Icon d={ICONS.close} />
            </button>
          </div>
          <div className="mt-3">{metaRow(detail)}</div>
          {eventDescription(detail, lang) && (
            <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-[1.65] text-ink/85 dark:text-white/85">
              {eventDescription(detail, lang)}
            </p>
          )}
          <dl className="mt-4 space-y-2 border-t border-ink/[0.08] pt-4 text-sm dark:border-white/10">
            <div className="flex items-center justify-between gap-3">
              <dt className="inline-flex items-center gap-1.5 font-medium text-ink/65 dark:text-white/65">
                <Icon d={ICONS.gift} />
                {t["cn.eventReward"].replace("{coins}", "").trim() ||
                  t["ev.claim"]}
              </dt>
              <dd className="font-bold tabular-nums text-ice-deep dark:text-ice-bright">
                {`${formatCount(detail.rewardCoins, lang)} ${t.coins}`}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="font-medium text-ink/65 dark:text-white/65">
                {t["ev.target"].replace("{target}", "")}
              </dt>
              <dd className="font-bold tabular-nums text-ink dark:text-white">
                {t["cn.eventProgress"]
                  .replace("{progress}", formatCount(detail.progress, lang))
                  .replace("{target}", formatCount(detail.target, lang))}
              </dd>
            </div>
          </dl>
          {detail.type !== "fansart_contest" && detail.target > 0 && (
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={detail.target}
              aria-valuenow={Math.min(detail.progress, detail.target)}
              aria-label={t["ev.progressLabel"]}
            >
              <div
                className="h-full rounded-full bg-ice aks-progress-fill"
                style={{
                  width: `${Math.min(100, Math.round((detail.progress / detail.target) * 100))}%`,
                }}
              />
            </div>
          )}

          {detail.type === "fansart_contest" && (
            <section aria-label={t["ev.rankingTitle"]} className="mt-5">
              <h3 className="aks-h3">{t["ev.rankingTitle"]}</h3>
              <div className="mt-1 h-[2px] w-14 rounded-full bg-ice" />
              {contestEntries === null ? (
                <p className="aks-meta mt-3">{t["ev.loading"]}</p>
              ) : contestEntries.length === 0 ? (
                <p className="aks-meta mt-3">{t["ev.rankingEmpty"]}</p>
              ) : (
                <>
                  <div className="mt-4 flex items-end justify-center gap-2.5">
                    {[contestEntries[1], contestEntries[0], contestEntries[2]]
                      .filter(Boolean)
                      .map((entry) => (
                        <div key={entry.postId} className="w-1/3 min-w-0 max-w-[180px] shrink-0 text-center">
                          <div
                            className={`relative overflow-hidden rounded-2xl border border-ink/10 bg-ice-soft dark:border-white/10 dark:bg-ice/10 ${
                              entry.rank === 1 ? "" : "mt-6"
                            }`}
                          >
                            {entry.imageUrl && !entry.imageLocked ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={resolveCoverUrl(entry.imageUrl) ?? entry.imageUrl}
                                alt={entry.novelTitle}
                                loading="lazy"
                                className="aspect-[2/3] w-full object-cover"
                              />
                            ) : (
                              <span className="flex aspect-[2/3] w-full items-center justify-center px-2 text-center text-xs font-bold text-ice-deep dark:text-ice-bright">
                                {entry.imageLocked ? "18+" : entry.novelTitle}
                              </span>
                            )}
                            <span
                              className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-extrabold ${
                                entry.rank === 1
                                  ? "bg-[#f5b301] text-[#3a2a00]"
                                  : entry.rank === 2
                                    ? "bg-[#d7dde3] text-[#33424f]"
                                    : "bg-[#c47b4a] text-white"
                              }`}
                            >
                              #{entry.rank}
                            </span>
                          </div>
                          <p className="mt-1.5 truncate text-sm font-bold text-ink dark:text-white">
                            {entry.authorName}
                          </p>
                          <p className="text-xs font-medium tabular-nums text-ink/60 dark:text-white/60">
                            {`${formatCount(entry.metricValue, lang)} ${metricLabel(detail.contestMetric)}`}
                          </p>
                        </div>
                      ))}
                  </div>
                  {contestEntries.length > 3 && (
                    <ul className="mt-3 space-y-2">
                      {contestEntries.slice(3, 10).map((entry) => (
                        <li
                          key={entry.postId}
                          className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-white px-3.5 py-2.5 shadow-[0_6px_18px_rgba(15,44,66,0.08)] dark:border-white/10 dark:bg-graphite dark:shadow-none"
                        >
                          <span className="w-7 shrink-0 text-center font-reader text-[20px] font-bold tabular-nums text-ink/30 dark:text-white/30">
                            {entry.rank}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-ink dark:text-white">
                              {entry.authorName}
                            </span>
                            <span className="block truncate text-xs text-ink/60 dark:text-white/60">
                              {entry.novelTitle}
                              {entry.winnerPaid ? ` · ${t["ev.winnerPaid"]}` : ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-sm font-bold tabular-nums text-ink dark:text-white">
                            {formatCount(entry.metricValue, lang)}
                            <span className="block text-xs font-medium text-ink/60 dark:text-white/60">
                              {metricLabel(detail.contestMetric)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}

          <section aria-label={t["ev.termsTitle"]} className="mt-6 border-t border-ink/[0.08] pt-5 dark:border-white/10">
            <h3 className="aks-h3">{t["ev.termsTitle"]}</h3>
            <div className="mt-1 h-[2px] w-14 rounded-full bg-ice" />
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-[1.7] text-ink/75 dark:text-white/75">
              {eventTerms(detail, lang) || t["ev.termsGeneral"]}
            </p>
          </section>

          <div aria-live="polite">
            {claimNotice && (
              <p className="mt-3 text-sm font-medium text-ice-deep dark:text-ice-bright">
                {claimNotice}
              </p>
            )}
            {claimError && (
              <p
                role="alert"
                className="mt-3 text-sm font-medium text-danger dark:text-danger-bright"
              >
                {claimError}
              </p>
            )}
            {joinError && (
              <p
                role="alert"
                className="mt-3 text-sm font-medium text-danger dark:text-danger-bright"
              >
                {joinError}
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {detail.claimed ? (
              <button type="button" disabled className="aks-btn-secondary">
                <Icon d={ICONS.check} />
                {t["ev.claimed"]}
              </button>
            ) : detail.type !== "fansart_contest" &&
              tab === "ongoing" &&
              detail.progress >= detail.target ? (
              <button
                type="button"
                disabled={claiming}
                onClick={() => void onClaim(detail)}
                className="aks-btn-secondary"
              >
                {claiming ? t["ev.claiming"] : t["ev.claim"]}
              </button>
            ) : null}
            {joinButton(detail)}
          </div>
        </ModalShell>
      )}
    </div>
  );
}
