"use client";

// Login + register AKSPEN RUSA.
//
// Register (/register) langsung formulir satu langkah: nama
// lengkap, username (cek ketersediaan debounce), email, kata
// sandi, dan kode akses dari admin grup WhatsApp. Tidak ada
// pilihan Pembaca/Kreator dan tidak ada step pembayaran —
// AKSPEN RUSA komunitas menulis/bahasa, bukan platform
// komersial. Semua terkirim dalam satu POST /api/v1/auth/register
// dengan access_code; akun baru jadi member biasa (account_type
// "reader" dikirim diam-diam demi kompatibilitas backend lama).
// Tautan undangan boleh membawa kode: /register?kode=AKSPEN-XXXX
// mengisi field kode akses otomatis. Google ada di login dan
// register: akun Google baru diarahkan backend ke
// /register?google_token=… dan wajib melengkapi username +
// kode akses di GoogleCompleteForm, jadi kode akses tidak
// bisa dilewati lewat Google.
//
// Error klien disimpan sebagai KEY kamus; pesan error dari
// server ditampilkan apa adanya (backend mengirim pesan bahasa
// Indonesia) supaya penyebab gagalnya jelas, bukan generik.

import { Logo } from "@/components/Logo";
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
  ApiError,
  checkUsernameAvailable,
  fetchGooglePending,
  getGoogleAuthConfig,
  googleStartUrl,
  resendVerification,
  submitSuspensionAppeal,
  type AccountType,
} from "@/lib/api";
import {
  authErrorField,
  authErrorKey,
  type AuthErrorKey,
} from "@/lib/authErrors";
import { postLoginDestination } from "@/lib/authRedirect";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/mock";
import {
  FULL_NAME_MAX,
  fullNameProblem,
  isValidUsername,
  normalizeUsername,
  safeNextPath,
} from "@/lib/registerFlow";

type FieldErrorKey = AuthErrorKey | "passwordRequired";

interface FieldErrors {
  fullName?: FieldErrorKey;
  username?: FieldErrorKey;
  email?: FieldErrorKey;
  password?: FieldErrorKey;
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
      checkUsernameAvailable(candidate)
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


function FieldError({ id, errorKey }: { id: string; errorKey?: FieldErrorKey }) {
  const { t } = useI18n();
  if (!errorKey) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 text-sm font-medium text-danger dark:text-danger-bright"
    >
      {t[errorKey]}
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
    <div className="aks-auth-shell relative z-10 mx-auto w-full max-w-md px-1 py-10 sm:py-14">
      <AuthBackdrop />
      {/* Kartu kaca blur navy-putih ala iPhone, sama seperti
          chrome Panel Admin (.aks-admin-glass): melayang di atas
          backdrop rak buku, masuk dengan fade-rise spring. */}
      <div className="aks-admin-glass aks-panel-in rounded-[28px] p-6 sm:p-8">
        <p aria-hidden="true" className="flex justify-center">
          <Logo markClassName="h-9 w-9" wordmarkClassName="text-2xl" />
        </p>
        <h1 className="aks-page-title mt-4 text-center text-[28px] sm:text-[32px]">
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

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0">
      <path
        fill="currentColor"
        d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.6h3.2c1.9-1.8 3-4.4 3-7.5zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.6c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22zM6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9l3.3-2.6zM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6z"
      />
    </svg>
  );
}

/** "atau" divider + Google button. Disabled with an honest note
 *  when the server has no Google OAuth configured. Without an
 *  accountType (login page) the backend defaults a brand-new
 *  Google user to reader. */
