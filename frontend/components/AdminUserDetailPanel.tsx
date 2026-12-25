"use client";

// Admin user detail panel (Maulana 2026-12-15): device/network
// signals, related accounts, login sessions, flags, balance, works.
// Raw IP / user-agent / device fingerprint are stored encrypted
// (000057) and shown to staff here; pre-000057 rows are hash-only
// and labelled as such.

import { useEffect, useState } from "react";
import { ModalShell } from "@/components/ModalShell";
import {
  AdminShowMore,
  AdminTableWrap,
  ClassificationBadge,
  adminErrorMessage,
  capabilityLabel,
  useVisibleCount,
} from "@/components/AdminUi";
import { ErrorBox, StatusBadge } from "@/components/MarketplaceUi";
import { DeviceDetailLines } from "@/components/AbuseFlagExplain";
import {
  adminGetUserDetail,
  adminSetUserFullName,
  type AdminUser,
  type AdminUserDetail,
} from "@/lib/api";
import { FULL_NAME_MAX, fullNameProblem } from "@/lib/registerFlow";
import { humanizeKey } from "@/lib/apiShape";
import { signalTypeLabel } from "@/lib/abuseFlagExplain";
import { useI18n, type UiLanguage } from "@/lib/i18n";

function formatDateTime(iso: string | null, lang: UiLanguage): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function SectionTitle({ children }: { children: string }) {
  return <h3 className="aks-h3 mt-7">{children}</h3>;
}

