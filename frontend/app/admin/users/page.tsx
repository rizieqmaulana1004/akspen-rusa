"use client";

import { useConfirm } from "@/components/ConfirmDialog";
import { AdminUserDetailPanel } from "@/components/AdminUserDetailPanel";

// Admin: users & roles + dangerous actions (add/delete user,
// partner, coin adjustment, suspension). Open to admin + super_admin
// (dynamic dashboard); changing roles stays super-admin only in the
// UI and the API enforces the matrix regardless. Every dangerous
// action is confirmed first; your own row and super-admin rows offer
// no delete/suspend/adjust controls.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AdminGuard,
  AdminSheet,
  AdminShell,
  AdminShowMore,
  AdminTableWrap,
  AdminToolbar,
  ClassificationBadge,
  adminErrorMessage,
  useVisibleCount,
  capabilityLabel,
  classificationLabel,
} from "@/components/AdminUi";
import { ErrorBox, StatusBadge, SuccessBox, inputClass, labelClass, primaryButtonClass } from "@/components/MarketplaceUi";
import {
  adminListUsers,
  adminSetUserPartner,
  adminSetUserRole,
  type AdminUser,
  type Role,
} from "@/lib/api";
import {
  adminAdjustCoins,
  adminSuspendUser,
  adminUnsuspendUser,
} from "@/lib/platformApi";
import { adminCreateUser, adminDeleteUser } from "@/lib/adminConsoleApi";
import { useAuth } from "@/lib/auth";
import { useI18n, type UiLanguage } from "@/lib/i18n";

type AssignableRole = Extract<Role, "reader" | "author" | "admin">;
const ASSIGNABLE_ROLES: AssignableRole[] = ["reader", "author", "admin"];

function formatDate(iso: string, lang: UiLanguage): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    dateStyle: "medium",
  }).format(d);
}

// Icon-only row actions (Maulana 2026-12-15): save table space,
// tooltip (title) + aria-label keep each action clear, destructive
// confirmations unchanged.
function ActionIcon({ d, extra }: { d: string; extra?: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
      {extra ? <path d={extra} /> : null}
    </svg>
  );
}

const ICONS = {
  // eye
  detail: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z",
  detailDot: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  // coins
  coins: "M12 3v18M8 7c0-1.7 1.8-3 4-3s4 1.3 4 3-1.8 3-4 3-4 1.3-4 3 1.8 3 4 3 4-1.3 4-3",
  // ban
  ban: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  banLine: "M5.6 5.6l12.8 12.8",
  // check circle (unsuspend / partner granted)
  check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  checkMark: "m8.5 12.5 2.5 2.5 5-5",
  // handshake-ish: two people (partner)
  partner: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  partnerPlus: "M19 8v6M16 11h6",
  partnerMinus: "M16 11h6",
  // trash
  trash: "M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
  trashLines: "M10 11v6M14 11v6",
};