function GoogleButton({
  accountType,
  next,
  referralCode,
}: {
  accountType?: AccountType | null;
  next: string;
  referralCode?: string;
}) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    getGoogleAuthConfig().then((config) => {
      if (!cancelled) setEnabled(config.enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <div>
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-ink/10 dark:bg-white/10" />
        <span className="aks-meta">{t.authOr}</span>
        <span className="h-px flex-1 bg-ink/10 dark:bg-white/10" />
      </div>
      <button
        type="button"
        disabled={enabled !== true}
        onClick={() => {
          window.location.assign(
            googleStartUrl({ accountType, next, referralCode }),
          );
        }}
        className="aks-btn-secondary mt-4 w-full disabled:opacity-50"
      >
        <GoogleMark />
        {t.googleLogin}
      </button>
      {enabled === false && (
        <p role="note" className="aks-meta mt-2 text-center">
          {t.googleUnavailable}
        </p>
      )}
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
      {devVerifyToken && (
        <Link
          href={`/verify-email?token=${encodeURIComponent(devVerifyToken)}`}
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


function LoginForm({ next, googleError }: { next: string; googleError: string | null }) {
  const { t } = useI18n();
  const { login } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // Google callback bounce: /login?google_error=email_exists.
  const [error, setError] = useState<AuthErrorKey | null>(
    googleError === "email_exists"
      ? "authGoogleEmailExists"
      : googleError
        ? "authGoogleFailed"
        : null,
  );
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "invalidEmail";
    }
    if (password.length === 0) errors.password = "passwordRequired";
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      // Everyone lands on Beranda, staff included.
      router.push(localizedHref(postLoginDestination(user.role, next)));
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
          <input
            id="password"
            name="password"
            type="password"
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
        {/* No account_type from login: a brand-new Google user
            defaults to reader on the backend. */}
        <GoogleButton next={next} />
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

function RegisterForm({
  next,
  initialAccessCode,
}: {
  next: string;
  initialAccessCode: string;
}) {
  const { t } = useI18n();
  const { register } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const usernameStatus = useUsernameCheck(username);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accessCode, setAccessCode] = useState(initialAccessCode);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // Error kode akses disimpan sebagai teks jadi: pesan server
  // apa adanya bila ada, key kamus diterjemahkan saat gagal.
  const [accessCodeError, setAccessCodeError] = useState<string | null>(null);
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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "invalidEmail";
    }
    if (password.length < 8) errors.password = "passwordTooShort";
    else if (password.length > 72) errors.password = "passwordTooLong";
    setFieldErrors(errors);
    const codeMissing = accessCode.trim().length === 0;
    setAccessCodeError(codeMissing ? t.accessCodeRequired : null);
    return Object.keys(errors).length === 0 && !codeMissing;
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
        // Formulir tidak lagi meminta konfirmasi; backend lama
        // tetap menerima password_confirmation yang sama.
        passwordConfirmation: password,
        preferredLanguage: "id",
        accessCode: accessCode.trim(),
      });
      if (user.emailVerified === false) {
        setVerifyNotice(user.email);
        return;
      }
      router.push(localizedHref(next));
      router.refresh();
    } catch (err) {
      // Error server tampil jelas: pesan backend apa adanya
      // ditempel ke field penyebabnya (termasuk kode akses),
      // sisanya jadi banner. Key kamus hanya cadangan bila
      // server tidak mengirim pesan.
      const key = authErrorKey(err);
      const field = authErrorField(err);
      const message = serverMessage(err);
      if (field === "accessCode") {
        setAccessCodeError(message ?? t[key]);
      } else if (
        field === "fullName" ||
        field === "username" ||
        field === "email" ||
        field === "password"
      ) {
        setFieldErrors((prev) => ({ ...prev, [field]: key }));
        if (message) setServerError(message);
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
              className="aks-input"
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
            <input
              id="password"
              name="password"
              type="password"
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
            <label htmlFor="access-code" className="aks-label">
              {t.accessCode}
            </label>
            <input
              id="access-code"
              name="access_code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={64}
              placeholder={t.accessCodePlaceholder}
              value={accessCode}
              onChange={(e) => {
                setAccessCode(e.target.value);
                setAccessCodeError(null);
              }}
              className="aks-input font-mono tracking-wide"
              aria-invalid={Boolean(accessCodeError)}
              aria-describedby={
                accessCodeError ? "access-code-error" : "access-code-hint"
              }
              required
            />
            {accessCodeError ? (
              <p
                id="access-code-error"
                role="alert"
                className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright"
              >
                {accessCodeError}
              </p>
            ) : (
              <p id="access-code-hint" className="aks-meta mt-1.5 leading-6">
                {t.accessCodeHint}
              </p>
            )}
          </div>
          <ErrorBanner errorKey={error} message={serverError} />
          <button
            type="submit"
            disabled={submitting || usernameStatus === "checking"}
            className="aks-btn-primary w-full disabled:opacity-50"
          >
            {submitting ? t.submitting : t.register}
          </button>
          <GoogleButton accountType="reader" next={next} />
          <p className="aks-meta text-center leading-6">
            {t.registerLegalNoteBefore}
            <Link href="/legal/terms" target="_blank" className="aks-link">
              {t.legalTerms}
            </Link>
            {t.legalAgreeAnd}
            <Link href="/legal/privacy" target="_blank" className="aks-link">
              {t.legalPrivacy}
            </Link>
            {t.legalAgreeAfter}
          </p>
        </form>
      )}
    </AuthCard>
  );
}

/** Selesaikan pendaftaran Google: backend mengarahkan akun
 *  Google baru ke /register?google_token=… (pending 15 menit).
 *  Nama + email terkunci dari Google; yang dilengkapi cuma
 *  username dan kode akses grup, sama seperti daftar biasa. */
