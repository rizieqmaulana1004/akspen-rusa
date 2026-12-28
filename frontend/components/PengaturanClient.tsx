"use client";

// /pengaturan — account settings: display name, email, password.
// Endpoints (backend): PATCH /api/v1/me/profile,
// PATCH /api/v1/me/email, POST /api/v1/me/change-password.
// Coded defensively: every form has its own pending/success/error
// state, a 404/501 reads as "not available on the server yet"
// instead of a raw failure, and the local session user is refreshed
// from the response when it carries one (fetchMe as fallback).

import Link from "@/components/LocaleLink";
import { PasswordInput } from "@/components/PasswordInput";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  authFetch,
  downloadMyDataExport,
  fetchMe,
  resendVerification,
  resolveCoverUrl,
  toRole,
  type User,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ModalShell } from "@/components/ModalShell";
import { deleteMyAccount } from "@/lib/platformApi";
import { imageStorageErrorMessage } from "@/lib/chapterImage";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ConfirmDialog";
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
  if (displayName === null && email === null) {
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
    showAdultContent: fallback.showAdultContent,
    pendingEmail:
      typeof raw.pending_email === "string" || raw.pending_email === null
        ? (raw.pending_email as string | null)
        : typeof raw.pendingEmail === "string" || raw.pendingEmail === null
          ? (raw.pendingEmail as string | null)
          : fallback.pendingEmail,
    mustChangePassword:
      typeof raw.must_change_password === "boolean"
        ? raw.must_change_password
        : fallback.mustChangePassword,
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
    <section id={id} className="scroll-mt-28 border-t aks-divider py-8 first:border-t-0 first:pt-2">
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
  const { t, lang } = useI18n();
  const id = lang === "id";
  const { user, loading, updateUser, logout } = useAuth();
  const router = useRouter();
  const confirm = useConfirm();
  useEffect(() => {
    document.title = `${t.tabSettings} — AKSPEN RUSA`;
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
  // Avatar dipilih dulu, dipratinjau, baru disimpan (sama kayak
  // banner) — tidak langsung terunggah saat file dipilih.
  const [avatarDraft, setAvatarDraft] = useState<{ file: File; preview: string } | null>(null);
  useEffect(() => () => {
    if (avatarDraft) URL.revokeObjectURL(avatarDraft.preview);
  }, [avatarDraft]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteState, setDeleteState] = useState<FormState>(IDLE);

  const [email, setEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailState, setEmailState] = useState<FormState>(IDLE);
  const [pendingEmailState, setPendingEmailState] = useState<FormState>(IDLE);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordState, setPasswordState] = useState<FormState>(IDLE);
  const [verifyState, setVerifyState] = useState<FormState>(IDLE);
  const [exportState, setExportState] = useState<FormState>(IDLE);
  const [devVerifyToken, setDevVerifyToken] = useState<string | null>(null);

  // Bookmark lama ?section=profil / #profil mendarat di section
  // Profil sesudah sesi termuat — anchor bawaan browser gagal
  // karena section belum render saat load. (Profil role
  // creator lain sudah tidak ada di AKSPEN; bookmark lamanya
  // tidak menunjuk ke mana-mana.)
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const section = params.get("section");
    const hash = window.location.hash.replace("#", "");
    const target =
      section === "profil" || section === "profile" || hash === "profil"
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
      // Email baru mulai kosong: labelnya "Email baru", jadi
      // isinya jangan email lama (email saat ini ditampilkan
      // terpisah di section Email).
      setEmail("");
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const errorMessage = (err: unknown): string => {
    if (err instanceof ApiError) {
      if (err.status === 404 || err.status === 501) {
        return id
          ? "Fitur ini belum tersedia di server. Coba lagi nanti."
          : "This feature is not available on the server yet. Please try again later.";
      }
      // Upload avatar/banner: 502 penyimpanan gambar harus jelas
      // (Indonesian), bukan pesan/URL mentah backend.
      const storage = imageStorageErrorMessage(err);
      if (storage) {
        return id
          ? storage
          : "Image storage is having trouble, so the image was not saved. Try again shortly; if it keeps failing, contact an AKSPEN admin.";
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

  // Validasi tautan sosial di sisi UI, sama dengan server:
  // kosong boleh, terisi harus https valid; domain platform
  // dicek longgar (subdomain resmi diterima).
  const SOCIAL_HOSTS: Record<string, string[]> = {
    instagram: ["instagram.com"],
    x: ["x.com", "twitter.com"],
    tiktok: ["tiktok.com"],
    youtube: ["youtube.com", "youtu.be"],
    facebook: ["facebook.com", "fb.com"],
  };
  const socialError = (key: string, value: string): string | null => {
    const v = value.trim();
    if (!v) return null;
    let url: URL;
    try {
      url = new URL(v);
    } catch {
      return id ? "Tautan harus alamat https yang valid, contoh https://instagram.com/namamu." : "Link must be a valid https URL.";
    }
    if (url.protocol !== "https:") {
      return id ? "Tautan harus diawali https://." : "Link must start with https://.";
    }
    const hosts = SOCIAL_HOSTS[key];
    if (hosts && !hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
      return id ? `Tautan ini harus dari ${hosts[0]}.` : `This link must be from ${hosts[0]}.`;
    }
    return null;
  };
  const socialErrors = Object.fromEntries(
    Object.entries(socialLinks)
      .map(([key, value]) => [key, socialError(key, value)])
      .filter(([, err]) => err !== null),
  ) as Record<string, string>;
  // Dirty profil: bandingkan isian dengan data sesi terakhir.
  const profileDirty = Boolean(user) && (
    displayName !== user!.displayName ||
    penName !== (user!.penName ?? "") ||
    bio !== (user!.bio ?? "") ||
    phoneNumber !== (user!.phoneNumber ?? "") ||
    JSON.stringify(Object.fromEntries(Object.entries(socialLinks).filter(([, v]) => v.trim() !== ""))) !==
      JSON.stringify(user!.socialLinks ?? {}) ||
    avatarDraft !== null ||
    bannerDraft !== null
  );
  useEffect(() => {
    if (!profileDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [profileDirty]);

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
    const firstSocialError = Object.values(socialErrors)[0];
    if (firstSocialError) {
      setProfileState({ kind: "error", message: firstSocialError });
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
      // Email utama belum berganti: alamat baru menunggu
      // verifikasi di inbox barunya (pending_email).
      await syncUser(data, { pendingEmail: next });
      setEmail("");
      setEmailPassword("");
      setEmailState({
        kind: "success",
        message: id
          ? `Tautan verifikasi dikirim ke ${next}. Email utamamu tetap ${user.email} sampai tautan itu dipakai.`
          : `A verification link was sent to ${next}. Your main email stays ${user.email} until that link is used.`,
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
      if (user?.mustChangePassword) {
        updateUser({ ...user, mustChangePassword: false });
      }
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
            ? "Nama tampilan yang dilihat member lain, email untuk masuk, dan kata sandimu."
            : "The display name other members see, the email you sign in with, and your password."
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
                ["profil", t.settingsProfile],
                ["email", "Email"],
                ["kata-sandi", t.settingsPassword],
                ["data-saya", id ? "Data Saya" : "My Data"],
                ["hapus-akun", t.deleteAccount],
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
            ? "Tema antarmuka di perangkat ini."
            : "Interface theme on this device."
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
                      const ok = await confirm(
                        id
                          ? "Hapus banner profil? Banner yang sekarang akan hilang dari profil publikmu."
                          : "Remove your profile banner? The current banner will disappear from your public profile.",
                        {
                          destructive: true,
                          title: id ? "Hapus Banner" : "Remove Banner",
                          confirmLabel: id ? "Hapus" : "Remove",
                        },
                      );
                      if (!ok) return;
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

        <>
{/* HP: avatar keeps its size, upload/remove buttons keep a
            real basis beside it (or wrap as one full row below)
            instead of squeezing/floating. */}
        <div className="mb-6 flex flex-wrap items-center gap-4">
          {avatarDraft || resolveCoverUrl(user.avatarUrl) ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={avatarDraft?.preview ?? resolveCoverUrl(user.avatarUrl) ?? ""}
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
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
                  setAvatarState({
                    kind: "error",
                    message: id ? "Foto harus JPG, PNG, atau WebP." : "Photo must be JPG, PNG, or WebP.",
                  });
                  return;
                }
                if (file.size > 5 * 1024 * 1024) {
                  setAvatarState({
                    kind: "error",
                    message: id ? "Foto maksimal 5 MB." : "Photo must be at most 5 MB.",
                  });
                  return;
                }
                setAvatarState(IDLE);
                setAvatarDraft({ file, preview: URL.createObjectURL(file) });
              }}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={avatarState.kind === "pending"}
                onClick={() => avatarInputRef.current?.click()}
                className="aks-btn-secondary"
              >
                {user.avatarUrl || avatarDraft
                  ? id
                    ? "Ganti Foto Profil"
                    : "Change Profile Photo"
                  : id
                    ? "Unggah Foto Profil"
                    : "Upload Profile Photo"}
              </button>
              {avatarDraft ? (
                <>
                  <button
                    type="button"
                    disabled={avatarState.kind === "pending"}
                    onClick={async () => {
                      const form = new FormData();
                      form.append("avatar", avatarDraft.file);
                      setAvatarState({ kind: "pending" });
                      try {
                        const data = await authFetch<unknown>("/api/v1/me/avatar", {
                          method: "POST",
                          body: form,
                        });
                        await syncUser(data, {});
                        setAvatarDraft(null);
                        setAvatarState({
                          kind: "success",
                          message: id ? "Foto profil tersimpan." : "Profile photo saved.",
                        });
                      } catch (err) {
                        setAvatarState({ kind: "error", message: errorMessage(err) });
                      }
                    }}
                    className="aks-btn-primary"
                  >
                    {avatarState.kind === "pending"
                      ? id ? "Mengunggah…" : "Uploading…"
                      : id ? "Simpan Foto Profil" : "Save Profile Photo"}
                  </button>
                  <button
                    type="button"
                    disabled={avatarState.kind === "pending"}
                    onClick={() => setAvatarDraft(null)}
                    className="aks-btn-ghost"
                  >
                    {t.cancel}
                  </button>
                </>
              ) : null}
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarState.kind === "pending"}
                  onClick={async () => {
                    const ok = await confirm(
                      id
                        ? "Hapus foto profil? Foto yang sekarang akan hilang dari profil publikmu."
                        : "Remove your profile photo? The current photo will disappear from your public profile.",
                      {
                        destructive: true,
                        title: id ? "Hapus Foto" : "Remove Photo",
                        confirmLabel: id ? "Hapus" : "Remove",
                      },
                    );
                    if (!ok) return;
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
                  {id ? "Hapus Foto Profil" : "Remove Profile Photo"}
                </button>
              )}
            </div>
            <p className="aks-meta mt-2">JPG, PNG, WebP · maks. 5 MB</p>
            <StateNote state={avatarState} />
          </div>
        </div>

        </>

        <dl className="mb-6 grid grid-cols-3 gap-2 border-y aks-divider py-4 text-center sm:gap-3">
          {(
            [
              [user.stats?.practicePassed ?? 0, id ? "Lulus Praktik" : "Practice Passed"],
              [
                user.stats?.practiceRating
                  ? `${Math.round(user.stats.practiceRating)}%`
                  : "—",
                "Rating Penilaian",
              ],
              [user.achievements?.badges.length ?? 0, "Badge Jalur"],
            ] as const
          ).map(([value, label]) => (
            <div key={label} className="min-w-0">
              <dd className="aks-stat-num">
                {typeof value === "string"
                  ? value
                  : value.toLocaleString(id ? "id-ID" : "en-US")}
              </dd>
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
            placeholder={id ? "Ceritakan sedikit tentang dirimu…" : "Tell people a little about yourself…"}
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
                aria-invalid={Boolean(socialErrors[key])}
                aria-describedby={socialErrors[key] ? `settings-social-${key}-error` : undefined}
              />
              {socialErrors[key] ? (
                <p id={`settings-social-${key}-error`} role="alert" className="mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
                  {socialErrors[key]}
                </p>
              ) : null}
            </div>
          ))}

          {profileDirty ? (
            <p role="status" className="mt-5 inline-flex rounded-full bg-warning-soft px-3 py-1.5 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
              {id ? "Ada perubahan profil belum tersimpan." : "You have unsaved profile changes."}
            </p>
          ) : null}
          <div>
          <button
            type="submit"
            disabled={profileState.kind === "pending" || Object.keys(socialErrors).length > 0}
            className="aks-btn-primary mt-3"
          >
            {profileState.kind === "pending"
              ? id
                ? "Menyimpan…"
                : "Saving…"
              : id
                ? "Simpan Profil"
                : "Save Profile"}
          </button>
          </div>
          <StateNote state={profileState} />
        </form>
      </Section>

      <Section
        id="email"
        title="Email"
        hint={
          id
            ? "Email dipakai untuk masuk. Menggantinya perlu kata sandi saat ini dan verifikasi di alamat baru."
            : "Your email is how you sign in. Changing it needs your current password and verification at the new address."
        }
      >
        <p className="aks-meta">
          {id ? "Email saat ini: " : "Current email: "}
          <span className="break-all font-semibold text-ink dark:text-white">
            {user.email}
          </span>
        </p>
        {user.pendingEmail ? (
          <Alert tone="info" className="mt-4">
            <p className="break-words">
              {id
                ? `Permintaan ganti email ke ${user.pendingEmail} menunggu verifikasi. Cek inbox alamat baru itu dan pakai tautannya; sampai saat itu masuk tetap memakai ${user.email}.`
                : `An email change to ${user.pendingEmail} is awaiting verification. Use the link sent to that inbox; until then sign-in still uses ${user.email}.`}
            </p>
            <div className="mt-3">
              <button
                type="button"
                disabled={pendingEmailState.kind === "pending"}
                onClick={async () => {
                  setPendingEmailState({ kind: "pending" });
                  try {
                    await authFetch<unknown>("/api/v1/me/email/pending", {
                      method: "DELETE",
                    });
                    updateUser({ ...user, pendingEmail: null });
                    setPendingEmailState({
                      kind: "success",
                      message: id
                        ? "Permintaan ganti email dibatalkan."
                        : "The email change request was cancelled.",
                    });
                  } catch (err) {
                    setPendingEmailState({
                      kind: "error",
                      message: errorMessage(err),
                    });
                  }
                }}
                className="aks-btn-secondary"
              >
                {pendingEmailState.kind === "pending"
                  ? id
                    ? "Membatalkan…"
                    : "Cancelling…"
                  : id
                    ? "Batalkan Permintaan"
                    : "Cancel Request"}
              </button>
            </div>
          </Alert>
        ) : null}
        <StateNote state={pendingEmailState} />
        <form onSubmit={submitEmail} noValidate className="mt-4">
          <label htmlFor="settings-email" className="aks-label">
            {id ? "Email baru" : "New email"}
          </label>
          <input
            id="settings-email"
            type="email"
            className="aks-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={id ? "nama@email.com" : "name@email.com"}
            autoComplete="email"
            disabled={emailState.kind === "pending"}
          />
          <label htmlFor="settings-email-password" className="aks-label mt-4">
            {id ? "Kata sandi saat ini" : "Current password"}
          </label>
          <PasswordInput
            id="settings-email-password"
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
              email.trim() === "" ||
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
          <PasswordInput
            id="settings-current-password"
            className="aks-input"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            disabled={passwordState.kind === "pending"}
          />
          <label htmlFor="settings-new-password" className="aks-label mt-4">
            {id ? "Kata sandi baru" : "New password"}
          </label>
          <PasswordInput
            id="settings-new-password"
            className="aks-input"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            disabled={passwordState.kind === "pending"}
          />
          <label htmlFor="settings-confirm-password" className="aks-label mt-4">
            {id ? "Ulangi kata sandi baru" : "Repeat new password"}
          </label>
          <PasswordInput
            id="settings-confirm-password"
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
            ? "Unduh salinan data akunmu — profil, progres belajar, hasil praktik, badge, dan komentar — dalam satu berkas JSON. Kata sandi dan token tidak pernah disertakan."
            : "Download a copy of your account data — profile, learning progress, practice results, badges, and comments — as one JSON file. Passwords and tokens are never included."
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

      <Section
        id="hapus-akun"
        title={t.deleteAccount}
        hint={
          id
            ? "Menghapus akun bersifat permanen. Unduh data saya dulu bila masih dibutuhkan."
            : "Deleting your account is permanent. Download your data first if you still need it."
        }
      >
        <button
          type="button"
          onClick={() => { setDeleteState(IDLE); setDeletePassword(""); setDeleteConfirmText(""); setDeleteOpen(true); }}
          className="aks-btn-danger"
        >
          {t.deleteAccount}
        </button>
      </Section>
        </div>
      </div>
      {deleteOpen ? (
        <ModalShell
          label={t.deleteAccount}
          layer="confirm"
          onClose={() => setDeleteOpen(false)}
          closeDisabled={deleteState.kind === "pending"}
        >
          <h2 className="text-lg font-extrabold text-danger dark:text-danger-bright">
            {t.deleteAccount}
          </h2>
          <form
            className="mt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setDeleteState({ kind: "pending" });
              try {
                await deleteMyAccount({
                  password: deletePassword,
                  confirm: deleteConfirmText.trim(),
                });
                await logout().catch(() => undefined);
                router.push("/");
              } catch {
                setDeleteState({ kind: "error", message: t.deleteAccountError });
              }
            }}
          >
            <p className="text-sm leading-6 text-ink/85 dark:text-white/85">
              {id
                ? "Akun, profil, progres belajar, dan karya pribadimu akan dihapus dan tidak bisa dikembalikan."
                : "Your account, profile, learning progress, and private works will be deleted and cannot be restored."}
            </p>
            <label htmlFor="pengaturan-delete-password" className="aks-label mt-4">
              {t.deleteAccountPassword}
            </label>
            <PasswordInput
              id="pengaturan-delete-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              autoComplete="current-password"
              className="aks-input"
            />
            <label htmlFor="pengaturan-delete-confirm" className="aks-label mt-4">
              {t.deleteAccountType}
            </label>
            <input
              id="pengaturan-delete-confirm"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value.toUpperCase())}
              autoComplete="off"
              placeholder="HAPUS"
              className="aks-input uppercase"
            />
            {deleteState.kind === "error" ? (
              <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
                {deleteState.message}
              </p>
            ) : null}
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={deleteState.kind === "pending"}
                onClick={() => setDeleteOpen(false)}
                className="aks-btn-secondary flex-1"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  deleteState.kind === "pending" ||
                  deletePassword.length === 0 ||
                  deleteConfirmText.trim().toUpperCase() !== "HAPUS"
                }
                className="aks-btn-danger-solid flex-1"
              >
                {deleteState.kind === "pending" ? t.submitting : t.deleteAccount}
              </button>
            </div>
          </form>
        </ModalShell>
      ) : null}
    </div>
  );
}
