"use client";

// /coins is coins only (buy, payout, order history). The retired
// events/streak/referral variant was deleted (audit 2026-12-24):
// EventsClient owns /acara; legacy ?section= links redirect there.
// Sticky tab bar under the top bar, section in the URL. Legacy
// /coins?section=events|streak|referral redirects to /acara.
// Payment provider is Midtrans Snap: when the order
// response carries snap_token + client_key we load Snap.js (sandbox
// vs production by `mode`) and call snap.pay, falling back to
// redirect_url; without backend keys the provider is sandbox and the
// page labels it clearly. No key is hardcoded here — client_key only
// ever comes from the API response.

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { withLocale } from "@/lib/locale";
import { useStudioHost } from "@/components/useStudioHost";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth";
import { useSlidingIndicator } from "@/components/SlidingIndicator";
import { formatCount, useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import { formatIdr } from "@/lib/apiShape";
import {
  createCoinOrder,
  fetchCoinPackages,
  fetchMyCoinOrders,
  syncCoinOrderStatus,
  type CoinOrder,
  type CoinOrderCreated,
  type CoinPackage,
} from "@/lib/coinsApi";
import { PayoutPanel } from "@/components/PayoutPanel";
import { fetchMyPayouts } from "@/lib/payoutApi";
import {
  ErrorBox,
  StatusBadge,
  ghostButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/MarketplaceUi";

type Tab = "buy" | "orders" | "payout";

const COIN_TABS: Tab[] = ["buy", "payout", "orders"];
/** Retired /acara-variant sections; legacy links redirect. */
const LEGACY_EVENT_SECTIONS = ["events", "streak", "referral"];

/* Flat stroke icons per section (same style as the Studio panel). */
const SECTION_ICONS: Record<Tab, ReactNode> = {
  // Beli Koin: coin
  buy: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v10M15 9.2c-.6-.8-1.7-1.2-3-1.2-1.7 0-3 .9-3 2s1.2 1.8 3 2 3 .9 3 2-1.3 2-3 2c-1.3 0-2.4-.4-3-1.2" />
    </>
  ),
  // Riwayat Order: receipt
  orders: (
    <path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21zM9 8h6M9 12h6" />
  ),
  // Penarikan: wallet with arrow out
  payout: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" />
      <path d="M16.5 14.5h.01" />
    </>
  ),
};

interface SnapCallbacks {
  onSuccess?: () => void;
  onPending?: () => void;
  onError?: () => void;
  onClose?: () => void;
}

declare global {
  interface Window {
    snap?: { pay: (token: string, callbacks: SnapCallbacks) => void };
  }
}

function formatDate(iso: string, lang: UiLanguage): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function coinStatusLabel(t: Dict, status: string): string {
  switch (status) {
    case "pending":
    case "unpaid":
    case "awaiting_payment":
      return t["cn.statusPending"];
    case "paid":
    case "success":
    case "settlement":
      return t["cn.statusPaid"];
    case "expired":
      return t["cn.statusExpired"];
    case "cancelled":
    case "canceled":
      return t["cn.statusCancelled"];
    case "failed":
    case "denied":
      return t["cn.statusFailed"];
    case "refunded":
    case "refund":
      return t["cn.statusRefunded"];
    case "invited":
    case "registered":
      return t["cn.statusInvited"];
    case "qualified":
      return t["cn.statusQualified"];
    case "rewarded":
      return t["cn.statusRewarded"];
    default:
      // Never render the raw status code to the reader.
      return t["cn.statusUnknown"];
  }
}

function statusTone(status: string): "green" | "ice" | "muted" | "navy" {
  if (status === "paid" || status === "rewarded" || status === "qualified")
    return "green";
  if (status === "pending" || status === "unpaid") return "ice";
  return "muted";
}

/**
 * Load Midtrans Snap.js for this order and open the payment popup.
 * Returns "unavailable" when the script cannot load, so the caller
 * can fall back to redirect_url. The client key comes from the API
 * response only.
 */
