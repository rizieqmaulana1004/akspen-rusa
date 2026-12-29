"use client";

// Login + register AKSPEN RUSA.
//
// Register (/register) langsung formulir satu langkah: nama
// lengkap, username (cek ketersediaan debounce), email, dan
// kata sandi. Tidak ada pilihan Pembaca/Kreator dan tidak ada
// step pembayaran — AKSPEN RUSA komunitas menulis/bahasa,
// bukan platform komersial. Semua terkirim dalam satu
// POST /api/v1/auth/register; akun baru jadi member biasa
// (account_type "reader" dikirim diam-diam demi kompatibilitas
// backend lama). Masuk dan daftar dengan email + kata sandi,
// atau dengan Google bila backend mengaktifkannya (tombol
// hanya tampil saat GET /api/v1/auth/google/config enabled;
// backend auto-create akun untuk identitas Google baru).
//
// Error klien disimpan sebagai KEY kamus; pesan error dari
// server ditampilkan apa adanya (backend mengirim pesan bahasa
// Indonesia) supaya penyebab gagalnya jelas, bukan generik.

import { PasswordInput } from "@/components/PasswordInput";
import { AuthBackdrop } from "@/components/AuthBackdrop";
import { PageLoader } from "@/components/LogoLoader";
import Link from "@/components/LocaleLink";
import { useRouter, useSearchParams } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  API_URL,
  ApiError,
  checkUsernameAvailable,
  fetchGoogleAuthEnabled,
  resendVerification,
  submitSuspensionAppeal,
} from "@/lib/api";
import { googleErrorMessage, googleStartPath } from "@/lib/googleAuth";
import {
  authErrorField,
  authErrorKey,
  type AuthErrorKey,
} from "@/lib/authErrors";
import { postLoginDestination } from "@/lib/authRedirect";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import {
  FULL_NAME_MAX,
  fullNameProblem,
  isValidUsername,
  normalizeUsername,
  safeNextPath,
} from "@/lib/registerFlow";

type FieldErrorKey = AuthErrorKey | "passwordRequired" | "emailRequired";

interface FieldErrors {
  fullName?: FieldErrorKey;
  username?: FieldErrorKey;
  email?: FieldErrorKey;
  password?: FieldErrorKey;
  confirmPassword?: "passwordMismatch";
}

type UsernameStatus = "idle" | "checking" | "available" | "taken" | "invalid";


/** Debounced username availability (public endpoint). A failed
 *  check (older backend/offline) stays neutral — the register
 *  submit still gets the server's verdict. */
function useUsernameCheck(username: string): UsernameStatus {
  const [status, setStatus] = useState<UsernameStatus>("idle");
  useEffect(() => {
    const candidate = normalizeUsername(username);
    if (candidate === "") {
      setStatus("idle");
      return;
    }
    if (!isValidUsername(candidate)) {
      setStatus("invalid");
      return;
    }
    setStatus("checking");
    let cancelled = false;
    const timer = setTimeout(() => {
      // Timeout 5 detik: cek yang menggantung tidak boleh
      // mengunci tombol Daftar selamanya; server tetap
      // memberi vonis akhir saat submit.
      Promise.race([
        checkUsernameAvailable(candidate),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 5000),
        ),
      ])
        .then((available) => {
          if (!cancelled) setStatus(available ? "available" : "taken");
        })
        .catch(() => {
          if (!cancelled) setStatus("idle");
        });
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username]);
  return status;
}


function FieldError({ id, errorKey }: { id: string; errorKey?: FieldErrorKey | "passwordMismatch" }) {
  const { t } = useI18n();
  if (!errorKey) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 text-sm font-medium text-danger dark:text-danger-bright"
    >
      {errorKey === "emailRequired" ? "Email wajib diisi." : t[errorKey]}
    </p>
  );
}


function ErrorBanner({
  errorKey,
  message,
}: {
  errorKey: AuthErrorKey | null;
  /** Pesan server apa adanya; menang atas errorKey bila ada. */
  message?: string | null;
}) {
  const { t } = useI18n();
  const text = message ?? (errorKey ? t[errorKey] : null);
  if (!text) return null;
  return (
    <p
      role="alert"
      className="aks-alert rounded-[16px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
    >
      {text}
    </p>
  );
}