export function AdminUserDetailPanel({
  target,
  onClose,
}: {
  target: AdminUser;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Bounded lists: a farmed/multi-account user can carry hundreds
  // of signals/sessions/flags — never render them all at once in
  // this panel (re-audit HP: console pages/panels very long).
  // Locked full name (Creator payout holder): admin-only edit.
  const [fullNameInput, setFullNameInput] = useState("");
  const [fullNameSaving, setFullNameSaving] = useState(false);
  const [fullNameNotice, setFullNameNotice] = useState<string | null>(null);
  const [fullNameError, setFullNameError] = useState<string | null>(null);
  const signalPages = useVisibleCount(15);
  const relatedPages = useVisibleCount(15);
  const sessionPages = useVisibleCount(20);
  const flagPages = useVisibleCount(15);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError(null);
    adminGetUserDetail(target.id)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((err) => {
        if (!cancelled) setError(adminErrorMessage(t, err));
      });
    return () => {
      cancelled = true;
    };
    // t identity is stable per language; reloadKey forces a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id, reloadKey]);

  useEffect(() => {
    if (detail) {
      setFullNameInput(detail.fullName ?? target.fullName ?? "");
      setFullNameNotice(null);
      setFullNameError(null);
    }
    // Seed once per loaded user, not on every detail mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id]);

  async function saveFullName() {
    const problem = fullNameProblem(fullNameInput);
    if (problem) {
      setFullNameNotice(null);
      setFullNameError(t[problem]);
      return;
    }
    setFullNameSaving(true);
    setFullNameNotice(null);
    setFullNameError(null);
    try {
      const updated = await adminSetUserFullName(target.id, fullNameInput);
      setDetail((prev) =>
        prev ? { ...prev, fullName: updated.fullName } : prev,
      );
      setFullNameInput(updated.fullName ?? fullNameInput.trim());
      setFullNameNotice(t.admFullNameSaved);
    } catch (err) {
      setFullNameError(adminErrorMessage(t, err));
    } finally {
      setFullNameSaving(false);
    }
  }

  const signalLabel = (type: string): string => {
    switch (type) {
      case "ip":
        return t.admSignalIp;
      case "device":
        return t.admSignalDevice;
      case "user_agent":
        return t.admSignalUserAgent;
      case "pen_name":
        return t.admSignalPenName;
      case "payout_destination":
        return t.admSignalPayout;
      case "payment_account":
        return t.admSignalPayment;
      default:
        // ip_ua / email_alias etc: human Indonesian, not "Ip ua".
        return signalTypeLabel(type, lang);
    }
  };

  const statusLabel = !detail
    ? "—"
    : detail.deletedAt
      ? t.admDetailDeleted
      : detail.suspended
        ? t.admDetailSuspended
        : t.admDetailActive;

  return (
    <ModalShell
      label={`${t.admUserDetailTitle}: ${target.displayName}`}
      onClose={onClose}
      panelClassName="max-w-3xl"
    >
      <div className="max-h-[86dvh] overflow-y-auto p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="aks-meta">{t.admUserDetailTitle}</p>
            <h2 className="aks-section-title mt-1 truncate">
              {target.displayName}
            </h2>
            <p className="aks-meta mt-1 truncate">{target.email}</p>
            <p className="aks-id mt-0.5 truncate">{target.id}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="aks-btn-secondary aks-btn-sm shrink-0"
          >
            {t.admDetailClose}
          </button>
        </div>

        {!detail && !error && (
          <div className="mt-6 flex flex-col gap-2" aria-busy="true">
            <div className="aks-skeleton h-12" />
            <div className="aks-skeleton h-12" />
            <div className="aks-skeleton h-12" />
          </div>
        )}
        {error && (
          <ErrorBox
            message={`${t.admDetailLoadError} ${error}`}
            onRetry={() => setReloadKey((k) => k + 1)}
          />
        )}

        {detail && (
          <>
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-ink/10 pt-5 dark:border-white/10 lg:grid-cols-4">
              <div>
                <dt className="aks-stat-label">{t.admDetailStatus}</dt>
                <dd className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <ClassificationBadge classification={detail.classification} />
                  <StatusBadge
                    label={statusLabel}
                    tone={detail.suspended || detail.deletedAt ? "muted" : "green"}
                  />
                </dd>
                {detail.capabilities.length > 0 && (
                  <dd className="mt-1.5 flex flex-wrap gap-1">
                    {detail.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                      >
                        {capabilityLabel(t, cap)}
                      </span>
                    ))}
                  </dd>
                )}
                <dd className="aks-meta mt-1">
                  {detail.emailVerified
                    ? t.admDetailEmailVerified
                    : t.admDetailEmailUnverified}
                  {detail.suspendReason ? ` · ${detail.suspendReason}` : ""}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.admDetailCoins}</dt>
                <dd className="aks-stat-num mt-1 tabular-nums">
                  {detail.coinBalance.toLocaleString(
                    lang === "id" ? "id-ID" : "en-US",
                  )}
                </dd>
                <dd className="aks-meta mt-1 tabular-nums">
                  {t.admDetailCoinsPaidFree
                    .replace("{paid}", String(detail.paidBalance))
                    .replace("{free}", String(detail.freeBalance))}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.admDetailWorks}</dt>
                <dd className="aks-meta mt-1.5 tabular-nums">
                  {t.admDetailWorksValue
                    .replace("{novels}", String(detail.novelsCount))
                    .replace("{published}", String(detail.publishedChaptersCount))
                    .replace("{chapters}", String(detail.chaptersCount))}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">{t.adminJoined}</dt>
                <dd className="aks-meta mt-1.5 tabular-nums">
                  {formatDateTime(detail.createdAt, lang)}
                </dd>
              </div>
            </dl>

            <SectionTitle>{t.admFullName}</SectionTitle>
            <p className="aks-meta mt-1.5 max-w-2xl leading-5">
              {t.admFullNameHint}
            </p>
            <div className="mt-3 flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <label htmlFor="adm-full-name" className="aks-label">
                  {t.admFullName}
                </label>
                <input
                  id="adm-full-name"
                  className="aks-input"
                  maxLength={FULL_NAME_MAX}
                  value={fullNameInput}
                  onChange={(e) => {
                    setFullNameInput(e.target.value);
                    setFullNameNotice(null);
                    setFullNameError(null);
                  }}
                  aria-invalid={Boolean(fullNameError)}
                  aria-describedby={
                    fullNameError ? "adm-full-name-error" : undefined
                  }
                />
                {fullNameError && (
                  <p
                    id="adm-full-name-error"
                    role="alert"
                    className="mt-1.5 text-sm font-medium text-danger dark:text-danger-bright"
                  >
                    {fullNameError}
                  </p>
                )}
                {fullNameNotice && (
                  <p
                    role="status"
                    className="mt-1.5 text-sm font-medium text-success dark:text-success-bright"
                  >
                    {fullNameNotice}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={
                  fullNameSaving ||
                  fullNameInput.trim() ===
                    (detail.fullName ?? target.fullName ?? "")
                }
                onClick={() => void saveFullName()}
                className="aks-btn-primary mt-6 disabled:opacity-50"
              >
                {fullNameSaving ? t.submitting : t.admFullNameSave}
              </button>
            </div>

            <SectionTitle>{t.admDetailSignals}</SectionTitle>
            <p className="aks-meta mt-1.5 max-w-2xl leading-5">
              {t.admDetailPrivacyNote}
            </p>
            {detail.deviceDetail && (
              <div className="mt-3">
                <DeviceDetailLines detail={detail.deviceDetail} />
              </div>
            )}
            {detail.signals.length === 0 ? (
              <div className="aks-empty mt-3">
                <p className="aks-empty-title">{t.admDetailNoSignals}</p>
              </div>
            ) : (
              <div className="aks-card mt-3 min-w-0">
                <AdminTableWrap>
                <table className="aks-table aks-admin-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.admDetailSignals}</th>
                      <th scope="col">{t.admSignalHash}</th>
                      <th scope="col">{t.admSignalFirstSeen}</th>
                      <th scope="col">{t.admSignalLastSeen}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.signals.slice(0, signalPages.visible).map((sig) => (
                      <tr key={`${sig.type}-${sig.hashPrefix}`}>
                        <td>
                          <p className="font-semibold text-ink dark:text-white">
                            {signalLabel(sig.type)}
                          </p>
                          {(sig.rawValue || sig.device) && (
                            <p className="aks-meta mt-0.5 break-all">
                              {[sig.device, sig.browser, sig.rawValue].filter(Boolean).join(" · ")}
                            </p>
                          )}
                          <p className="aks-meta mt-0.5">
                            {t.admSignalSeen.replace(
                              "{count}",
                              String(sig.seenCount),
                            )}
                            {sig.sharedUsers > 0 &&
                              ` · ${t.admSignalShared.replace("{count}", String(sig.sharedUsers))}`}
                            {sig.country &&
                              ` · ${t.admSignalCountry.replace("{country}", sig.country)}`}
                            {sig.vpnSuspected && ` · ${t.admSignalVpn}`}
                            {sig.adblockSuspected &&
                              ` · ${t.admSignalAdblock}`}
                          </p>
                        </td>
                        <td data-label={t.admSignalHash}>
                          <span className="aks-id">{sig.hashPrefix}…</span>
                        </td>
                        <td
                          className="tabular-nums text-ink/70 dark:text-white/70"
                          data-label={t.admSignalFirstSeen}
                        >
                          {formatDateTime(sig.firstSeenAt, lang)}
                        </td>
                        <td
                          className="tabular-nums text-ink/70 dark:text-white/70"
                          data-label={t.admSignalLastSeen}
                        >
                          {formatDateTime(sig.lastSeenAt, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </AdminTableWrap>
                <div className="px-3 pb-3">
                  <AdminShowMore
                    total={detail.signals.length}
                    visible={signalPages.visible}
                    onShowMore={signalPages.showMore}
                  />
                </div>
              </div>
            )}

            <SectionTitle>{t.admDetailRelated}</SectionTitle>
            {detail.relatedAccounts.length === 0 ? (
              <div className="aks-empty mt-3">
                <p className="aks-empty-title">{t.admDetailNoRelated}</p>
              </div>
            ) : (
              <>
              <ul className="mt-3 divide-y divide-ink/10 border-y border-ink/10 dark:divide-white/10 dark:border-white/10">
                {detail.relatedAccounts.slice(0, relatedPages.visible).map((rel) => (
                  <li
                    key={rel.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-ink dark:text-white">
                        {rel.displayName}
                      </p>
                      <p className="aks-meta truncate">{rel.email}</p>
                    </div>
                    <ClassificationBadge classification={rel.classification} />
                    {rel.suspended && (
                      <StatusBadge label={t.admDetailSuspended} tone="muted" />
                    )}
                    <p className="aks-meta w-full tabular-nums">
                      {`${t.admDetailSharedVia.replace("{via}", rel.sharedVia.map(signalLabel).join(", "))} · ${formatDateTime(rel.lastSharedAt, lang)}`}
                    </p>
                  </li>
                ))}
              </ul>
              <AdminShowMore
                total={detail.relatedAccounts.length}
                visible={relatedPages.visible}
                onShowMore={relatedPages.showMore}
              />
              </>
            )}

            <SectionTitle>{t.admDetailSessions}</SectionTitle>
            <p className="aks-meta mt-1.5 max-w-2xl leading-5">
              {t.admDetailSessionsNote}
            </p>
            <p className="aks-meta mt-2 tabular-nums">
              {t.admDetailActiveSessions.replace(
                "{count}",
                String(detail.activeSessions),
              )}
              {detail.lastSessionAt &&
                ` · ${t.admDetailLastSession.replace("{date}", formatDateTime(detail.lastSessionAt, lang))}`}
            </p>
            {detail.sessions.length === 0 ? (
              <div className="aks-empty mt-3">
                <p className="aks-empty-title">{t.admDetailNoSessions}</p>
              </div>
            ) : (
              <>
              <ul className="mt-3 divide-y divide-ink/10 border-y border-ink/10 dark:divide-white/10 dark:border-white/10">
                {detail.sessions.slice(0, sessionPages.visible).map((ses, i) => (
                  <li
                    key={`${ses.createdAt}-${i}`}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
                  >
                    <span className="tabular-nums text-ink/80 dark:text-white/80">
                      {formatDateTime(ses.createdAt, lang)}
                    </span>
                    <StatusBadge
                      label={
                        ses.active
                          ? t.admSessionActive
                          : ses.revokedAt
                            ? t.admSessionRevoked
                            : t.admSessionExpired
                      }
                      tone={ses.active ? "green" : "muted"}
                    />
                    {ses.revokedReason && (
                      <span className="aks-meta">{ses.revokedReason}</span>
                    )}
                  </li>
                ))}
              </ul>
              <AdminShowMore
                total={detail.sessions.length}
                visible={sessionPages.visible}
                onShowMore={sessionPages.showMore}
              />
              </>
            )}

            <SectionTitle>{t.admDetailFlags}</SectionTitle>
            {detail.flags.length === 0 ? (
              <div className="aks-empty mt-3">
                <p className="aks-empty-title">{t.admDetailNoFlags}</p>
              </div>
            ) : (
              <>
              <ul className="mt-3 divide-y divide-ink/10 border-y border-ink/10 dark:divide-white/10 dark:border-white/10">
                {detail.flags.slice(0, flagPages.visible).map((flag) => (
                  <li
                    key={flag.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
                  >
                    <span className="font-semibold text-ink dark:text-white">
                      {`${flag.reason} `}
                    </span>
                    <span className="aks-meta tabular-nums">
                      {`${t.admFlagRisk.replace("{score}", String(flag.riskScore))} `}
                    </span>
                    <StatusBadge
                      label={humanizeKey(flag.status, lang)}
                      tone={flag.status === "open" ? "red" : "muted"}
                    />
                    <span className="aks-meta tabular-nums">
                      {formatDateTime(flag.createdAt, lang)}
                    </span>
                  </li>
                ))}
              </ul>
              <AdminShowMore
                total={detail.flags.length}
                visible={flagPages.visible}
                onShowMore={flagPages.showMore}
              />
              </>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
}
