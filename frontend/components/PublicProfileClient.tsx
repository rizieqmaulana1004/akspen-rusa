"use client";

// Public profile (/users/[id]), pivot belajar 2026-12-25:
// identity, bio, joined date, dan portofolio belajar saja —
// badge jalur materi + pencapaian. Novel/karya, daftar
// bacaan, dan statistik novel/suka tidak dirender lagi walau
// payload profil masih membawanya. Data:
// GET /users/{id}/profile (public).
import Link from "@/components/LocaleLink";
import { PasswordInput } from "@/components/PasswordInput";
import { profileHref } from "@/lib/profileHref";
import {
  useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ReportButton } from "@/components/ReportButton";
import { ModalShell } from "@/components/ModalShell";
import { AchievementsSection } from "@/components/AchievementsSection";
import { FramedAvatar, NameBadges } from "@/components/AchievementBadge";
import { Alert, StateBlock } from "@/components/UiPrimitives";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { useStudioHost } from "@/components/useStudioHost";
import {
  formatCount,
  useI18n,
  type Dict,
  type UiLanguage,
} from "@/lib/i18n";
import {
  deleteMyAccount,
  fetchPublicProfile,
  setFollowing,
  type PublicProfile,
} from "@/lib/platformApi";

// AKSPEN roles only. Inherited worker capabilities
// (editor/translator/illustrator/voice_over/partner) label
// nothing here and are filtered out wherever roles render.
const CAPABILITY_LABEL_KEY: Record<string, keyof Dict> = {
  admin: "roleAdmin",
  super_admin: "roleSuperAdmin",
};

function capabilityLabel(t: Dict, capability: string): string {
  // Pivot belajar: author/reader lama sama-sama "Member".
  if (capability === "author" || capability === "reader") return "Member";
  const key = CAPABILITY_LABEL_KEY[capability];
  return key ? String(t[key]) : "";
}

function formatDate(iso: string | null, lang: UiLanguage): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <StateBlock
      kind="empty"
      compact
      title={typeof children === "string" ? children : ""}
      className="mt-4"
    >
      {typeof children === "string" ? null : children}
    </StateBlock>
  );
}

