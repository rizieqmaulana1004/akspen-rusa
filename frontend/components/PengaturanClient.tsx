"use client";

// /pengaturan — account settings: display name, email, password.
// Endpoints (backend): PATCH /api/v1/me/profile,
// PATCH /api/v1/me/email, POST /api/v1/me/change-password.
// Coded defensively: every form has its own pending/success/error
// state, a 404/501 reads as "not available on the server yet"
// instead of a raw failure, and the local session user is refreshed
// from the response when it carries one (fetchMe as fallback).

import Link from "@/components/LocaleLink";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  authFetch,
  downloadMyDataExport,
  fetchMe,
  isAdminRole,
  resendVerification,
  resolveCoverUrl,
  toRole,
  type User,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { uiLanguages, useI18n, type UiLanguage } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { ThemeToggle } from "@/components/ThemeToggle";
import { RoleProfileSettings } from "@/components/RoleProfileSettings";
import {
  Alert,
  LoadingState,
  PageHeader,
  StateBlock,
} from "@/components/UiPrimitives";

type FormState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string };

const IDLE: FormState = { kind: "idle" };

/** Pull a User out of whatever shape the endpoint returned, if any. */
function userFromResponse(data: unknown, fallback: User): User | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const raw =
    root.user && typeof root.user === "object"
      ? (root.user as Record<string, unknown>)
      : root;
  const displayName =
    typeof raw.display_name === "string"
      ? raw.display_name
      : typeof raw.displayName === "string"
        ? raw.displayName
        : null;
  const email = typeof raw.email === "string" ? raw.email : null;
  const showAdultContent =
    typeof raw.show_adult_content === "boolean"
      ? raw.show_adult_content
      : typeof raw.showAdultContent === "boolean"
        ? raw.showAdultContent
        : null;
  if (displayName === null && email === null && showAdultContent === null) {
    return null;
  }
  return {
    ...fallback,
    displayName: displayName ?? fallback.displayName,
    username:
      typeof raw.username === "string" || raw.username === null
        ? (raw.username as string | null)
        : fallback.username,
    penName: typeof raw.pen_name === "string" ? raw.pen_name : fallback.penName,
    bio: typeof raw.bio === "string" ? raw.bio : fallback.bio,
    avatarUrl:
      typeof raw.avatar_url === "string" || raw.avatar_url === null
        ? (raw.avatar_url as string | null)
        : fallback.avatarUrl,
    bannerUrl:
      typeof raw.banner_url === "string" || raw.banner_url === null
        ? (raw.banner_url as string | null)
        : fallback.bannerUrl,
    phoneNumber:
      typeof raw.phone_number === "string" || raw.phone_number === null
        ? (raw.phone_number as string | null)
        : typeof raw.phoneNumber === "string" || raw.phoneNumber === null
          ? (raw.phoneNumber as string | null)
          : fallback.phoneNumber,
    socialLinks:
      raw.social_links && typeof raw.social_links === "object"
        ? (raw.social_links as Record<string, string>)
        : fallback.socialLinks,
    stats:
      raw.stats && typeof raw.stats === "object"
        ? (raw.stats as User["stats"])
        : fallback.stats,
    email: email ?? fallback.email,
    role:
      typeof raw.role === "string" ? toRole(raw.role) : fallback.role,
    roles: Array.isArray(raw.roles)
      ? raw.roles.filter((r): r is string => typeof r === "string")
      : fallback.roles,
    emailVerified:
      typeof raw.email_verified === "boolean"
        ? raw.email_verified
        : typeof raw.emailVerified === "boolean"
          ? raw.emailVerified
          : fallback.emailVerified,
    preferredLanguage:
      raw.preferred_language === "en" || raw.preferredLanguage === "en"
        ? "en"
        : raw.preferred_language === "id" || raw.preferredLanguage === "id"
          ? "id"
          : fallback.preferredLanguage,
    showAdultContent: showAdultContent ?? fallback.showAdultContent,
  };
}

function Section({
  id,
  title,
  hint,
  wide,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="border-t aks-divider py-8 first:border-t-0 first:pt-2">
      <h2 className="aks-section-title">{title}</h2>
      <p className="aks-meta mt-1.5 max-w-xl">{hint}</p>
      <div className={`mt-5 min-w-0 ${wide ? "" : "max-w-xl"}`}>{children}</div>
    </section>
  );
}

function StateNote({ state }: { state: FormState }) {
  if (state.kind === "success") {
    return (
      <Alert tone="success" className="mt-3">
        {state.message}
      </Alert>
    );
  }
  if (state.kind === "error") {
    return (
      <Alert tone="danger" className="mt-3">
        {state.message}
      </Alert>
    );
  }
  return null;
}

