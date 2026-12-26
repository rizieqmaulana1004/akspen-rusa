"use client";

// Password recovery forms (forgot + reset). Same card language as
// AuthForm: flat ice blue, one primary action, errors stored as
// dictionary keys so a language switch re-localizes a visible error.
// The forgot form answers identically whether or not the email is
// registered — account enumeration via this page must stay impossible.

import { Logo } from "@/components/Logo";
import { PasswordInput } from "@/components/PasswordInput";
import { AuthBackdrop } from "@/components/AuthBackdrop";
import { PageLoader } from "@/components/LogoLoader";
import Link from "@/components/LocaleLink";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { forgotPassword, resetPassword } from "@/lib/platformApi";
import { useAuth } from "@/lib/auth";

function RecoveryCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="aks-auth-shell relative z-10 mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md items-center justify-center px-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:pt-10 lg:pb-14">
      <AuthBackdrop />
      <div className="aks-admin-glass aks-panel-in relative w-full overflow-hidden rounded-[28px] p-6 sm:p-8">
        <p aria-hidden="true" className="flex justify-center">
          <Logo markClassName="h-9 w-9" wordmarkClassName="text-2xl" />
        </p>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-navy dark:text-white">
          {title}
        </h1>
        {children}
      </div>
    </div>
  );
}

function ErrorNote({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
    >
      {text}
    </p>
  );
}

function SuccessNote({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="rounded-lg border border-ice/30 bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
    >
      {text}
    </p>
  );
}

export function ForgotPasswordForm() {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const router = useRouter();
  // Sudah login: ganti sandi lewat Pengaturan, bukan email reset.
  useEffect(() => {
    if (!loading && user) router.replace("/pengaturan");
  }, [loading, user, router]);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState(false);
  const [error, setError] = useState<
    "authRateLimited" | "authError" | null
  >(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `${t.tabForgotPassword} — AKSPEN RUSA`;
  }, [t]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailError(true);
      document.getElementById("forgot-email")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      // A 404/unknown-email style answer must look exactly like
      // success; only transport/rate-limit failures surface.
      if (err instanceof ApiError && err.status === 429) {
        setError("authRateLimited");
      } else if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500
      ) {
        setSent(true);
      } else {
        setError("authError");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <RecoveryCard title={t.forgotTitle}>
      <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/70 dark:text-white/70">
        {t.forgotBody}
      </p>
      {sent ? (
        <div className="mt-7 space-y-4">
          <SuccessNote text={t.forgotSent} />
          <Link href="/login" className="aks-btn-primary w-full !py-3 text-center text-base">
            {t.backToLogin}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-7 space-y-5" noValidate>
          <div>
            <label htmlFor="forgot-email" className="aks-label">
              {t.email}
            </label>
            <input
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setEmailError(false);
              }}
              className="aks-input"
              aria-invalid={emailError}
              aria-describedby={emailError ? "forgot-email-error" : undefined}
              required
            />
            {emailError && (
              <p
                id="forgot-email-error"
                role="alert"
                className="mt-1.5 text-sm font-semibold text-danger dark:text-danger-bright"
              >
                {t.invalidEmail}
              </p>
            )}
          </div>
          {error && <ErrorNote text={t[error]} />}
          <button
            type="submit"
            disabled={submitting}
            className="aks-btn-primary w-full !py-3 text-base"
          >
            {submitting ? t.submitting : t.forgotSubmit}
          </button>
        </form>
      )}
      <p className="mt-6 text-center text-sm font-semibold text-ink/65 dark:text-white/65">
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center font-semibold text-ice-deep hover:underline dark:text-ice-bright"
        >
          {t.backToLogin}
        </Link>
      </p>
    </RecoveryCard>
  );
}

function ResetPasswordInner() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldError, setFieldError] = useState<
    "passwordTooShort" | "passwordMismatch" | null
  >(null);
  const [error, setError] = useState<
    "resetInvalidToken" | "authRateLimited" | "authError" | null
  >(token ? null : "resetInvalidToken");
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `${t.tabResetPassword} — AKSPEN RUSA`;
  }, [t]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setFieldError("passwordTooShort");
      document.getElementById("new-password")?.focus();
      return;
    }
    if (password !== confirm) {
      setFieldError("passwordMismatch");
      document.getElementById("confirm-password")?.focus();
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    try {
      await resetPassword(token, password);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError("authRateLimited");
      } else if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500
      ) {
        // Expired / used / unknown token: one honest message, with
        // the path to request a fresh link below.
        setError("resetInvalidToken");
      } else {
        setError("authError");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <RecoveryCard title={t.resetTitle}>
      <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/70 dark:text-white/70">
        {t.resetBody}
      </p>
      {!token ? (
        <div className="mt-7 space-y-4">
          <ErrorNote text={t.resetInvalidToken} />
          <Link href="/forgot-password" className="aks-btn-primary w-full !py-3 text-center text-base">
            Minta Tautan Baru
          </Link>
        </div>
      ) : done ? (
        <div className="mt-7 space-y-4">
          <SuccessNote text={t.resetDone} />
          <Link href="/login" className="aks-btn-primary w-full !py-3 text-center text-base">
            {t.login}
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-7 space-y-5" noValidate>
          <div>
            <label htmlFor="new-password" className="aks-label">
              {t.newPassword}
            </label>
            <PasswordInput
              id="new-password"
              name="new_password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="aks-input"
              required
            />
          </div>
          <div>
            <label htmlFor="confirm-password" className="aks-label">
              {t.confirmPassword}
            </label>
            <PasswordInput
              id="confirm-password"
              name="confirm_password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="aks-input"
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? "reset-field-error" : undefined}
              required
            />
            {fieldError && (
              <p
                id="reset-field-error"
                role="alert"
                className="mt-1.5 text-sm font-semibold text-danger dark:text-danger-bright"
              >
                {t[fieldError]}
              </p>
            )}
          </div>
          {error && <ErrorNote text={t[error]} />}
          <button
            type="submit"
            disabled={submitting || !token}
            className="aks-btn-primary w-full !py-3 text-base"
          >
            {submitting ? t.submitting : t.resetSubmit}
          </button>
        </form>
      )}
      <p className="mt-6 text-center text-sm font-semibold text-ink/65 dark:text-white/65">
        <Link
          href="/forgot-password"
          className="inline-flex min-h-[44px] items-center font-semibold text-ice-deep hover:underline dark:text-ice-bright"
        >
          {t.forgotPassword}
        </Link>
      </p>
    </RecoveryCard>
  );
}

export function ResetPasswordForm() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
