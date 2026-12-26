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
// mengisi field kode akses otomatis. Masuk dan daftar hanya
// dengan email + kata sandi (daftar tetap wajib kode akses).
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
  ApiError,
  checkUsernameAvailable,
  resendVerification,
  submitSuspensionAppeal,
} from "@/lib/api";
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


function LoginForm({ next }: { next: string }) {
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
  const [confirmPassword, setConfirmPassword] = useState("");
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
    if (email.trim() === "") errors.email = "emailRequired";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "invalidEmail";
    }
    if (password.length < 8) errors.password = "passwordTooShort";
    else if (password.length > 72) errors.password = "passwordTooLong";
    else if (confirmPassword !== password) errors.confirmPassword = "passwordMismatch";
    setFieldErrors(errors);
    const codeMissing = accessCode.trim().length === 0;
    setAccessCodeError(codeMissing ? t.accessCodeRequired : null);
    const ok = Object.keys(errors).length === 0 && !codeMissing;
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
              : errors.confirmPassword
                ? "confirm-password"
                : "access-code";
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
        requestAnimationFrame(() => document.getElementById("access-code")?.focus());
      } else if (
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
              placeholder="Kode dari admin grup"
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
    return <LoginForm next={next} />;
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
  return <RegisterForm next={next} initialAccessCode={initialAccessCode} />;
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <Suspense fallback={<PageLoader />}>
      <AuthFormInner mode={mode} />
    </Suspense>
  );
}