function GoogleCompleteForm({
  token,
  next,
  initialAccessCode,
}: {
  token: string;
  next: string;
  initialAccessCode: string;
}) {
  const { t } = useI18n();
  const { completeGoogle } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [pending, setPending] = useState<{
    fullName: string;
    email: string;
    next: string;
  } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [username, setUsername] = useState("");
  const usernameStatus = useUsernameCheck(username);
  const [accessCode, setAccessCode] = useState(initialAccessCode);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [accessCodeError, setAccessCodeError] = useState<string | null>(null);
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `${t.googleCompleteTitle} — AKSPEN RUSA`;
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    fetchGooglePending(token)
      .then((data) => {
        if (!cancelled) setPending(data);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setServerError(null);
    const errors: FieldErrors = {};
    if (!isValidUsername(username)) errors.username = "usernameInvalid";
    else if (usernameStatus === "taken") errors.username = "usernameTaken";
    setFieldErrors(errors);
    const codeMissing = accessCode.trim().length === 0;
    setAccessCodeError(codeMissing ? t.accessCodeRequired : null);
    if (Object.keys(errors).length > 0 || codeMissing) return;
    setSubmitting(true);
    try {
      await completeGoogle({
        token,
        username: normalizeUsername(username),
        preferredLanguage: "id",
        accessCode: accessCode.trim(),
      });
      router.push(localizedHref(safeNextPath(pending?.next ?? next)));
      router.refresh();
    } catch (err) {
      const key = authErrorKey(err);
      const field = authErrorField(err);
      const message = serverMessage(err);
      if (field === "accessCode") {
        setAccessCodeError(message ?? t[key]);
      } else if (field === "username") {
        setFieldErrors({ username: key });
        if (message) setServerError(message);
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
      title={t.googleCompleteTitle}
      subtitle={loadError ? undefined : t.googleCompleteSubtitle}
      footer={
        <>
          {`${t.haveAccount} `}
          <Link href="/login" className="aks-link">
            {t.login}
          </Link>
        </>
      }
    >
      {loadError ? (
        <div className="mt-6 space-y-4">
          <ErrorBanner errorKey={null} message={t.googlePendingError} />
          <Link href="/login" className="aks-btn-primary w-full">
            {t.googleLogin}
          </Link>
          <Link href="/register" className="aks-btn-secondary w-full">
            {t.register}
          </Link>
        </div>
      ) : pending === null ? (
        <div className="mt-6 flex flex-col gap-2" aria-busy="true">
          <div className="aks-skeleton h-12" />
          <div className="aks-skeleton h-12" />
          <div className="aks-skeleton h-12" />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="google-full-name" className="aks-label">
              {t.fullName}
            </label>
            <input
              id="google-full-name"
              value={pending.fullName}
              readOnly
              className="aks-input opacity-70"
            />
          </div>
          <div>
            <label htmlFor="google-email" className="aks-label">
              {t.email}
            </label>
            <input
              id="google-email"
              type="email"
              value={pending.email}
              readOnly
              className="aks-input break-all opacity-70"
            />
          </div>
          <UsernameField
            value={username}
            onChange={(value) => {
              setUsername(value);
              setFieldErrors({});
            }}
            error={fieldErrors.username}
            status={usernameStatus}
          />
          <div>
            <label htmlFor="google-access-code" className="aks-label">
              {t.accessCode}
            </label>
            <input
              id="google-access-code"
              name="access_code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={64}
              placeholder={t.accessCodePlaceholder}
              value={accessCode}
              onChange={(e) => {
                setAccessCode(e.target.value);
                setAccessCodeError(null);
              }}
              className="aks-input font-mono tracking-wide"
              aria-invalid={Boolean(accessCodeError)}
              aria-describedby={
                accessCodeError ? "google-access-code-error" : "google-access-code-hint"
              }
              required
            />
            {accessCodeError ? (
              <p
                id="google-access-code-error"
                role="alert"
                className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright"
              >
                {accessCodeError}
              </p>
            ) : (
              <p id="google-access-code-hint" className="aks-meta mt-1.5 leading-6">
                {t.accessCodeHint}
              </p>
            )}
          </div>
          <ErrorBanner errorKey={error} message={serverError} />
          <button
            type="submit"
            disabled={submitting || usernameStatus === "checking"}
            className="aks-btn-primary w-full disabled:opacity-50"
          >
            {submitting ? t.submitting : t.register}
          </button>
        </form>
      )}
    </AuthCard>
  );
}

function AuthFormInner({ mode }: { mode: "login" | "register" }) {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  if (mode === "login") {
    return <LoginForm next={next} googleError={searchParams.get("google_error")} />;
  }
  // Tautan undangan grup WA boleh membawa kode akses:
  // /register?kode=AKSPEN-XXXX (access_code/code juga diterima).
  const initialAccessCode = (
    searchParams.get("kode") ??
    searchParams.get("access_code") ??
    searchParams.get("code") ??
    ""
  )
    .trim()
    .slice(0, 64);
  // Callback Google akun baru: /register?google_token=…
  const googleToken = searchParams.get("google_token")?.trim() ?? "";
  if (googleToken) {
    return (
      <GoogleCompleteForm
        token={googleToken}
        next={next}
        initialAccessCode={initialAccessCode}
      />
    );
  }
  return <RegisterForm next={next} initialAccessCode={initialAccessCode} />;
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <Suspense fallback={<PageLoader />}>
      <AuthFormInner mode={mode} />
    </Suspense>
  );
}