async function payWithSnap(
  order: CoinOrderCreated,
): Promise<"success" | "pending" | "closed" | "unavailable"> {
  const src =
    order.mode === "live"
      ? "https://app.midtrans.com/snap/snap.js"
      : "https://app.sandbox.midtrans.com/snap/snap.js";
  const loaded = await new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`,
    );
    if (existing && window.snap) {
      existing.dataset.clientKey = order.clientKey;
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.dataset.clientKey = order.clientKey;
    script.onload = () => resolve(Boolean(window.snap));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  if (!loaded || !window.snap) return "unavailable";
  return new Promise((resolve) => {
    window.snap?.pay(order.snapToken, {
      onSuccess: () => resolve("success"),
      onPending: () => resolve("pending"),
      onError: () => resolve("unavailable"),
      onClose: () => resolve("closed"),
    });
  });
}

function SectionSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-3 sm:grid-cols-2">
      <div className="aks-skeleton h-32" />
      <div className="aks-skeleton h-32" />
    </div>
  );
}

function EmptyNote({ text }: { text: string }) {
  return (
    <div className="aks-empty mt-5"><p className="aks-empty-sub mt-0">{text}</p></div>
  );
}

export function CoinsClient() {
  const TABS = COIN_TABS;
  const { t, lang } = useI18n();
  const basePath = withLocale("/coins", lang);
  const {
    user,
    loading: authLoading,
    balance,
    balanceSplit,
    setBalance,
    refreshBalance,
  } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [tab, setTab] = useState<Tab>("buy");
  const navButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Sliding pill/underline for the section tabs (2026-12-20).
  const slide = useSlidingIndicator(
    Math.max(0, TABS.indexOf(tab as (typeof TABS)[number])),
  );
  const selectSection = useCallback(
    (next: Tab) => {
      setTab(next);
      window.history.pushState(null, "", `${basePath}?section=${next}`);
    },
    [],
  );
  // Initial section from the URL + back/forward support. ?tab= is
  // accepted too, in case an old link used it.
  useEffect(() => {
    const apply = () => {
      const params = new URLSearchParams(window.location.search);
      const next = params.get("section") ?? params.get("tab");
      if (next && LEGACY_EVENT_SECTIONS.includes(next)) {
        router.replace(localizedHref(`/acara?section=${next}`));
        return;
      }
      if (next && (TABS as string[]).includes(next)) {
        setTab(next as Tab);
      }
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, localizedHref]);
  function onNavKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta =
      event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowLeft"
          ? -1
          : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = (index + delta + TABS.length) % TABS.length;
    navButtonRefs.current[next]?.focus();
    selectSection(TABS[next]);
  }

  const [packages, setPackages] = useState<CoinPackage[] | null>(null);
  // null = mode not known yet. The sandbox banner renders only
  // once the API has actually reported a sandbox/test mode, so a
  // live deployment never flashes "sandbox" while packages load.
  const [providerMode, setProviderMode] = useState<string | null>(null);
  const [packagesError, setPackagesError] = useState(false);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [buyError, setBuyError] = useState(false);
  const lastBuyRef = useRef<CoinPackage | null>(null);

  const [orders, setOrders] = useState<CoinOrder[] | null>(null);
  const [ordersError, setOrdersError] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [withdrawable, setWithdrawable] = useState<number | null>(null);
  const [held, setHeld] = useState<{ holding: number; review: number; frozen: boolean; nextMatureAt: string; holdDays: number } | null>(null);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchMyPayouts()
      .then((d) => { if (alive) { setWithdrawable(d.summary.availableCoins); setHeld({ holding: d.summary.holdingCoins, review: d.summary.pendingReviewCoins, frozen: d.summary.earnedFrozen, nextMatureAt: d.summary.nextMatureAt, holdDays: d.summary.settings.holdDays }); } })
      .catch(() => { if (alive) setWithdrawable(null); });
    return () => { alive = false; };
  }, [user]);

  const loadOrders = useCallback(async () => {
    try {
      setOrders(await fetchMyCoinOrders());
      setOrdersError(false);
    } catch {
      setOrdersError(true);
    }
  }, []);

  // Pull Midtrans status for pending orders through the backend
  // (webhook cannot reach localhost, so this is how coins land in
  // local dev). Best-effort: failures leave the order pending and
  // the manual button can retry.
  const syncPendingOrders = useCallback(
    async (list: CoinOrder[]) => {
      const pending = list
        .filter(
          (o) =>
            o.provider === "midtrans" &&
            (o.status === "pending" || o.status === "unpaid"),
        )
        .slice(0, 5);
      if (pending.length === 0) return;
      let changed = false;
      for (const order of pending) {
        try {
          const result = await syncCoinOrderStatus(order.id);
          if (result.status !== order.status) changed = true;
          if (result.granted) setBalance(result.balance);
        } catch {
          // Keep pending; manual check can retry.
        }
      }
      if (changed) {
        setOrders(await fetchMyCoinOrders().catch(() => list));
        void refreshBalance();
      }
    },
    [refreshBalance, setBalance],
  );

  async function onCheckStatus(order: CoinOrder) {
    setSyncingId(order.id);
    setSyncNotice(null);
    try {
      const result = await syncCoinOrderStatus(order.id);
      if (result.granted || result.status === "paid") {
        setBalance(result.balance);
        void refreshBalance();
      } else if (result.status === "pending" || result.status === "unpaid") {
        setSyncNotice(t["cn.statusStillPending"]);
      }
      setOrders((prev) =>
        (prev ?? []).map((o) =>
          o.id === order.id ? { ...o, status: result.status } : o,
        ),
      );
    } catch {
      setSyncNotice(t["cn.loadError"]);
    } finally {
      setSyncingId(null);
    }
  }

  const loadAll = useCallback(async () => {
    const [pkgs, ords] = await Promise.allSettled([
      fetchCoinPackages(),
      fetchMyCoinOrders(),
    ]);
    if (pkgs.status === "fulfilled") {
      setPackages(pkgs.value.packages);
      setProviderMode(
        pkgs.value.mode ||
          (pkgs.value.provider === "sandbox" ? "sandbox" : null),
      );
      setPackagesError(false);
    } else setPackagesError(true);
    if (ords.status === "fulfilled") {
      setOrders(ords.value);
      setOrdersError(false);
      void syncPendingOrders(ords.value);
    } else setOrdersError(true);
  }, [syncPendingOrders]);

  useEffect(() => {
    if (user) void loadAll();
  }, [user, loadAll]);

  async function onBuy(pkg: CoinPackage) {
    lastBuyRef.current = pkg;
    setBuyingId(pkg.id);
    setBuyError(false);
    try {
      const order = await createCoinOrder(pkg.id);
      if (order.mode) setProviderMode(order.mode);
      else if (order.provider === "sandbox") setProviderMode("sandbox");
      // Midtrans Snap popup when the API gives us token + client key.
      if (order.snapToken && order.clientKey) {
        const result = await payWithSnap(order);
        if (result === "success" || result === "pending") {
          await Promise.all([loadOrders(), refreshBalance()]);
          selectSection("orders");
          return;
        }
        if (result === "closed") {
          await loadOrders();
          selectSection("orders");
          return;
        }
        // "unavailable": fall through to redirect_url below.
      }
      if (order.redirectUrl) {
        window.location.href = order.redirectUrl;
        return;
      }
      if (order.instructions && order.orderId) {
        try {
          window.sessionStorage.setItem(
            `novelovia:coin-order-instructions:${order.orderId}`,
            order.instructions,
          );
        } catch {
          // Storage unavailable — checkout page still works without it.
        }
      }
      if (order.checkoutUrl.startsWith("/")) {
        router.push(order.checkoutUrl);
      } else if (order.checkoutUrl) {
        window.location.href = order.checkoutUrl;
      } else if (order.orderId) {
        router.push(localizedHref(`/coins/checkout/${encodeURIComponent(order.orderId)}`));
      } else {
        setBuyError(true);
      }
    } catch {
      setBuyError(true);
    } finally {
      setBuyingId(null);
    }
  }

  if (authLoading) {
    return (
      <div className="py-10" aria-busy="true">
        <p className="aks-kicker">{t.navCoins}</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="aks-skeleton h-36" />
          <div className="aks-skeleton h-36" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-md text-center">
        <p className="aks-section-title">{t["cn.loginRequired"]}</p>
        <p className="aks-empty-sub mx-auto">
          {t["cn.loginRequiredBody"]}
        </p>
        <Link
          href={`/login?next=${encodeURIComponent(basePath)}`}
          className={`mt-5 inline-block ${primaryButtonClass}`}
        >
          {t.login}
        </Link>
        <p className="aks-meta mt-5">
          {`${t.noAccount} `}
          <Link
            href={`/register?next=${encodeURIComponent(basePath)}`}
            className="aks-link"
          >
            {t.register}
          </Link>
        </p>
      </div>
    );
  }

  const allTabs: { key: Tab; label: string }[] = [
    { key: "buy", label: t["cn.tabBuy"] },
    { key: "orders", label: t["cn.tabOrders"] },
    { key: "payout", label: t["cn.tabPayout"] },
  ];
  const tabs = TABS.map((key) => allTabs.find((row) => row.key === key)!);

  return (
    <div className="pb-16">
      <div className="mt-10">
        <p className="aks-kicker">{t.navCoins}</p>
        <h1 className="aks-page-title mt-1">{t["cn.title"]}</h1>
      </div>

      <div className="relative mt-6 overflow-hidden rounded-[20px] bg-navy p-5 text-white shadow-card sm:p-6">
        <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-12 h-40 w-40 rounded-full bg-ice/40 blur-2xl" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-14 left-16 h-32 w-32 rounded-full bg-ice-bright/25 blur-2xl" />
        <div className="relative">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ice-bright">
            {t["cn.balance"]}
          </p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-[-0.01em]">
            {balance === null ? (
              <span aria-hidden="true" className="aks-skeleton inline-block h-9 w-24" />
            ) : (
              <>
                {`${formatCount(balance, lang)} `}
                <span className="text-base font-semibold text-ice-soft">{t.coins}</span>
              </>
            )}
          </p>
          <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ice-soft tabular-nums">
            {balanceSplit && (
              <>
                <span>{`${t["cn.balancePaid"]} `}<strong className="text-white">{formatCount(balanceSplit.paid, lang)}</strong></span>
                <span>{`${t["cn.balanceFree"]} `}<strong className="text-white">{formatCount(balanceSplit.free, lang)}</strong></span>
              </>
            )}
            {withdrawable !== null && (
              <span>{`${t["payout.available"]} `}<strong className="text-white">{formatCount(withdrawable, lang)}</strong></span>
            )}
          </p>
          {held && (held.holding > 0 || held.review > 0 || held.frozen) && (
            <p
              className="mt-2 text-[13px] leading-5 text-ice-soft tabular-nums"
              title={held.holding > 0 ? t["payout.holdingHint"].replace("{days}", String(held.holdDays)) : undefined}
            >
              <strong className="text-white">{`${t["cn.heldCoins"]} ${formatCount(held.holding + held.review, lang)}`}</strong>
              {held.holding > 0 && held.nextMatureAt && ` · ${t["payout.nextMature"].replace("{date}", formatDate(held.nextMatureAt, lang))}`}
              {held.review > 0 && ` · ${t["payout.heldReviewShort"]} ${formatCount(held.review, lang)}`}
              {held.frozen && ` · ${t["payout.heldFrozenShort"]}`}
            </p>
          )}
        </div>
      </div>

      {(providerMode === "sandbox" || providerMode === "test") && (
        <p
          role="note"
          className="mt-5 border-l-2 border-ice px-3.5 py-1 text-sm text-ink/70 dark:text-white/70"
        >
          {t["cn.sandboxBanner"]}
        </p>
      )}

      {/* Sticky section tabs: one row, scrollable on phones,
          pinned under the top bar. No second drawer. */}
      <div className="mt-5">
        <nav
          ref={slide.containerRef}
          aria-label={t["cn.panelLabel"]}
          role="tablist"
          className="relative flex gap-1 rounded-full border border-ink/10 bg-white p-1 shadow-card dark:border-white/10 dark:bg-graphite-surface sm:w-fit"
        >
            <span
              aria-hidden="true"
              className="aks-slide-indicator pointer-events-none absolute left-0 top-0 rounded-full bg-ice-calm"
              style={slide.indicatorStyle}
            />
          {tabs.map(({ key, label }, index) => {
            const isActive = tab === key;
            return (
              <button
                key={key}
                ref={(el) => {
                  navButtonRefs.current[index] = el;
                  slide.itemRef(index)(el);
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => selectSection(key)}
                onKeyDown={(event) => onNavKeyDown(event, index)}
                className={`relative z-10 flex min-h-[44px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice min-[480px]:gap-2 min-[480px]:px-5 min-[480px]:text-sm sm:flex-none ${
                  isActive
                    ? "font-bold text-white"
                    : "font-semibold text-ink/65 hover:text-ice-deep dark:text-white/65 dark:hover:text-ice-bright"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`hidden h-5 w-5 shrink-0 place-items-center min-[480px]:grid ${
                    isActive ? "text-white" : "text-ink/45 dark:text-white/45"
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-[18px] w-[18px]"
                  >
                    {SECTION_ICONS[key]}
                  </svg>
                </span>
                {label}
              </button>
            );
          })}
        </nav>
      </div>

      <div key={tab} className="aks-panel-in mt-6">

        {tab === "buy" && (
          <section aria-label={t["cn.packagesTitle"]}>
            <h2 className="aks-section-title">{t["cn.packagesTitle"]}</h2>
            {buyError && (
              <ErrorBox
                message={t["cn.buyError"]}
                onRetry={() => {
                  setBuyError(false);
                  if (lastBuyRef.current) void onBuy(lastBuyRef.current);
                }}
              />
            )}
            {packagesError ? (
              <ErrorBox message={t["cn.loadError"]} onRetry={() => void loadAll()} />
            ) : packages === null ? (
              <div className="mt-5">
                <SectionSkeleton />
              </div>
            ) : packages.length === 0 ? (
              <EmptyNote text={t["cn.packagesEmpty"]} />
            ) : (
              <>
              {/* Audit #6: one filled-blue action per screen. The
                  check-in card above owns it until today is checked
                  in; then the best-value package takes it. Every
                  other package is secondary (best value keeps its
                  badge + ice border so it still stands out). */}
              <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {packages.map((pkg) => {
                  const perCoin = (p: CoinPackage) =>
                    p.priceIdr / Math.max(1, p.coins + p.bonusCoins);
                  const bestValue =
                    packages.length > 1 &&
                    perCoin(pkg) === Math.min(...packages.map(perCoin));
                  return (
                  <li
                    key={pkg.id}
                    className={`flex flex-col rounded-2xl border bg-white p-4 shadow-card dark:bg-graphite-surface ${
                      bestValue
                        ? "border-2 border-ice-calm dark:border-ice"
                        : "border-ink/10 dark:border-white/10"
                    }`}
                  >
                    {bestValue && (
                      <span className="mb-2 w-fit rounded-full bg-ice-calm px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                        {t["cn.bestValue"]}
                      </span>
                    )}
                    <p className="aks-stat-num sm:text-[28px]">
                      {`${formatCount(pkg.coins, lang)} `}
                      <span className="text-sm font-semibold text-ink/60 dark:text-white/60">
                        {t.coins}
                      </span>
                    </p>
                    {pkg.bonusCoins > 0 && (
                      <p className="mt-1 text-sm font-semibold tabular-nums text-ice-deep dark:text-ice-bright">
                        {t["cn.bonus"].replace(
                          "{coins}",
                          formatCount(pkg.bonusCoins, lang),
                        )}
                      </p>
                    )}
                    <p className="mt-2 text-base font-semibold tabular-nums text-ink dark:text-white sm:text-lg">
                      {formatIdr(pkg.priceIdr, lang)}
                    </p>
                    <div className="mt-auto pt-3">
                      <button
                        type="button"
                        disabled={buyingId !== null}
                        onClick={() => void onBuy(pkg)}
                        className={`${
                          bestValue
                            ? primaryButtonClass
                            : secondaryButtonClass
                        } w-full !rounded-full`}
                      >
                        {buyingId === pkg.id ? t.submitting : t["cn.buy"]}
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
              </>
            )}
          </section>
        )}

        {tab === "payout" && (
          <section aria-label={t["payout.title"]}>
            <PayoutPanel />
          </section>
        )}

        {tab === "orders" && (
          <section aria-label={t["cn.ordersTitle"]}>
            <h2 className="aks-section-title">{t["cn.ordersTitle"]}</h2>
            {syncNotice && (
              <p role="status" className="mt-3 text-sm font-semibold text-ink/70 dark:text-white/70">
                {syncNotice}
              </p>
            )}
            {ordersError ? (
              <ErrorBox message={t["cn.loadError"]} onRetry={() => void loadAll()} />
            ) : orders === null ? (
              <div className="mt-5">
                <SectionSkeleton />
              </div>
            ) : orders.length === 0 ? (
              <EmptyNote text={t["cn.ordersEmpty"]} />
            ) : (
              <ul className="mt-5 divide-y divide-ink/10 dark:divide-white/10">
                {orders.map((order) => {
                  const paid = order.status === "paid" || order.status === "success" || order.status === "settlement";
                  return (
                  <li key={order.id} className="flex items-center gap-3 py-3.5">
                    <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${paid ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" : "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright"}`}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">{paid ? <path d="M20 6 9 17l-5-5" /> : order.status === "pending" || order.status === "unpaid" ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> : <path d="M6 6l12 12M18 6 6 18" />}</svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink dark:text-white">
                        {`${t["cn.tabBuy"]} ${formatCount(order.coins, lang)} ${t.coins}`}
                      </span>
                      <span className="block truncate text-xs text-ink/55 dark:text-white/55">
                        {`${formatDate(order.createdAt, lang)} · ${formatIdr(order.priceIdr, lang)} · ${coinStatusLabel(t, order.status)}`}
                      </span>
                      <span className="block truncate text-xs text-ink/40 dark:text-white/40">
                        {`${t["cn.orderId"].replace("{id}", order.id)}${order.provider ? ` · ${order.provider === "midtrans" ? "Midtrans" : order.provider === "sandbox" ? "Sandbox" : order.provider}` : ""}`}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5">
                      <strong className={`text-sm tabular-nums ${paid ? "text-ice-deep dark:text-ice-bright" : "text-ink/50 dark:text-white/50"}`}>
                        {paid ? `+${formatCount(order.coins, lang)}` : formatCount(order.coins, lang)}
                      </strong>
                      {(order.status === "pending" || order.status === "unpaid") && (
                        <span className="flex flex-wrap justify-end gap-1.5">
                          {order.provider === "midtrans" && (
                            <button type="button" disabled={syncingId === order.id} onClick={() => void onCheckStatus(order)} className={`${ghostButtonClass} aks-btn-sm !rounded-full`}>
                              {syncingId === order.id ? t["cn.checkingStatus"] : t["cn.checkStatus"]}
                            </button>
                          )}
                          <Link href={`/coins/checkout/${encodeURIComponent(order.id)}`} className={`${secondaryButtonClass} aks-btn-sm !rounded-full`}>
                            {t["cn.continuePay"]}
                          </Link>
                        </span>
                      )}
                    </span>
                  </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