/** Logo "G" Google empat warna (path resmi Google Identity). */
function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z"
      />
    </svg>
  );
}

/**
 * Tombol Masuk/Daftar dengan Google di bawah tombol utama,
 * dengan pemisah "atau" di antaranya. Hanya tampil bila backend menyatakan Google aktif
 * (GET /api/v1/auth/google/config enabled); belum aktif /
 * gagal cek = tidak tampil sama sekali, form email tetap
 * jalan seperti biasa. Klik = navigasi penuh ke start
 * backend (302 ke Google), bukan fetch.
 */
function GoogleAuthButton({
  mode,
  next,
}: {
  mode: "login" | "register";
  next: string;
}) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchGoogleAuthEnabled().then((ok) => {
      if (!cancelled) setEnabled(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!enabled) return null;
  return (
    <div>
      <div aria-hidden="true" className="mb-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-ink/10 dark:bg-white/10" />
        <span className="text-[12px] font-semibold text-ink/50 dark:text-white/50">
          atau
        </span>
        <span className="h-px flex-1 bg-ink/10 dark:bg-white/10" />
      </div>
      <button
        type="button"
        onClick={() => {
          window.location.assign(`${API_URL}${googleStartPath(next)}`);
        }}
        className="aks-btn-secondary min-h-[52px] w-full bg-white text-[15px] shadow-lift dark:bg-graphite-surface"
      >
        <GoogleMark />
        {mode === "login" ? "Masuk dengan Google" : "Daftar dengan Google"}
      </button>
    </div>
  );
}

function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="aks-auth-shell relative z-10 mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md items-center justify-center px-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:pt-10 lg:pb-14">
      <AuthBackdrop />
      {/* Kartu kaca blur navy-putih ala iPhone, sama seperti
          chrome Panel Admin (.aks-admin-glass): melayang di atas
          backdrop rak buku, masuk dengan fade-rise spring. */}
      <div className="aks-admin-glass aks-panel-in w-full rounded-[28px] p-6 sm:p-8">
        {/* Tanpa logo di kartu: brand sudah tampil di bar atas,
            tidak didobelkan. */}
        <h1 className="aks-page-title text-center text-[28px] sm:text-[32px]">
          {title}
        </h1>
        {subtitle ? (
          <p className="aks-meta mt-2 text-center leading-6">{subtitle}</p>
        ) : null}
        {children}
        <p className="aks-meta mt-6 border-t border-ink/10 pt-5 text-center dark:border-white/10">
          {footer}
        </p>
      </div>
    </div>
  );
}

function UsernameField({
  value,
  onChange,
  error,
  status,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: FieldErrorKey;
  status: UsernameStatus;
}) {
  const { t } = useI18n();
  const statusText =
    status === "checking"
      ? t.usernameChecking
      : status === "available"
        ? t.usernameAvailable
        : status === "taken"
          ? t.usernameTaken
          : status === "invalid"
            ? t.usernameInvalid
            : t.usernameHint;
  const statusClass =
    status === "available"
      ? "text-success dark:text-success-bright"
      : status === "taken" || status === "invalid"
        ? "text-danger dark:text-danger-bright"
        : "";
  return (
    <div>
      <label htmlFor="username" className="aks-label">
        {t.username}
      </label>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45 dark:text-white/45"
        >
          @
        </span>
        <input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/^@/, ""))}
          className="aks-input pl-8"
          aria-invalid={Boolean(error) || status === "taken" || status === "invalid"}
          aria-describedby={error ? "username-error" : "username-status"}
          required
        />
      </div>
      {error ? (
        <FieldError id="username-error" errorKey={error} />
      ) : (
        <p
          id="username-status"
          role="status"
          className={`aks-meta mt-1.5 ${statusClass}`}
        >
          {statusText}
        </p>
      )}
    </div>
  );
}


/** Post-register verification notice (account exists + session
 *  live, email not yet verified) instead of silently landing home. */