export function PengaturanClient() {
  const { t, lang, setLang } = useI18n();
  const id = lang === "id";
  const { user, loading, updateUser } = useAuth();
  useEffect(() => {
    document.title = `${t.tabSettings} — Novelovia`;
  }, [t]);

  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [penName, setPenName] = useState("");
  const [bio, setBio] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [socialLinks, setSocialLinks] = useState<Record<string, string>>({});
  const [avatarState, setAvatarState] = useState<FormState>(IDLE);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [bannerState, setBannerState] = useState<FormState>(IDLE);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  // Selected-but-unsaved banner: file + object-URL preview, so the
  // user sees exactly the crop before saving (Rizieq, 2026-12-20).
  const [bannerDraft, setBannerDraft] = useState<{ file: File; preview: string } | null>(null);
  useEffect(() => () => {
    if (bannerDraft) URL.revokeObjectURL(bannerDraft.preview);
  }, [bannerDraft]);
  const [profileState, setProfileState] = useState<FormState>(IDLE);

  const [email, setEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailState, setEmailState] = useState<FormState>(IDLE);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordState, setPasswordState] = useState<FormState>(IDLE);
  const [verifyState, setVerifyState] = useState<FormState>(IDLE);
  const [showAdult, setShowAdult] = useState(false);
  const [contentState, setContentState] = useState<FormState>(IDLE);
  const [exportState, setExportState] = useState<FormState>(IDLE);
  const [devVerifyToken, setDevVerifyToken] = useState<string | null>(null);

  // Bookmark lama ?section=profile (dan #profil-kreator) harus
  // mendarat di Profil Kreator sesudah sesi termuat — anchor
  // bawaan browser gagal karena section belum render saat load.
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const section = params.get("section");
    const hash = window.location.hash.replace("#", "");
    const target =
      section === "profile" || section === "profil-kreator" || hash === "profil-kreator"
        ? "profil-kreator"
        : section === "profil" || hash === "profil"
          ? "profil"
          : null;
    if (!target) return;
    // Instant, retried: smooth scroll over a still-growing page
    // (banner image, async role forms) lands short of the
    // section; re-anchor once layout settles unless the user
    // has already scrolled away themselves.
    let userScrolled = false;
    const markScrolled = () => {
      userScrolled = true;
    };
    window.addEventListener("wheel", markScrolled, { passive: true });
    window.addEventListener("touchmove", markScrolled, { passive: true });
    const timers = [80, 450, 1100].map((delay) =>
      window.setTimeout(() => {
        if (delay > 80 && userScrolled) return;
        document
          .getElementById(target)
          ?.scrollIntoView({ behavior: "auto", block: "start" });
      }, delay),
    );
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("wheel", markScrolled);
      window.removeEventListener("touchmove", markScrolled);
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seed the forms from the session once it resolves (and re-seed if
  // the account changes under us).
  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setUsername(user.username ?? "");
      setPenName(user.penName ?? "");
      setBio(user.bio ?? "");
      setPhoneNumber(user.phoneNumber ?? "");
      setSocialLinks(user.socialLinks ?? {});
      setEmail(user.email);
      setShowAdult(user.showAdultContent ?? false);
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const errorMessage = (err: unknown): string => {
    if (err instanceof ApiError) {
      if (err.status === 404 || err.status === 501) {
        return id
          ? "Fitur ini belum tersedia di server. Coba lagi nanti."
          : "This feature is not available on the server yet. Please try again later.";
      }
      const code =
        typeof err.data.error === "string" ? err.data.error : "";
      if (code === "username_taken") {
        return id ? "Username itu sudah dipakai. Pilih username lain." : "That username is taken. Pick another one.";
      }
      if (code === "invalid_username") {
        return id
          ? "Username harus 3–30 karakter: huruf kecil, angka, atau garis bawah, diawali huruf."
          : "Username must be 3–30 characters: lowercase letters, numbers, or underscores, starting with a letter.";
      }
      if (code === "invalid_phone_number") {
        return id ? "Nomor telepon tidak valid. Contoh: +6281234567890." : "That phone number is not valid. Example: +6281234567890.";
      }
      if (code === "invalid_social_link") {
        return id ? "Tautan sosial harus alamat https yang valid." : "Social links must be valid https URLs.";
      }
      if (
        code.includes("password") ||
        err.status === 401 ||
        err.status === 403
      ) {
        return id
          ? "Kata sandi saat ini salah. Periksa kembali."
          : "Your current password is incorrect. Please check it.";
      }
      if (code.includes("email") && (err.status === 409 || code.includes("taken") || code.includes("exists"))) {
        return id
          ? "Email itu sudah dipakai akun lain."
          : "That email is already used by another account.";
      }
      if (err.status === 400 || err.status === 422) {
        return id
          ? "Data yang dikirim tidak valid. Periksa isianmu."
          : "The submitted data is invalid. Please check your input.";
      }
    }
    return id
      ? "Gagal menyimpan. Periksa koneksimu lalu coba lagi."
      : "Could not save. Check your connection and try again.";
  };

  /** Refresh the session user from a mutation response, best effort. */
  const syncUser = async (data: unknown, patch: Partial<User>) => {
    if (!user) return;
    const fromResponse = userFromResponse(data, user);
    if (fromResponse) {
      updateUser(fromResponse);
      return;
    }
    try {
      updateUser(await fetchMe());
    } catch {
      // Endpoint succeeded but /me did not: keep the UI honest by
      // applying just the change the user made.
      updateUser({ ...user, ...patch });
    }
  };

  const submitProfile = async (e: FormEvent) => {
    e.preventDefault();
    const name = displayName.trim();
    if (!user || name.length < 2) {
      setProfileState({
        kind: "error",
        message: id
          ? "Nama tampilan minimal 2 karakter."
          : "Display name needs at least 2 characters.",
      });
      return;
    }
    const cleanSocial = Object.fromEntries(
      Object.entries(socialLinks)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => value !== ""),
    );
    setProfileState({ kind: "pending" });
    try {
      const data = await authFetch<unknown>("/api/v1/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: name,
          pen_name: penName.trim(),
          phone_number: phoneNumber.trim(),
          bio: bio.trim(),
          social_links: cleanSocial,
        }),
      });
      await syncUser(data, {
        displayName: name,
        penName: penName.trim(),
        phoneNumber: phoneNumber.trim() || null,
        bio: bio.trim(),
        socialLinks: cleanSocial,
      });
      setProfileState({
        kind: "success",
        message: id ? "Profil tersimpan." : "Profile saved.",
      });
    } catch (err) {
      setProfileState({ kind: "error", message: errorMessage(err) });
    }
  };

  // 18+ opt-in toggle: optimistic switch, reverts on failure. Its
  // own error text — the shared errorMessage() reads 401/403 as a
  // wrong password, which would be nonsense here.
  const toggleShowAdult = async () => {
    if (!user || contentState.kind === "pending") return;
    const next = !showAdult;
    setShowAdult(next);
    setContentState({ kind: "pending" });
    try {
      const data = await authFetch<unknown>("/api/v1/me/profile", {
        method: "PATCH",
        body: JSON.stringify({ show_adult_content: next }),
      });
      await syncUser(data, { showAdultContent: next });
      setContentState({
        kind: "success",
        message: next
          ? id
            ? "Cerita dewasa (18+) sekarang ditampilkan."
            : "Adult stories (18+) are now shown."
          : id
            ? "Cerita dewasa (18+) sekarang disembunyikan."
            : "Adult stories (18+) are now hidden.",
      });
    } catch (err) {
      setShowAdult(!next);
      setContentState({
        kind: "error",
        message:
          err instanceof ApiError && (err.status === 404 || err.status === 501)
            ? id
              ? "Fitur ini belum tersedia di server. Coba lagi nanti."
              : "This feature is not available on the server yet. Please try again later."
            : id
              ? "Gagal menyimpan. Periksa koneksimu lalu coba lagi."
              : "Could not save. Check your connection and try again.",
      });
    }
  };

  const submitEmail = async (e: FormEvent) => {
    e.preventDefault();
    const next = email.trim();
    if (!user || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setEmailState({
        kind: "error",
        message: id ? "Alamat email tidak valid." : "That email address is invalid.",
      });
      return;
    }
    if (next === user.email) {
      setEmailState({
        kind: "error",
        message: id
          ? "Email baru sama dengan email saat ini."
          : "The new email is the same as your current one.",
      });
      return;
    }
    setEmailState({ kind: "pending" });
    try {
      const data = await authFetch<unknown>("/api/v1/me/email", {
        method: "PATCH",
        body: JSON.stringify({ email: next, current_password: emailPassword }),
      });
      await syncUser(data, { email: next });
      setEmailPassword("");
      setEmailState({
        kind: "success",
        message: id
          ? "Email tersimpan. Pakai email baru ini untuk masuk berikutnya."
          : "Email saved. Use this new email the next time you sign in.",
      });
    } catch (err) {
      setEmailState({ kind: "error", message: errorMessage(err) });
    }
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setPasswordState({
        kind: "error",
        message: id
          ? "Kata sandi baru minimal 8 karakter."
          : "New password needs at least 8 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordState({
        kind: "error",
        message: id
          ? "Konfirmasi kata sandi tidak sama."
          : "Password confirmation does not match.",
      });
      return;
    }
    setPasswordState({ kind: "pending" });
    try {
      await authFetch<unknown>("/api/v1/me/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordState({
        kind: "success",
        message: id
          ? "Kata sandi diganti. Sesi lain mungkin diminta masuk ulang."
          : "Password changed. Other sessions may be asked to sign in again.",
      });
    } catch (err) {
      setPasswordState({ kind: "error", message: errorMessage(err) });
    }
  };

  if (loading) {
    return <LoadingState label={t.settingsLoading} className="py-10" />;
  }

  if (!user) {
    return (
      <StateBlock
        kind="login"
        title={id ? "Pengaturan Akun" : "Account Settings"}
        description={
          id
            ? "Masuk dulu untuk mengubah nama tampilan, email, dan kata sandimu."
            : "Sign in first to change your display name, email, and password."
        }
        className="mx-auto my-16 max-w-md"
        primary={{
          label: id ? "Masuk" : "Log in",
          href: `/login?next=${encodeURIComponent(withLocale("/pengaturan", lang))}`,
        }}
      />
    );
  }

  return (
    <div className="pb-4 pt-8">
      <PageHeader
        title={id ? "Pengaturan Akun" : "Account Settings"}
        sub={
          id
            ? "Nama tampilan yang dilihat pembaca, email untuk masuk, dan kata sandimu."
            : "The display name readers see, the email you sign in with, and your password."
        }
      />

      {user.emailVerified === false && (
        <Alert tone="info" className="mt-6">
          <p className="break-words">
            {`${t.verifyEmailUnverified} `}
            {t.verifyEmailNotice.replace("{email}", user.email)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={verifyState.kind === "pending"}
              onClick={async () => {
                setVerifyState({ kind: "pending" });
                try {
                  const res = await resendVerification();
                  if (res.emailVerified) {
                    updateUser({ ...user, emailVerified: true });
                    setVerifyState({
                      kind: "success",
                      message: t.verifyEmailAlready,
                    });
                  } else {
                    setDevVerifyToken(res.verificationToken ?? null);
                    setVerifyState({
                      kind: "success",
                      message: t.verifyEmailResent,
                    });
                  }
                } catch {
                  setVerifyState({ kind: "error", message: t.authError });
                }
              }}
              className="aks-btn-primary"
            >
              {verifyState.kind === "pending"
                ? t.submitting
                : t.verifyEmailResend}
            </button>
            {devVerifyToken && (
              <Link
                href={`/verify-email?token=${encodeURIComponent(devVerifyToken)}`}
                className="aks-btn-secondary"
              >
                {t.verifyEmailTitle} (dev)
              </Link>
            )}
          </div>
          <StateNote state={verifyState} />
        </Alert>
      )}

      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-14">
        <nav
          aria-label={id ? "Bagian pengaturan" : "Settings sections"}
          className="lg:sticky lg:top-24 lg:self-start"
        >
          <ol className="grid grid-cols-2 gap-x-6 border-t border-ink/10 dark:border-white/10 lg:grid-cols-1">
            {(
              [
                ["tampilan", id ? "Tampilan" : "Appearance"],
                ["konten", id ? "Konten" : "Content"],
                ["profil", t.settingsProfile],
                // Staff are console-only: creator profiles and
                // avatar/banner saves 403 for them, so neither the
                // nav entry nor the forms render (audit 2026-12-24).
                ...(isAdminRole(user.role)
                  ? []
                  : [["profil-kreator", id ? "Profil Kreator" : "Creator Profiles"]] as const),
                ["email", "Email"],
                ["kata-sandi", t.settingsPassword],
                ["data-saya", id ? "Data Saya" : "My Data"],
              ] as const
            ).map(([secId, label], i) => (
              <li
                key={secId}
                className="border-b border-ink/[0.07] dark:border-white/[0.07]"
              >
                <a
                  href={`#${secId}`}
                  className="group flex min-h-[44px] items-baseline gap-2.5 px-1 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-ink/[0.03] hover:text-ice-deep dark:text-white/75 dark:hover:bg-white/[0.04] dark:hover:text-ice-bright"
                >
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-xs font-semibold tabular-nums text-ink/40 dark:text-white/40"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 break-words underline-offset-4 group-hover:underline">
                    {label}
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0">
      <Section
        id="tampilan"
        title={id ? "Tampilan" : "Appearance"}
        hint={
          id
            ? "Tema dan bahasa antarmuka di perangkat ini."
            : "Theme and interface language on this device."
        }
      >
        <div className="flex min-h-[48px] items-center justify-between gap-3 border-b aks-divider py-2">
          <span className="aks-h3 min-w-0">
            {id ? "Tema" : "Theme"}
          </span>
          <span className="shrink-0">
            <ThemeToggle />
          </span>
        </div>
        <div className="flex min-h-[48px] items-center justify-between gap-3 border-b aks-divider py-2">
          <span className="aks-h3 min-w-0">
            {t.languageLabel}
          </span>
          <select
            aria-label={t.languageLabel}
            value={lang}
            onChange={(e) => setLang(e.target.value as UiLanguage)}
            className="aks-input min-h-[44px] w-auto shrink-0 font-semibold"
          >
            {uiLanguages.map((option) => (
              <option key={option.code} value={option.code}>
                {option.nativeName}
              </option>
            ))}
          </select>
        </div>
      </Section>

      <Section
        id="konten"
        title={id ? "Konten" : "Content"}
        hint={
          id
            ? "Secara bawaan, cerita berlabel 18+ tidak tampil di katalog, pencarian, dan halaman detail. Aktifkan hanya bila kamu sudah cukup umur dan ingin melihatnya."
            : "Stories rated 18+ are hidden from the catalog, search, and detail pages by default. Turn this on only if you are of age and want to see them."
        }
      >
        <button
          type="button"
          role="switch"
          aria-checked={showAdult}
          aria-label={
            id ? "Tampilkan cerita dewasa (18+)" : "Show adult stories (18+)"
          }
          disabled={contentState.kind === "pending"}
          onClick={() => void toggleShowAdult()}
          className="flex min-h-[48px] w-full items-center justify-between gap-3 border-y aks-divider px-1 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice disabled:opacity-60"
        >
          <span className="aks-h3 min-w-0">
            {id ? "Tampilkan cerita dewasa (18+)" : "Show adult stories (18+)"}
            <span className="aks-meta mt-0.5 block font-medium">
              {id
                ? "Nonaktif secara bawaan; cerita 18+ tidak tampil sampai kamu mengaktifkannya."
                : "Off by default; 18+ stories do not appear until you turn this on."}
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
              showAdult
                ? "bg-ice-calm dark:bg-ice-calmDark"
                : "bg-ink/20 dark:bg-white/20"
            }`}
          >
            <span
              className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
                showAdult ? "left-[22px]" : "left-0.5"
              }`}
            />
          </span>
        </button>
        <StateNote state={contentState} />
      </Section>

      <Section
        id="profil"
        title={t.settingsProfile}
        hint={
          id
            ? "Banner, foto, nama pena, bio, dan tautan tampil di profil publikmu. Username tidak bisa diganti; nomor telepon hanya untuk akunmu."
            : "Your banner, photo, pen name, bio, and links appear on your public profile. Username cannot be changed; your phone number stays private."
        }
      >

        {!isAdminRole(user.role) && (
        <>
{/* Profile banner: landscape header image on the public
            profile + dropdown card. Preview before save; ideal
            1920x480, minimum 960x240, centre safe area. */}
        <div className="mb-6">
          <div className="relative overflow-hidden rounded-2xl bg-ice-calmHover">
            {bannerDraft || resolveCoverUrl(user.bannerUrl) ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={bannerDraft?.preview ?? resolveCoverUrl(user.bannerUrl) ?? ""}
                alt={id ? "Banner profil" : "Profile banner"}
                className="aspect-[4/1] w-full object-cover"
              />
            ) : (
              <div aria-hidden="true" className="relative aspect-[4/1] w-full">
                <span className="absolute -right-8 -top-12 h-36 w-36 rounded-full bg-ice/40 blur-2xl" />
                <span className="absolute -bottom-12 left-12 h-28 w-28 rounded-full bg-ice-bright/25 blur-2xl" />
              </div>
            )}
          </div>
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label={id ? "Unggah banner profil" : "Upload profile banner"}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                setBannerState({ kind: "error", message: id ? "Banner harus JPG, PNG, atau WebP." : "Banner must be JPG, PNG, or WebP." });
                return;
              }
              if (file.size > 5 * 1024 * 1024) {
                setBannerState({ kind: "error", message: id ? "Banner maksimal 5 MB." : "Banner must be at most 5 MB." });
                return;
              }
              const preview = URL.createObjectURL(file);
              const probe = new Image();
              probe.onload = () => {
                if (probe.naturalWidth < 960 || probe.naturalHeight < 240) {
                  URL.revokeObjectURL(preview);
                  setBannerState({
                    kind: "error",
                    message: id
                      ? `Banner terlalu kecil (${probe.naturalWidth}x${probe.naturalHeight}). Minimum 960x240, ideal 1920x480.`
                      : `Banner is too small (${probe.naturalWidth}x${probe.naturalHeight}). Minimum 960x240, ideally 1920x480.`,
                  });
                  return;
                }
                setBannerState(IDLE);
                setBannerDraft({ file, preview });
              };
              probe.onerror = () => {
                URL.revokeObjectURL(preview);
                setBannerState({ kind: "error", message: id ? "File gambar tidak terbaca." : "That image file could not be read." });
              };
              probe.src = preview;
            }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {bannerDraft ? (
              <>
                <button
                  type="button"
                  disabled={bannerState.kind === "pending"}
                  className="aks-btn-primary"
                  onClick={async () => {
                    const form = new FormData();
                    form.append("banner", bannerDraft.file);
                    setBannerState({ kind: "pending" });
                    try {
                      const data = await authFetch<unknown>("/api/v1/me/banner", {
                        method: "POST",
                        body: form,
                      });
                      await syncUser(data, {});
                      setBannerDraft(null);
                      setBannerState({
                        kind: "success",
                        message: id ? "Banner profil tersimpan." : "Profile banner saved.",
                      });
                    } catch (err) {
                      setBannerState({ kind: "error", message: errorMessage(err) });
                    }
                  }}
                >
                  {bannerState.kind === "pending"
                    ? id ? "Menyimpan…" : "Saving…"
                    : id ? "Simpan Banner" : "Save Banner"}
                </button>
                <button
                  type="button"
                  disabled={bannerState.kind === "pending"}
                  className="aks-btn-ghost"
                  onClick={() => setBannerDraft(null)}
                >
                  {id ? "Batal" : "Cancel"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={bannerState.kind === "pending"}
                  onClick={() => bannerInputRef.current?.click()}
                  className="aks-btn-secondary"
                >
                  {user.bannerUrl
                    ? id ? "Ganti Banner" : "Change Banner"
                    : id ? "Unggah Banner" : "Upload Banner"}
                </button>
                {user.bannerUrl && (
                  <button
                    type="button"
                    disabled={bannerState.kind === "pending"}
                    className="aks-btn-ghost"
                    onClick={async () => {
                      setBannerState({ kind: "pending" });
                      try {
                        const data = await authFetch<unknown>("/api/v1/me/banner", {
                          method: "DELETE",
                        });
                        await syncUser(data, { bannerUrl: null });
                        setBannerState({
                          kind: "success",
                          message: id ? "Banner profil dihapus." : "Profile banner removed.",
                        });
                      } catch (err) {
                        setBannerState({ kind: "error", message: errorMessage(err) });
                      }
                    }}
                  >
                    {id ? "Hapus Banner" : "Remove Banner"}
                  </button>
                )}
              </>
            )}
          </div>
          <p className="aks-meta mt-2">
            {id
              ? "JPG, PNG, WebP · maks. 5 MB · ideal 1920x480, minimum 960x240 · subjek utama di tengah, tepi bisa terpotong di HP."
              : "JPG, PNG, WebP · max 5 MB · ideally 1920x480, minimum 960x240 · keep the subject centred, edges may crop on phones."}
          </p>
          <StateNote state={bannerState} />
        </div>

                </>
        )}

        {!isAdminRole(user.role) && (
        <>
{/* HP: avatar keeps its size, upload/remove buttons keep a
            real basis beside it (or wrap as one full row below)
            instead of squeezing/floating. */}
        <div className="mb-6 flex flex-wrap items-center gap-4">
          {resolveCoverUrl(user.avatarUrl) ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={resolveCoverUrl(user.avatarUrl) ?? ""}
              alt={id ? "Foto profil" : "Profile photo"}
              className="h-20 w-20 shrink-0 rounded-full border aks-divider object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-ice-soft font-reader text-3xl font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
            >
              {(penName.trim() || displayName.trim() || "?")[0]?.toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1 basis-44">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label={id ? "Unggah foto profil" : "Upload profile photo"}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                  setAvatarState({
                    kind: "error",
                    message: id ? "Foto maksimal 5 MB." : "Photo must be at most 5 MB.",
                  });
                  return;
                }
                const form = new FormData();
                form.append("avatar", file);
                setAvatarState({ kind: "pending" });
                try {
                  const data = await authFetch<unknown>("/api/v1/me/avatar", {
                    method: "POST",
                    body: form,
                  });
                  await syncUser(data, {});
                  setAvatarState({
                    kind: "success",
                    message: id ? "Foto profil tersimpan." : "Profile photo saved.",
                  });
                } catch (err) {
                  setAvatarState({ kind: "error", message: errorMessage(err) });
                }
              }}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={avatarState.kind === "pending"}
                onClick={() => avatarInputRef.current?.click()}
                className="aks-btn-secondary"
              >
                {avatarState.kind === "pending"
                  ? id
                    ? "Mengunggah…"
                    : "Uploading…"
                  : user.avatarUrl
                    ? id
                      ? "Ganti Foto"
                      : "Change Photo"
                    : id
                      ? "Unggah Foto"
                      : "Upload Photo"}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarState.kind === "pending"}
                  onClick={async () => {
                    setAvatarState({ kind: "pending" });
                    try {
                      const data = await authFetch<unknown>("/api/v1/me/avatar", {
                        method: "DELETE",
                      });
                      await syncUser(data, { avatarUrl: null });
                      setAvatarState({
                        kind: "success",
                        message: id ? "Foto profil dihapus." : "Profile photo removed.",
                      });
                    } catch (err) {
                      setAvatarState({ kind: "error", message: errorMessage(err) });
                    }
                  }}
                  className="aks-btn-ghost"
                >
                  {id ? "Hapus Foto" : "Remove Photo"}
                </button>
              )}
            </div>
            <p className="aks-meta mt-2">JPG, PNG, WebP · maks. 5 MB</p>
            <StateNote state={avatarState} />
          </div>
        </div>

                </>
        )}

        <dl className="mb-6 grid grid-cols-4 gap-2 border-y aks-divider py-4 text-center sm:gap-3">
          {[
            [user.stats?.followers ?? 0, id ? "Pengikut" : "Followers"],
            [user.stats?.following ?? 0, id ? "Mengikuti" : "Following"],
            [user.stats?.likes ?? 0, id ? "Suka" : "Likes"],
            [user.stats?.novels ?? 0, id ? "Novel" : "Novels"],
          ].map(([value, label]) => (
            <div key={String(label)} className="min-w-0">
              <dd className="aks-stat-num">{Number(value).toLocaleString(id ? "id-ID" : "en-US")}</dd>
              <dt className="aks-stat-label break-words">{label}</dt>
            </div>
          ))}
        </dl>

        <form onSubmit={submitProfile} noValidate>
          <label htmlFor="settings-display-name" className="aks-label">
            {id ? "Nama tampilan" : "Display name"}
          </label>
          <input
            id="settings-display-name"
            className="aks-input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            autoComplete="name"
            maxLength={80}
            disabled={profileState.kind === "pending"}
          />

          <label htmlFor="settings-pen-name" className="aks-label mt-4">
            {id ? "Nama pena" : "Pen name"}
          </label>
          <input
            id="settings-pen-name"
            className="aks-input"
            value={penName}
            onChange={(e) => setPenName(e.target.value)}
            placeholder={id ? "Nama yang tampil sebagai penulis" : "Name shown as the author"}
            maxLength={80}
            disabled={profileState.kind === "pending"}
          />

          <label htmlFor="settings-username" className="aks-label mt-4">
            Username
          </label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45 dark:text-white/45">@</span>
            <input
              id="settings-username"
              className="aks-input pl-8 opacity-60"
              value={username}
              readOnly
              aria-readonly="true"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              aria-describedby="settings-username-status"
              disabled
            />
          </div>
          <p id="settings-username-status" className="aks-meta mt-1.5">
            {id
              ? "Username tidak bisa diganti."
              : "Username cannot be changed."}
          </p>

          <label htmlFor="settings-bio" className="aks-label mt-4">
            Bio
          </label>
          <textarea
            id="settings-bio"
            className="aks-input min-h-28 resize-y"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={id ? "Ceritakan sedikit tentang dirimu…" : "Tell readers a little about yourself…"}
            maxLength={500}
            disabled={profileState.kind === "pending"}
          />
          <p className="aks-meta mt-1 text-right tabular-nums">{bio.length}/500</p>

          <label htmlFor="settings-phone" className="aks-label mt-4">
            {id ? "Nomor telepon" : "Phone number"}
          </label>
          <input
            id="settings-phone"
            type="tel"
            inputMode="tel"
            className="aks-input"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder="+6281234567890"
            autoComplete="tel"
            maxLength={20}
            disabled={profileState.kind === "pending"}
          />
          <p className="aks-meta mt-1.5">
            {id
              ? "Hanya untuk akunmu, tidak tampil di profil publik. Boleh dikosongkan."
              : "Private to your account, never shown on your public profile. You may leave it empty."}
          </p>

          {(
            [
              ["website", id ? "Situs web" : "Website", "https://…"],
              ["instagram", "Instagram", "https://instagram.com/…"],
              ["x", "X", "https://x.com/…"],
              ["tiktok", "TikTok", "https://tiktok.com/@…"],
              ["youtube", "YouTube", "https://youtube.com/@…"],
              ["facebook", "Facebook", "https://facebook.com/…"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key}>
              <label htmlFor={`settings-social-${key}`} className="aks-label mt-4">
                {label}
              </label>
              <input
                id={`settings-social-${key}`}
                type="url"
                inputMode="url"
                className="aks-input"
                value={socialLinks[key] ?? ""}
                onChange={(e) =>
                  setSocialLinks((prev) => ({ ...prev, [key]: e.target.value }))
                }
                placeholder={placeholder}
                maxLength={2048}
                disabled={profileState.kind === "pending"}
              />
            </div>
          ))}

          <button
            type="submit"
            disabled={profileState.kind === "pending"}
            className="aks-btn-primary mt-5"
          >
            {profileState.kind === "pending"
              ? id
                ? "Menyimpan…"
                : "Saving…"
              : id
                ? "Simpan Profil"
                : "Save Profile"}
          </button>
          <StateNote state={profileState} />
        </form>
      </Section>

      {!isAdminRole(user.role) && (
      <Section
        id="profil-kreator"
        wide
        title={id ? "Profil Kreator" : "Creator Profiles"}
        hint={
          id
            ? "Profil Editor, Translator, Ilustrator, dan Voice Over diatur di sini. Studio fokus buat kerja saja."
            : "Editor, Translator, Illustrator, and Voice Over profiles live here. Studio stays focused on work."
        }
      >
        <RoleProfileSettings />
      </Section>
      )}

      <Section
        id="email"
        title="Email"
        hint={
          id
            ? "Email dipakai untuk masuk. Menggantinya perlu kata sandi saat ini."
            : "Your email is how you sign in. Changing it needs your current password."
        }
      >
        <form onSubmit={submitEmail} noValidate>
          <label htmlFor="settings-email" className="aks-label">
            {id ? "Email baru" : "New email"}
          </label>
          <input
            id="settings-email"
            type="email"
            className="aks-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            disabled={emailState.kind === "pending"}
          />
          <label htmlFor="settings-email-password" className="aks-label mt-4">
            {id ? "Kata sandi saat ini" : "Current password"}
          </label>
          <input
            id="settings-email-password"
            type="password"
            className="aks-input"
            value={emailPassword}
            onChange={(e) => setEmailPassword(e.target.value)}
            autoComplete="current-password"
            disabled={emailState.kind === "pending"}
          />
          <button
            type="submit"
            disabled={
              emailState.kind === "pending" ||
              email.trim() === user.email ||
              emailPassword.length === 0
            }
            className="aks-btn-primary mt-4"
          >
            {emailState.kind === "pending"
              ? id
                ? "Menyimpan…"
                : "Saving…"
              : id
                ? "Ganti Email"
                : "Change Email"}
          </button>
          <StateNote state={emailState} />
        </form>
      </Section>

      <Section
        id="kata-sandi"
        title={t.settingsPassword}
        hint={
          id
            ? "Minimal 8 karakter. Jangan pakai kata sandi yang sama dengan layanan lain."
            : "At least 8 characters. Do not reuse a password from another service."
        }
      >
        <form onSubmit={submitPassword} noValidate>
          <label htmlFor="settings-current-password" className="aks-label">
            {id ? "Kata sandi saat ini" : "Current password"}
          </label>
          <input
            id="settings-current-password"
            type="password"
            className="aks-input"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            disabled={passwordState.kind === "pending"}
          />
          <label htmlFor="settings-new-password" className="aks-label mt-4">
            {id ? "Kata sandi baru" : "New password"}
          </label>
          <input
            id="settings-new-password"
            type="password"
            className="aks-input"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            disabled={passwordState.kind === "pending"}
          />
          <label htmlFor="settings-confirm-password" className="aks-label mt-4">
            {id ? "Ulangi kata sandi baru" : "Repeat new password"}
          </label>
          <input
            id="settings-confirm-password"
            type="password"
            className="aks-input"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            disabled={passwordState.kind === "pending"}
          />
          <button
            type="submit"
            disabled={
              passwordState.kind === "pending" ||
              currentPassword.length === 0 ||
              newPassword.length === 0 ||
              confirmPassword.length === 0
            }
            className="aks-btn-primary mt-4"
          >
            {passwordState.kind === "pending"
              ? id
                ? "Menyimpan…"
                : "Saving…"
              : id
                ? "Ganti Kata Sandi"
                : "Change Password"}
          </button>
          <StateNote state={passwordState} />
        </form>
      </Section>

      <Section
        id="data-saya"
        title={id ? "Data Saya" : "My Data"}
        hint={
          id
            ? "Unduh salinan data akunmu — profil, Perpustakaan, koleksi baca, progres, suka, komentar, dan riwayat koin — dalam satu berkas JSON. Kata sandi, token, dan tujuan pembayaran tidak pernah disertakan."
            : "Download a copy of your account data — profile, Library, reading lists, progress, likes, comments, and coin history — as one JSON file. Passwords, tokens, and payout destinations are never included."
        }
      >
        <button
          type="button"
          disabled={exportState.kind === "pending"}
          onClick={() => {
            setExportState({ kind: "pending" });
            downloadMyDataExport()
              .then(({ blob, filename }) => {
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = filename;
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                setExportState({
                  kind: "success",
                  message: id
                    ? "Berkas datamu sudah diunduh."
                    : "Your data file has been downloaded.",
                });
              })
              .catch(() =>
                setExportState({
                  kind: "error",
                  message: id
                    ? "Gagal mengunduh data. Coba lagi nanti."
                    : "Could not download your data. Please try again shortly.",
                }),
              );
          }}
          className="aks-btn-primary"
        >
          {exportState.kind === "pending"
            ? id
              ? "Menyiapkan…"
              : "Preparing…"
            : id
              ? "Unduh Data Saya (JSON)"
              : "Download My Data (JSON)"}
        </button>
        <StateNote state={exportState} />
      </Section>
        </div>
      </div>
    </div>
  );
}