export function PublicProfileClient({ userId }: { userId: string }) {
  const router = useRouter();
  const { href: creatorHref } = useStudioHost();
  const { t, lang } = useI18n();
  const { user, loading: authLoading, logout } = useAuth();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [state, setState] = useState<
    "loading" | "ready" | "notFound" | "error"
  >("loading");
  const [followPending, setFollowPending] = useState(false);
  const [followError, setFollowError] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [bannerMenuOpen, setBannerMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteState, setDeleteState] = useState<
    "idle" | "sending" | "error"
  >("idle");
  const bannerMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bannerMenuOpen) return;
    function onDown(e: MouseEvent) {
      if (
        bannerMenuRef.current &&
        !bannerMenuRef.current.contains(e.target as Node)
      ) {
        setBannerMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setBannerMenuOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [bannerMenuOpen]);

  useEffect(() => {
    if (authLoading) return;
    // Public profile: anonymous visitors read it too; a signed-in
    // token only matters for the self view / suspended owner case.
    let cancelled = false;
    setState("loading");
    setAvatarFailed(false);
    setBannerFailed(false);
    setBannerMenuOpen(false);
    setReportOpen(false);
    fetchPublicProfile(userId)
      .then((loaded) => {
        if (cancelled) return;
        setProfile(loaded);
        setState("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setState("notFound");
        } else {
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
    // user?.id, not the user object: a balance/roles refresh for
    // the same account must not refetch + flash the skeleton.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, user?.id, authLoading]);

  useEffect(() => {
    if (profile) {
      document.title = `${profile.displayName} — AKSPEN RUSA`;
    }
  }, [profile]);

  if (state === "loading") {
    // Same loading pattern as the route skeletons: shaped like the
    // page (header, then main column + reviews rail), announced via
    // role="status" + sr-only label, no visible "Memuat…" text.
    return (
      <div role="status" aria-label={t.mpLoading} aria-busy="true" className="py-6 sm:py-10">
        <span className="sr-only">{t.mpLoading}</span>
        <div aria-hidden="true">
          <div className="aks-skeleton aspect-[15/4] w-full rounded-2xl sm:aspect-[4/1]" />
          <div className="aks-skeleton -mt-[34px] ml-1 h-[68px] w-[68px] rounded-full sm:-mt-10 sm:h-20 sm:w-20" />
          <div className="aks-skeleton mt-3 h-7 w-56 max-w-full" />
          <div className="aks-skeleton mt-2 h-4 w-72 max-w-full" />
          <div className="aks-skeleton mt-3 h-4 w-full max-w-2xl" />
          <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-14">
            <div>
              <div className="aks-skeleton h-7 w-44" />
              <div className="aks-skeleton mt-5 h-4 w-full" />
              <div className="aks-skeleton mt-2.5 h-4 w-5/6" />
              <div className="aks-skeleton mt-2.5 h-4 w-3/5" />
            </div>
            <div>
              <div className="aks-skeleton h-7 w-32" />
              <div className="aks-skeleton mt-5 h-4 w-full" />
              <div className="aks-skeleton mt-2.5 h-4 w-4/6" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (state !== "ready" || !profile) {
    return (
      <StateBlock
        kind={state === "notFound" ? "empty" : "error"}
        title={
          state === "notFound" ? t.pubProfileNotFound : t.pubProfileLoadError
        }
        className="mx-auto my-14 max-w-md"
        primary={{ label: t.backHome, href: "/" }}
      />
    );
  }

  const isSelf = user !== null && user.id === profile.id;
  const joined = formatDate(profile.joinedAt, lang);

  return (
    <div className="pb-6 pt-4 sm:pt-6">
      {/* Profile banner (Rizieq, 2026-12-20): user-uploaded
          landscape banner across the header top; without one (or
          on a broken image) the flat ice-blur ground shows, same
          language as detail/hero. Avatar overlaps its bottom
          edge. Owner gets a direct edit affordance. */}
      <div className="relative">
        <div className="overflow-hidden rounded-2xl bg-ice-calmHover">
          {profile.bannerUrl && !bannerFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <span className="relative block">
              <img
                src={profile.bannerUrl}
                alt=""
                onError={() => setBannerFailed(true)}
                className="aspect-[15/4] w-full object-cover sm:aspect-[4/1]"
              />
              <span className="absolute inset-x-0 top-3 flex justify-center sm:top-4">
                <span className="rounded-full bg-navy/70 px-4 py-1.5 font-reader text-sm font-bold tracking-[0.18em] text-white backdrop-blur sm:text-base">
                  AKSPEN RUSA
                </span>
              </span>
            </span>
          ) : (
            <div className="relative flex aspect-[15/4] w-full items-start justify-center overflow-hidden bg-navy pt-5 sm:aspect-[4/1] sm:pt-7">
              <span aria-hidden="true" className="absolute -right-10 -top-16 h-48 w-48 rounded-full bg-ice/40 blur-2xl" />
              <span aria-hidden="true" className="absolute -bottom-16 left-16 h-36 w-36 rounded-full bg-ice-bright/25 blur-2xl" />
              <span className="relative font-reader text-2xl font-bold tracking-[0.18em] text-white sm:text-4xl">
                AKSPEN RUSA
              </span>
            </div>
          )}
        </div>
        {/* Banner ⋯ (Rizieq, 2026-12-20): no banner text on the
            banner itself; banner editing lives inside Ubah profil
            (Pengaturan). Own profile: delete
            account. Someone else's profile:
            "Laporkan profil" files a user report into the staff
            moderation queue (guests go to login first). Menu sits
            outside the overflow-hidden banner so it never clips. */}
        {(
          <div ref={bannerMenuRef} className="absolute right-3 top-3 z-40">
            <button
              type="button"
              onClick={() => setBannerMenuOpen((v) => !v)}
              aria-label={t.moreActions}
              aria-haspopup="menu"
              aria-expanded={bannerMenuOpen}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-white/40 bg-graphite/55 text-white backdrop-blur transition-colors hover:bg-graphite/75"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
            {bannerMenuOpen && (
              <div
                role="menu"
                aria-label={t.moreActions}
                className="aks-dropdown aks-menu-panel absolute right-0 top-[calc(100%+4px)] z-50 w-56 max-w-[calc(100vw-32px)] rounded-lg border border-ink/10 bg-white p-1.5 text-ink shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] dark:border-white/10 dark:bg-graphite-surface dark:text-white"
              >
                {isSelf ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setBannerMenuOpen(false);
                        setDeleteState("idle");
                        setDeletePassword("");
                        setDeleteConfirm("");
                        setDeleteOpen(true);
                      }}
                      className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-danger transition-colors hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10"
                    >
                      {t.deleteAccount}
                    </button>
                  </>
                ) : (
                  <ReportButton
                    targetType="user"
                    targetId={profile.id}
                    label={t.reportProfile}
                    withIcon
                    menuItem
                    controlledOpen={reportOpen}
                    onOpenChange={(v) => {
                      setReportOpen(v);
                      if (v) setBannerMenuOpen(false);
                    }}
                  />
                )}
              </div>
            )}
            {/* Report form stays anchored under the ⋯ after the
                menu closes (same pattern as novel detail). */}
            {!isSelf && reportOpen && user && (
              <div className="absolute right-0 top-[calc(100%+4px)] z-50 w-56 max-w-[calc(100vw-32px)] text-right">
                <ReportButton
                  targetType="user"
                  targetId={profile.id}
                  label={t.reportProfile}
                  withIcon
                  onDark
                  controlledOpen={reportOpen}
                  onOpenChange={setReportOpen}
                />
              </div>
            )}
          </div>
        )}
      </div>
      <header className="border-b border-ink/15 pb-6 dark:border-white/15 sm:pb-8">
        {/* Variant A (Rizieq, 2026-12-20), identical for own and
            other profiles: avatar overlaps the banner's bottom
            edge, then name / @username · role · joined / bio
            stacked full-width, action row, stats. Only the
            actions differ (Ubah profil + Tools Belajar for
            self, Ikuti for others). */}
        <FramedAvatar summary={profile.achievements} className="-mt-[34px] ml-1 sm:-mt-10">
        {profile.avatarUrl && !avatarFailed ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={profile.avatarUrl}
            alt=""
            onError={() => setAvatarFailed(true)}
            className="relative h-[68px] w-[68px] shrink-0 rounded-full border-4 border-white object-cover dark:border-graphite sm:h-20 sm:w-20"
          />
        ) : (
          <span
            aria-hidden="true"
            className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center rounded-full border-4 border-white bg-ice-calm text-[22px] font-extrabold tracking-wide text-white dark:border-graphite sm:h-20 sm:w-20 sm:text-2xl"
          >
            {(profile.penName || profile.displayName)
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((word) => word[0]?.toUpperCase() ?? "")
              .join("") || "?"}
          </span>
        )}
        </FramedAvatar>
        <h1 className="mt-2 flex flex-wrap items-center gap-2 break-words text-[22px] font-extrabold leading-[1.15] text-ink dark:text-white sm:text-[28px]">
          <span>{profile.penName || profile.displayName}</span>
          <NameBadges summary={profile.achievements} />
        </h1>
        <p className="aks-meta mt-1 break-words">
          {[
            profile.username ? `@${profile.username}` : "",
            profile.penName ? profile.displayName : "",
            [...new Set(profile.roles.map((role) => capabilityLabel(t, role)).filter(Boolean))].join(" · "),
            joined ? t.profJoined.replace("{date}", joined) : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {profile.bio && (
          <p className="mt-2 line-clamp-4 max-w-2xl whitespace-pre-line break-words text-sm leading-6 text-ink/85 dark:text-white/85 sm:text-[15px] sm:leading-[1.7]">
            {profile.bio}
          </p>
        )}
        {Object.keys(profile.socialLinks).length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm font-semibold">
            {Object.entries(profile.socialLinks).map(([key, href]) => (
              <li key={key}>
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="aks-link inline-flex min-h-[44px] items-center capitalize"
                >
                  {key === "x" ? "X" : key}
                </a>
              </li>
            ))}
          </ul>
        )}
        {isSelf ? (
          <div className="mt-3.5 flex w-full flex-wrap gap-2 sm:max-w-[520px]">
            <Link href="/pengaturan" className="aks-btn-primary min-w-0 flex-1">
              {t.profEditProfile}
            </Link>
            <Link href="/tools" className="aks-btn-secondary min-w-0 flex-1">
              {t.navToolsBelajar}
            </Link>
          </div>
        ) : (
          <div className="mt-3.5 flex w-full flex-wrap gap-2 sm:max-w-[520px]">
            {user ? (
              <button
                type="button"
                disabled={followPending}
                aria-pressed={profile.isFollowing}
                onClick={async () => {
                  const next = !profile.isFollowing;
                  setFollowPending(true);
                  setFollowError("");
                  try {
                    const res = await setFollowing(profile.id, next);
                    setProfile((prev) =>
                      prev
                        ? { ...prev, isFollowing: res.following, stats: res.stats }
                        : prev,
                    );
                  } catch {
                    setFollowError(
                      lang === "id"
                        ? "Gagal memperbarui. Coba lagi."
                        : "Could not update. Please try again.",
                    );
                  } finally {
                    setFollowPending(false);
                  }
                }}
                aria-busy={followPending}
                className={`${profile.isFollowing ? "aks-btn-secondary" : "aks-btn-primary"} order-1 min-w-0 flex-1 !px-2 sm:!px-5`}
              >
                {followPending && (
                  <span aria-hidden="true" className="aks-spinner" />
                )}
                {followPending
                  ? lang === "id"
                    ? "Memproses…"
                    : "Working…"
                  : profile.isFollowing
                    ? lang === "id"
                      ? "Mengikuti"
                      : "Following"
                    : lang === "id"
                      ? "Ikuti"
                      : "Follow"}
              </button>
            ) : (
              <Link
                href={`/login?next=${encodeURIComponent(profileHref(profile.username, profile.id))}`}
                className="aks-btn-primary order-1 min-w-0 flex-1 !px-2 sm:!px-5"
              >
                {lang === "id" ? "Ikuti" : "Follow"}
              </Link>
            )}
          </div>
        )}
        {followError && (
          <Alert tone="danger" className="mt-4">
            {followError}
          </Alert>
        )}
        {/* Statistik belajar + sosial saja: pengikut, mengikuti,
            badge jalur materi, pencapaian. Tanpa novel/karya
            dan tanpa suka (pivot belajar). */}
        <dl className="mt-4 grid grid-cols-2 items-stretch gap-x-2 gap-y-3 border-y border-ink/10 py-3.5 text-center dark:border-white/10 min-[420px]:grid-cols-4 sm:gap-x-3">
          {[
            [profile.stats.practicePassed ?? 0, "Lulus Praktik"],
            [
              profile.stats.practiceRating
                ? `${Math.round(profile.stats.practiceRating)}%`
                : "—",
              "Rating Penilaian",
            ],
            [profile.akspenBadges.length, "Badge Jalur"],
            [profile.achievements?.badges.length ?? 0, "Pencapaian"],
          ].map(([value, label]) => (
            <div key={String(label)} className="flex min-w-0 flex-col">
              <dd className="aks-stat-num">{typeof value === "string" ? value : formatCount(Number(value), lang)}</dd>
              {/* Label boleh wrap dua baris, tapi tingginya
                  disamakan (min-h 2 baris) biar grid rata. */}
              <dt className="aks-stat-label flex min-h-[2.5em] items-start justify-center break-words text-[10px] leading-[1.25] min-[360px]:text-[11px]">{label}</dt>
            </div>
          ))}
        </dl>
      </header>

      <div className="min-w-0">
      <section aria-label="Portofolio Belajar" className="mt-10">
        <h2 className="aks-section-title">Portofolio Belajar</h2>
        <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Badge jalur materi dan pencapaian yang sudah didapat dari
          belajar, tes, dan praktik di AKSPEN RUSA.
        </p>

        <h3 className="mt-6 text-sm font-bold text-ink dark:text-white">
          Badge Jalur Materi
        </h3>
        {profile.akspenBadges.length > 0 ? (
          <ul className="aks-stagger mt-3 flex flex-wrap gap-2.5">
            {profile.akspenBadges.map((badge) => (
              <li
                key={badge.slug}
                title={badge.description || undefined}
                className="inline-flex items-center gap-2 rounded-full border border-ice/40 bg-ice-soft/70 py-1.5 pl-2 pr-4 backdrop-blur dark:border-ice/30 dark:bg-ice/10"
              >
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-ice-calm text-white"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                    <circle cx="12" cy="9" r="6" />
                    <path d="m8.5 14-2 7 5.5-3 5.5 3-2-7" />
                  </svg>
                </span>
                <span className="text-sm font-bold text-ice-deep dark:text-ice-bright">
                  {badge.name}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyNote>
            {isSelf
              ? "Belum ada badge jalur. Selesaikan satu jalur badge buat dapat badge pertamamu."
              : "Belum ada badge jalur materi."}
          </EmptyNote>
        )}
        {isSelf ? (
          <Link href="/misi" className="aks-btn-secondary mt-4">
            Lihat Jalur Badge
          </Link>
        ) : null}
      </section>

      <AchievementsSection isSelf={isSelf} summary={profile.achievements} />
      </div>

      {isSelf && deleteOpen && (
        <ModalShell
          label={t.deleteAccount}
          layer="confirm"
          onClose={() => setDeleteOpen(false)}
          closeDisabled={deleteState === "sending"}
        >
          <h2 className="text-lg font-extrabold text-danger dark:text-danger-bright">
            {t.deleteAccount}
          </h2>
          <form
            className="mt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setDeleteState("sending");
              try {
                await deleteMyAccount({
                  password: deletePassword,
                  confirm: deleteConfirm.trim(),
                });
                await logout().catch(() => undefined);
                router.push(creatorHref("/"));
              } catch {
                setDeleteState("error");
              }
            }}
          >
            <p className="text-sm leading-6 text-ink/85 dark:text-white/85">
              {t.deleteAccountWarning}
            </p>
            <label htmlFor="delete-password" className="aks-label mt-4">
              {t.deleteAccountPassword}
            </label>
            <PasswordInput
              id="delete-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              autoComplete="current-password"
              className="aks-input"
            />
            <label htmlFor="delete-confirm" className="aks-label mt-4">
              {t.deleteAccountType}
            </label>
            <input
              id="delete-confirm"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value.toUpperCase())}
              autoComplete="off"
              placeholder="HAPUS"
              className="aks-input uppercase"
            />
            {deleteState === "error" && (
              <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
                {t.deleteAccountError}
              </p>
            )}
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={deleteState === "sending"}
                onClick={() => setDeleteOpen(false)}
                className="aks-btn-secondary flex-1"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  deleteState === "sending" ||
                  deletePassword.length === 0 ||
                  deleteConfirm.trim().toUpperCase() !== "HAPUS"
                }
                className="aks-btn-danger-solid flex-1"
              >
                {deleteState === "sending" ? t.submitting : t.deleteAccount}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