function VerifyNotice({ email, next }: { email: string; next: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [resendState, setResendState] = useState<
    "idle" | "pending" | "sent" | "error"
  >("idle");
  const [devVerifyToken, setDevVerifyToken] = useState<string | null>(null);
  return (
    <div className="mt-6 space-y-4">
      <p
        role="status"
        className="border-l-2 border-ice-deep/60 py-1 pl-3 text-sm leading-6 text-ink/80 dark:border-ice-bright/60 dark:text-white/80"
      >
        {t.verifyEmailNotice.replace("{email}", email)}
      </p>
      {resendState === "sent" && (
        <p
          role="status"
          className="text-sm font-medium text-success dark:text-success-bright"
        >
          {t.verifyEmailResent}
        </p>
      )}
      {resendState === "error" && (
        <p
          role="alert"
          className="text-sm font-medium text-danger dark:text-danger-bright"
        >
          {t.authError}
        </p>
      )}
      {devVerifyToken && process.env.NODE_ENV !== "production" && (
        <Link
          href={`/verify-email?token=${encodeURIComponent(devVerifyToken)}&next=${encodeURIComponent(next)}`}
          className="aks-btn-secondary w-full"
        >
          {`${t.verifyEmailTitle} (dev)`}
        </Link>
      )}
      <button
        type="button"
        disabled={resendState === "pending"}
        onClick={async () => {
          setResendState("pending");
          try {
            const res = await resendVerification();
            setDevVerifyToken(res.verificationToken ?? null);
            setResendState("sent");
          } catch {
            setResendState("error");
          }
        }}
        className="aks-btn-secondary w-full"
      >
        {resendState === "pending" ? t.submitting : t.verifyEmailResend}
      </button>
      <button
        type="button"
        onClick={() => {
          router.push(localizedHref(next));
          router.refresh();
        }}
        className="aks-btn-primary w-full"
      >
        {t.backHome}
      </button>
    </div>
  );
}


function LoginForm({
  next,
  googleError,
}: {
  next: string;
  /** Kode ?google_error= dari callback Google, bila ada. */
  googleError: string | null;
}) {
  const { t } = useI18n();
  const { login } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [appealMessage, setAppealMessage] = useState("");
  const [appealState, setAppealState] = useState<
    "idle" | "sending" | "sent" | "failed"
  >("idle");

  useEffect(() => {
    document.title = `${t.tabLogin} — AKSPEN RUSA`;
  }, [t]);

  async function onAppeal() {
    if (appealMessage.trim().length < 10) return;
    setAppealState("sending");
    try {
      await submitSuspensionAppeal(email.trim(), password, appealMessage.trim());
      setAppealState("sent");
    } catch {
      setAppealState("failed");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const errors: FieldErrors = {};
    if (email.trim() === "") errors.email = "emailRequired";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "invalidEmail";
    }
    if (password.length === 0) errors.password = "passwordRequired";
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      document.getElementById(errors.email ? "email" : "password")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      // Everyone lands on Beranda, staff included.
      router.push(localizedHref(postLoginDestination(user.role, next, user.mustChangePassword)));
      router.refresh();
    } catch (err) {
      setError(authErrorKey(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title={t.loginTitle}
      footer={
        <>
          {`${t.noAccount} `}
          <Link
            href={
              next !== "/"
                ? `/register?next=${encodeURIComponent(next)}`
                : "/register"
            }
            className="aks-link"
          >
            {t.register}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
        {googleError ? (
          <ErrorBanner
            errorKey={null}
            message={googleErrorMessage(googleError)}
          />
        ) : null}
        <div>
          <label htmlFor="email" className="aks-label">
            {t.email}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setFieldErrors((prev) => ({ ...prev, email: undefined }));
            }}
            className="aks-input"
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            required
          />
          <FieldError id="email-error" errorKey={fieldErrors.email} />
        </div>
        <div>
          <label htmlFor="password" className="aks-label">
            {t.password}
          </label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
            }}
            className="aks-input"
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password ? "password-error" : undefined
            }
            required
          />
          <FieldError id="password-error" errorKey={fieldErrors.password} />
          <p className="mt-2 text-right">
            <Link
              href="/forgot-password"
              className="inline-flex min-h-[44px] items-center text-sm font-semibold text-ice-deep underline-offset-4 hover:underline dark:text-ice-bright"
            >
              {t.forgotPassword}
            </Link>
          </p>
        </div>
        <ErrorBanner errorKey={error} />
        <button
          type="submit"
          disabled={submitting}
          className="aks-btn-primary w-full"
        >
          {submitting ? t.submitting : t.login}
        </button>
        <GoogleAuthButton mode="login" next={next} />
        {error === "authAccountSuspended" && (
          <div className="space-y-3 rounded-2xl border border-ink/10 p-4 dark:border-white/10">
            <p className="font-semibold">{t.appealTitle}</p>
            <p className="text-sm text-ink/70 dark:text-white/70">
              {t.appealHint}
            </p>
            <textarea
              value={appealMessage}
              onChange={(e) => setAppealMessage(e.target.value)}
              placeholder={t.appealPlaceholder}
              rows={4}
              maxLength={2000}
              className="aks-input w-full"
            />
            {appealState === "sent" ? (
              <p className="text-sm font-semibold text-ice-deep dark:text-ice-bright">
                {t.appealSent}
              </p>
            ) : (
              <>
                {appealState === "failed" && (
                  <p className="text-sm font-medium text-danger dark:text-danger-bright">
                    {t.appealFailed}
                  </p>
                )}
                <button
                  type="button"
                  onClick={onAppeal}
                  disabled={
                    appealState === "sending" ||
                    appealMessage.trim().length < 10
                  }
                  className="aks-btn-primary w-full"
                >
                  {appealState === "sending" ? t.submitting : t.appealSubmit}
                </button>
              </>
            )}
          </div>
        )}
      </form>
    </AuthCard>
  );
}