function UsersAdmin() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const isOwner = me?.role === "super_admin";
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const userPages = useVisibleCount(25);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const requestSeq = useRef(0);
  // Owner-only dangerous actions (separated below the table).
  const [adjustUserId, setAdjustUserId] = useState("");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const adjustKeyRef = useRef<string | null>(null);
  const [suspendUserId, setSuspendUserId] = useState("");
  const [suspendReason, setSuspendReason] = useState("");
  const [dangerBusy, setDangerBusy] = useState<string | null>(null);
  // Add-user form (admin + super_admin).
  const [newUser, setNewUser] = useState({
    displayName: "",
    email: "",
    password: "",
    role: "reader" as "reader" | "author",
  });
  const [creating, setCreating] = useState(false);
  const [detailUser, setDetailUser] = useState<AdminUser | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  // Danger-zone forms in a sheet (row action or toolbar), never
  // stacked under the list.
  const [dangerOpen, setDangerOpen] = useState<"adjust" | "suspend" | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const load = useCallback(
    async (q: string) => {
      const seq = ++requestSeq.current;
      setLoading(true);
      setLoadError(null);
      try {
        const result = await adminListUsers(q);
        if (seq !== requestSeq.current) return; // stale response
        setUsers(result);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setLoadError(adminErrorMessage(t, err));
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [t],
  );

  // Debounced search-as-you-type (also covers the initial load).
  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 350);
    return () => window.clearTimeout(timer);
  }, [query, load]);

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void load(query);
  }

  async function changeRole(target: AdminUser, role: AssignableRole) {
    if (role === target.storedRole) return;
    const confirmed = await confirm(
      t.adminConfirmRoleChange
        .replace("{name}", target.displayName)
        .replace("{role}", classificationLabel(t, role === "author" ? "creator" : role)),
    );
    if (!confirmed) return; // controlled select snaps back to target.storedRole
    setBusyId(target.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await adminSetUserRole(target.id, role);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setNotice(
        t.adminRoleUpdated
          .replace("{name}", updated.displayName)
          .replace("{role}", classificationLabel(t, updated.classification)),
      );
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  async function togglePartner(target: AdminUser) {
    const granted = !target.capabilities.includes("partner");
    const confirmed = await confirm(
      (granted ? t.admConfirmPartnerGrant : t.admConfirmPartnerRevoke).replace(
        "{name}",
        target.displayName,
      ),
    );
    if (!confirmed) return;
    setBusyId(target.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await adminSetUserPartner(target.id, granted);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setNotice(t.adminPartnerUpdated.replace("{name}", updated.displayName));
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateUser(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setActionError(null);
    setSheetError(null);
    setNotice(null);
    try {
      await adminCreateUser({
        email: newUser.email.trim(),
        password: newUser.password,
        display_name: newUser.displayName.trim(),
        role: newUser.role,
      });
      setNewUser({ displayName: "", email: "", password: "", role: "reader" });
      setCreateOpen(false);
      setNotice(`${t["admx.userAdded"]} ${newUser.displayName.trim() || newUser.email.trim()}`);
      await load(query);
    } catch (err) {
      setSheetError(adminErrorMessage(t, err));
    } finally {
      setCreating(false);
    }
  }

  async function onDeleteUser(target: AdminUser) {
    const confirmed = await confirm(
      t["admx.userConfirmDelete"]
        .replace("{name}", target.displayName)
        .replace("{email}", target.email),
      { destructive: true },
    );
    if (!confirmed) return;
    setBusyId(target.id);
    setActionError(null);
    setNotice(null);
    try {
      await adminDeleteUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setNotice(`${t["admx.userDeleted"]} ${target.displayName}`);
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  /** Prefill a danger-zone sheet from a table row and open it. */
  function prefillDanger(kind: "adjust" | "suspend", target: AdminUser) {
    if (kind === "adjust") setAdjustUserId(target.id);
    else setSuspendUserId(target.id);
    setSheetError(null);
    setDangerOpen(kind);
  }

  const adjustAmountValue = Number(adjustAmount);
  const adjustValid =
    adjustUserId.trim() !== "" &&
    adjustUserId.trim() !== me?.id &&
    adjustAmount.trim() !== "" &&
    Number.isInteger(adjustAmountValue) &&
    adjustAmountValue !== 0 &&
    Math.abs(adjustAmountValue) <= 10000 &&
    adjustReason.trim() !== "";
  const suspendValid =
    suspendUserId.trim() !== "" &&
    suspendUserId.trim() !== me?.id &&
    suspendReason.trim().length >= 3;
  const unsuspendValid =
    suspendUserId.trim() !== "" && suspendUserId.trim() !== me?.id;

  async function onAdjustSubmit(e: FormEvent) {
    e.preventDefault();
    if (!adjustValid) return;
    const userId = adjustUserId.trim();
    const confirmed = await confirm(
      t.admConfirmAdjust
        .replace("{userId}", userId)
        .replace("{amount}", String(adjustAmountValue)),
    );
    if (!confirmed) return;
    // One idempotency key per deliberate adjustment: a retry after a
    // network failure replays instead of double-granting.
    adjustKeyRef.current ??=
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `adj-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setDangerBusy("adjust");
    setActionError(null);
    setSheetError(null);
    setNotice(null);
    try {
      const result = await adminAdjustCoins({
        userId,
        amount: adjustAmountValue,
        reason: adjustReason.trim(),
        idempotencyKey: adjustKeyRef.current,
      });
      adjustKeyRef.current = null;
      setAdjustAmount("");
      setAdjustReason("");
      setDangerOpen(null);
      setNotice(t.admAdjustDone.replace("{balance}", String(result.balance)));
    } catch (err) {
      setSheetError(adminErrorMessage(t, err));
    } finally {
      setDangerBusy(null);
    }
  }

  async function onSuspend(suspend: boolean) {
    if (suspend ? !suspendValid : !unsuspendValid) return;
    const userId = suspendUserId.trim();
    const confirmed = await confirm(
      (suspend ? t.admConfirmSuspend : t.admConfirmUnsuspend).replace(
        "{userId}",
        userId,
      ),
    );
    if (!confirmed) return;
    setDangerBusy(suspend ? "suspend" : "unsuspend");
    setActionError(null);
    setSheetError(null);
    setNotice(null);
    try {
      if (suspend) {
        await adminSuspendUser(userId, suspendReason.trim());
        setSuspendReason("");
      } else {
        await adminUnsuspendUser(userId);
      }
      setDangerOpen(null);
      setNotice(
        `${suspend ? t.admSuspendSubmit : t.admUnsuspendSubmit}: ${t.admActionDone}`,
      );
      await load(query);
    } catch (err) {
      setSheetError(adminErrorMessage(t, err));
    } finally {
      setDangerBusy(null);
    }
  }

  return (
    <AdminShell
      active="users"
      title={t.adminUsersTitle}
      subtitle={t.adminUsersSubtitle}
    >

      <AdminSheet
        open={createOpen}
        title={t["admx.userNew"]}
        onClose={() => setCreateOpen(false)}
      >
      <form onSubmit={onCreateUser} className="grid gap-4">
        {sheetError && <ErrorBox message={sheetError} />}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelClass} htmlFor="user-new-name">
              {t.displayName}
            </label>
            <input
              id="user-new-name"
              className={inputClass}
              value={newUser.displayName}
              required
              autoComplete="off"
              onChange={(e) =>
                setNewUser((prev) => ({ ...prev, displayName: e.target.value }))
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="user-new-email">
              {t.email}
            </label>
            <input
              id="user-new-email"
              type="email"
              className={inputClass}
              value={newUser.email}
              required
              autoComplete="off"
              onChange={(e) =>
                setNewUser((prev) => ({ ...prev, email: e.target.value }))
              }
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="user-new-password">
              {t.password}
            </label>
            <input
              id="user-new-password"
              type="password"
              className={inputClass}
              value={newUser.password}
              required
              autoComplete="new-password"
              onChange={(e) =>
                setNewUser((prev) => ({ ...prev, password: e.target.value }))
              }
            />
            <p className="aks-meta mt-1">
              {t["admx.userPasswordHint"]}
            </p>
          </div>
          <div>
            <label className={labelClass} htmlFor="user-new-role">
              {t["admx.userRole"]}
            </label>
            <select
              id="user-new-role"
              className={inputClass}
              value={newUser.role}
              onChange={(e) =>
                setNewUser((prev) => ({
                  ...prev,
                  role: e.target.value as "reader" | "author",
                }))
              }
            >
              <option value="reader">{t.admClassReader}</option>
              <option value="author">{t.admClassCreator}</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={creating} className={primaryButtonClass}>
            {creating ? t.submitting : t["admx.userAdd"]}
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            className="aks-btn-secondary"
          >
            {t.cancel}
          </button>
        </div>
      </form>
      </AdminSheet>

      <AdminToolbar>
      <form onSubmit={onSearchSubmit} className="flex min-w-[220px] flex-1 flex-wrap items-end gap-3" role="search">
        <label className="min-w-[220px] flex-1">
          <span className="sr-only">{t.adminSearchUsers}</span>
          <input
            className={`${inputClass} mt-0`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.adminSearchUsers}
          />
        </label>
        <button type="submit" className="aks-btn-secondary">
          {t.adminSearch}
        </button>
      </form>
      <button
        type="button"
        onClick={() => { setSheetError(null); setCreateOpen(true); }}
        className={primaryButtonClass}
      >
        {t["admx.userNew"]}
      </button>
      <button
        type="button"
        onClick={() => { setSheetError(null); setDangerOpen("adjust"); }}
        className="aks-btn-secondary"
      >
        {t.admAdjustCoins}
      </button>
      <button
        type="button"
        onClick={() => { setSheetError(null); setDangerOpen("suspend"); }}
        className="aks-btn-secondary"
      >
        {t.admSuspend}
      </button>
        {(notice || actionError) && (
          <div className="w-full">
            {notice && <SuccessBox message={notice} />}
            {actionError && <ErrorBox message={actionError} />}
          </div>
        )}
      </AdminToolbar>

      {loading && (
        <div className="mt-6 flex flex-col gap-2" aria-busy="true">
          <div className="aks-skeleton h-12" />
          <div className="aks-skeleton h-12" />
          <div className="aks-skeleton h-12" />
          <div className="aks-skeleton h-12" />
        </div>
      )}

      {!loading && loadError && (
        <ErrorBox message={`${t.adminUsersLoadError} ${loadError}`} onRetry={() => void load(query)} />
      )}

      {!loading && !loadError && users.length === 0 && (
        <div className="aks-empty mt-6">
          <p className="aks-empty-title">{t.adminUsersEmpty}</p>
        </div>
      )}

      {!loading && users.length > 0 && (
        <div className="aks-card mt-6 min-w-0">
          <AdminTableWrap>
          <table className="aks-table aks-admin-table [&_td]:align-middle">
            <thead>
              <tr>
                <th scope="col">{t.displayName}</th>
                <th scope="col">{t.admClassification}</th>
                <th scope="col">{t.adminCapabilities}</th>
                <th scope="col">{t.adminJoined}</th>
                <th scope="col">{isOwner ? t.adminChangeRole : t["admx.userActions"]}</th>
              </tr>
            </thead>
            <tbody>
              {users.slice(0, userPages.visible).map((target) => {
                const isSelf = me !== null && target.id === me.id;
                const isSuperAdmin = target.storedRole === "super_admin";
                const locked = isSelf || isSuperAdmin;
                return (
                  <tr key={target.id}>
                    <td>
                      <p className="max-w-[180px] truncate sm:max-w-[260px] font-semibold text-ink dark:text-white" title={target.displayName}>
                        {target.displayName}
                      </p>
                      <p className="aks-meta max-w-[180px] truncate sm:max-w-[260px]" title={target.email}>
                        {target.email}
                      </p>
                      <p className="aks-id max-w-[180px] truncate sm:max-w-[260px]" title={target.id}>
                        {target.id}
                      </p>
                    </td>
                    <td data-label={t.admClassification}>
                      <span className="flex flex-wrap gap-1.5">
                        <ClassificationBadge classification={target.classification} />
                        {target.suspended && (
                          <StatusBadge label={t["admx.userSuspended"]} tone="muted" />
                        )}
                      </span>
                    </td>
                    <td data-label={t.adminCapabilities}>
                      {target.capabilities.length > 0 ? (
                        <span className="flex flex-wrap gap-1">
                          {target.capabilities.map((cap) => (
                            <span
                              key={cap}
                              className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                            >
                              {capabilityLabel(t, cap, lang)}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="aks-meta">{t.adminNoCapabilities}</span>
                      )}
                      {isSelf ? (
                        <p className="aks-meta mt-1.5 max-w-[220px]">
                          {t.admSelfActionNote}
                        </p>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === target.id}
                          onClick={() => void togglePartner(target)}
                          title={
                            target.capabilities.includes("partner")
                              ? t.adminPartnerRevoke
                              : t.adminPartnerGrant
                          }
                          aria-label={`${target.capabilities.includes("partner") ? t.adminPartnerRevoke : t.adminPartnerGrant}: ${target.displayName}`}
                          className={`aks-btn-ghost aks-btn-sm mt-1 px-2 ${
                            target.capabilities.includes("partner")
                              ? "text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10 dark:hover:text-danger-bright"
                              : "text-ice-deep hover:bg-ice-soft hover:text-ice-deep dark:text-ice-bright dark:hover:bg-ice/10 dark:hover:text-ice-bright"
                          }`}
                        >
                          <ActionIcon
                            d={ICONS.partner}
                            extra={
                              target.capabilities.includes("partner")
                                ? ICONS.partnerMinus
                                : ICONS.partnerPlus
                            }
                          />
                          <span>
                            {target.capabilities.includes("partner")
                              ? t.adminPartnerRevoke
                              : t.adminPartnerGrant}
                          </span>
                        </button>
                      )}
                    </td>
                    <td
                      className="tabular-nums text-ink/70 dark:text-white/70"
                      data-label={t.adminJoined}
                    >
                      {formatDate(target.createdAt, lang)}
                    </td>
                    <td
                      data-label={
                        isOwner ? t.adminChangeRole : t["admx.userActions"]
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1">
                      {isOwner &&
                        (locked ? (
                          <p className="aks-meta max-w-[180px]">
                            {isSelf ? t.adminSelfNote : t.adminSuperAdminNote}
                          </p>
                        ) : (
                          <select
                            aria-label={`${t.adminChangeRole}: ${target.displayName}`}
                            className="h-[44px] min-w-0 shrink rounded-lg border border-ink/15 bg-white pl-2.5 pr-8 text-[13px] font-semibold text-ink transition hover:border-ink/35 focus:border-ice-deep focus:outline-none focus:ring-2 focus:ring-ice/25 disabled:opacity-60 dark:border-white/20 dark:bg-graphite dark:text-white"
                            value={target.storedRole}
                            disabled={busyId === target.id}
                            onChange={(e) =>
                              void changeRole(target, e.target.value as AssignableRole)
                            }
                          >
                            {ASSIGNABLE_ROLES.map((role) => (
                              <option key={role} value={role}>
                                {classificationLabel(
                                  t,
                                  role === "author" ? "creator" : role,
                                )}
                              </option>
                            ))}
                          </select>
                        ))}
                      <button
                        type="button"
                        onClick={() => setDetailUser(target)}
                        title={t.admUserDetail}
                        aria-label={`${t.admUserDetail}: ${target.displayName}`}
                        className="aks-btn-ghost aks-btn-sm px-2"
                      >
                        <ActionIcon d={ICONS.detail} extra={ICONS.detailDot} />
                      </button>
                      {!locked && (
                        <>
                          <button
                            type="button"
                            onClick={() => prefillDanger("adjust", target)}
                            title={t.admAdjustCoins}
                            aria-label={`${t.admAdjustCoins}: ${target.displayName}`}
                            className="aks-btn-ghost aks-btn-sm px-2"
                          >
                            <ActionIcon d={ICONS.coins} />
                          </button>
                          <button
                            type="button"
                            onClick={() => prefillDanger("suspend", target)}
                            title={target.suspended ? t.admUnsuspendSubmit : t.admSuspendSubmit}
                            aria-label={`${target.suspended ? t.admUnsuspendSubmit : t.admSuspendSubmit}: ${target.displayName}`}
                            className="aks-btn-ghost aks-btn-sm px-2"
                          >
                            {target.suspended ? (
                              <ActionIcon d={ICONS.check} extra={ICONS.checkMark} />
                            ) : (
                              <ActionIcon d={ICONS.ban} extra={ICONS.banLine} />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === target.id}
                            onClick={() => void onDeleteUser(target)}
                            title={t["admx.userDelete"]}
                            aria-label={`${t["admx.userDelete"]}: ${target.displayName}`}
                            className="aks-btn-danger aks-btn-sm px-2"
                          >
                            <ActionIcon d={ICONS.trash} extra={ICONS.trashLines} />
                          </button>
                        </>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </AdminTableWrap>
          <div className="px-3 pb-3">
            <AdminShowMore total={users.length} visible={userPages.visible} onShowMore={userPages.showMore} />
          </div>
        </div>
      )}

      <AdminSheet
        open={dangerOpen === "adjust"}
        title={t.admAdjustCoins}
        subtitle={`${t.admDangerZone} — ${t.admAdjustHint}`}
        onClose={() => setDangerOpen(null)}
      >
        <form onSubmit={onAdjustSubmit} className="grid gap-4">
          {sheetError && <ErrorBox message={sheetError} />}
          <div>
            <label htmlFor="adjust-user-id" className="aks-label">
              {t.admUserId}
            </label>
            <input
              id="adjust-user-id"
              value={adjustUserId}
              onChange={(e) => setAdjustUserId(e.target.value)}
              className="aks-input"
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="adjust-amount" className="aks-label">
              {t.admAmount}
            </label>
            <input
              id="adjust-amount"
              type="number"
              step={1}
              min={-10000}
              max={10000}
              value={adjustAmount}
              onChange={(e) => setAdjustAmount(e.target.value)}
              className="aks-input"
            />
          </div>
          <div>
            <label htmlFor="adjust-reason" className="aks-label">
              {t.admReason}
            </label>
            <input
              id="adjust-reason"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="aks-input"
              maxLength={500}
            />
          </div>
          <p className="aks-meta">
            {t.admAdjustInvalidHint}
          </p>
          <div>
            <button
              type="submit"
              disabled={!adjustValid || dangerBusy !== null}
              className="aks-btn-danger"
            >
              {t.admAdjustSubmit}
            </button>
          </div>
        </form>
      </AdminSheet>
      <AdminSheet
        open={dangerOpen === "suspend"}
        title={t.admSuspend}
        subtitle={`${t.admDangerZone} — ${t.admSuspendHint}`}
        onClose={() => setDangerOpen(null)}
      >
        {sheetError && (
          <div className="mb-4">
            <ErrorBox message={sheetError} />
          </div>
        )}
        <div className="grid gap-4">
          <div>
            <label htmlFor="suspend-user-id" className="aks-label">
              {t.admUserId}
            </label>
            <input
              id="suspend-user-id"
              value={suspendUserId}
              onChange={(e) => setSuspendUserId(e.target.value)}
              className="aks-input"
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="suspend-reason" className="aks-label">
              {t.admReason}
            </label>
            <input
              id="suspend-reason"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              className="aks-input"
              maxLength={500}
            />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!suspendValid || dangerBusy !== null}
            onClick={() => void onSuspend(true)}
            className="aks-btn-danger"
          >
            {t.admSuspendSubmit}
          </button>
          <button
            type="button"
            disabled={!unsuspendValid || dangerBusy !== null}
            onClick={() => void onSuspend(false)}
            className="aks-btn-secondary"
          >
            {t.admUnsuspendSubmit}
          </button>
        </div>
      </AdminSheet>
      {detailUser && (
        <AdminUserDetailPanel
          target={detailUser}
          onClose={() => setDetailUser(null)}
        />
      )}
    </AdminShell>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminGuard>
      <UsersAdmin />
    </AdminGuard>
  );
}