/** Pesan server apa adanya bila backend mengirimnya (pesan
 *  bahasa Indonesia), selain itu null dan pemanggil memakai
 *  key kamus dari kode errornya. */
function serverMessage(err: unknown): string | null {
  if (
    err instanceof ApiError &&
    err.message &&
    err.message !== err.code &&
    !/^HTTP \d+$/.test(err.message)
  ) {
    return err.message;
  }
  return null;
}

function RegisterForm({ next }: { next: string }) {
  const { t } = useI18n();
  const { register, updateUser } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const usernameStatus = useUsernameCheck(username);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  useEffect(() => {
    document.title = `${t.tabRegister} — AKSPEN RUSA`;
  }, [t]);

  const clearField = (field: keyof FieldErrors) =>
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  function validate(): boolean {
    const errors: FieldErrors = {};
    const nameProblem = fullNameProblem(fullName);
    if (nameProblem) errors.fullName = nameProblem;
    if (!isValidUsername(username)) errors.username = "usernameInvalid";
    else if (usernameStatus === "taken") errors.username = "usernameTaken";
    if (email.trim() === "") errors.email = "emailRequired";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "invalidEmail";
    }
    if (password.length < 8) errors.password = "passwordTooShort";
    else if (password.length > 72) errors.password = "passwordTooLong";
    else if (confirmPassword !== password) errors.confirmPassword = "passwordMismatch";
    setFieldErrors(errors);
    const ok = Object.keys(errors).length === 0;
    if (!ok) {
      // Fokus ke field salah pertama, urutan tampil formulir.
      const firstId = errors.fullName
        ? "full-name"
        : errors.username
          ? "username"
          : errors.email
            ? "email"
            : errors.password
              ? "password"
              : "confirm-password";
      requestAnimationFrame(() => document.getElementById(firstId)?.focus());
    }
    return ok;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setServerError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const user = await register({
        // Tanpa pilihan tipe akun: member AKSPEN biasa. Nilai
        // "reader" hanya kompatibilitas backend lama.
        accountType: "reader",
        fullName: fullName.trim(),
        username: normalizeUsername(username),
        email: email.trim(),
        password,
        passwordConfirmation: confirmPassword,
        preferredLanguage: "id",
      });
      if (user.emailVerified === false) {
        setVerifyNotice(user.email);
        return;
      }
      router.push(localizedHref(next));
      router.refresh();
    } catch (err) {
      // Error server tampil jelas: pesan backend apa adanya
      // ditempel ke field penyebabnya, sisanya jadi banner.
      // Key kamus hanya cadangan bila server tidak mengirim pesan.
      const key = authErrorKey(err);
      const field = authErrorField(err);
      const message = serverMessage(err);
      if (
        field === "fullName" ||
        field === "username" ||
        field === "email" ||
        field === "password"
      ) {
        setFieldErrors((prev) => ({ ...prev, [field]: key }));
        if (message) setServerError(message);
        const fieldId = { fullName: "full-name", username: "username", email: "email", password: "password" }[field];
        requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
      } else if (message) {
        setServerError(message);
      } else {
        setError(key);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title={verifyNotice ? t.verifyEmailTitle : t.registerTitle}
      subtitle={verifyNotice ? undefined : t.registerSubtitle}
      footer={
        <>
          {`${t.haveAccount} `}
          <Link
            href={
              next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login"
            }
            className="aks-link"
          >
            {t.login}
          </Link>
        </>
      }
    >
      {verifyNotice ? (
        <VerifyNotice email={verifyNotice} next={next} />
      ) : (
        <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="full-name" className="aks-label">
              {t.fullName}
            </label>
            <input
              id="full-name"
              name="full_name"
              autoComplete="name"
              maxLength={FULL_NAME_MAX}
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                clearField("fullName");
              }}
              className="aks-input disabled:opacity-60"
              aria-invalid={Boolean(fieldErrors.fullName)}
              aria-describedby={
                fieldErrors.fullName ? "full-name-error" : "full-name-hint"
              }
              required
            />
            {fieldErrors.fullName ? (
              <FieldError id="full-name-error" errorKey={fieldErrors.fullName} />
            ) : (
              <p id="full-name-hint" className="aks-meta mt-1.5">
                {t.fullNameHint}
              </p>
            )}
          </div>
          <UsernameField
            value={username}
            onChange={(value) => {
              setUsername(value);
              clearField("username");
            }}
            error={fieldErrors.username}
            status={usernameStatus}
          />
          <div>
            <label htmlFor="email" className="aks-label">
              {t.email}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearField("email");
              }}
              className="aks-input disabled:opacity-60"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
              required
            />
            <FieldError id="email-error" errorKey={fieldErrors.email} />
          </div>
          <div>
            <label htmlFor="password" className="aks-label">
              {t.password}
            </label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearField("password");
              }}
              className="aks-input"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? "password-error" : "password-hint"
              }
              required
            />
            {fieldErrors.password ? (
              <FieldError id="password-error" errorKey={fieldErrors.password} />
            ) : (
              <p id="password-hint" className="aks-meta mt-1.5">
                {t.passwordTooShort}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="confirm-password" className="aks-label">
              Konfirmasi kata sandi
            </label>
            <PasswordInput
              id="confirm-password"
              name="confirm_password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                clearField("confirmPassword");
              }}
              className="aks-input"
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={
                fieldErrors.confirmPassword ? "confirm-password-error" : undefined
              }
              required
            />
            <FieldError id="confirm-password-error" errorKey={fieldErrors.confirmPassword} />
          </div>
          <ErrorBanner errorKey={error} message={serverError} />
          <button
            type="submit"
            disabled={submitting || usernameStatus === "checking"}
            className="aks-btn-primary min-h-[52px] w-full disabled:opacity-50"
          >
            {submitting ? t.submitting : t.register}
          </button>
          <GoogleAuthButton mode="register" next={next} />
          <p className="aks-meta text-center leading-6">
            {t.registerLegalNoteBefore}
            <Link href="/syarat-ketentuan" target="_blank" className="aks-link">
              {t.legalTerms}
            </Link>
            {t.legalAgreeAnd}
            <Link href="/privasi" target="_blank" className="aks-link">
              {t.legalPrivacy}
            </Link>
            {t.legalAgreeAfter}
          </p>
        </form>
      )}
    </AuthCard>
  );
}

function AuthFormInner({ mode }: { mode: "login" | "register" }) {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const { user, loading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  // Sudah login saat halaman dibuka = langsung ke tujuan,
  // bukan formulir lagi. Keputusan diambil sekali saat sesi
  // pertama diketahui: sesudah daftar, sesi baru lahir di
  // halaman ini dan pemberitahuan verifikasi harus tetap tampil.
  const decidedRef = useRef(false);
  const [redirecting, setRedirecting] = useState(false);
  useEffect(() => {
    if (loading || decidedRef.current) return;
    decidedRef.current = true;
    if (user) {
      setRedirecting(true);
      router.replace(localizedHref(postLoginDestination(user.role, next, user.mustChangePassword)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.id]);
  if (loading || redirecting) return <PageLoader />;
  if (mode === "login") {
    return (
      <LoginForm next={next} googleError={searchParams.get("google_error")} />
    );
  }
  return (
    <RegisterForm next={next} />
  );
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <Suspense fallback={<PageLoader />}>
      <AuthFormInner mode={mode} />
    </Suspense>
  );
}
