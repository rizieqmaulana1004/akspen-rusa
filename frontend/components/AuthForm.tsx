"use client";

// Login + register surfaces.
//
// Register flow: /register opens an inline chooser (Pembaca vs
// Creator; ?type=reader|creator skips straight to the form, ref
// and next are preserved either way). The form collects full name
// (locked after registration — it is the Creator payout holder
// name), username (debounced availability check), email, password
// + confirmation, preferred language and legal agreement.
// Creators continue to step 2 (payout destination, holder name
// locked to the full name) and everything submits in ONE
// POST /auth/register. Google sign-in sits under an "atau"
// divider; a brand-new Google user lands back on
// /register?google_token=… to finish (locked name/email, username,
// creator payout step) via POST /auth/google/complete.
//
// Errors are stored as dictionary KEYS, never rendered strings,
// so switching the UI language re-localizes a visible error.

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
  checkUsernameAvailable,
  fetchGooglePending,
  getGoogleAuthConfig,
  googleStartUrl,
  isAdminRole,
  resendVerification,
  submitSuspensionAppeal,
  type AccountType,
  type GooglePending,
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
  parseAccountType,
  paymentProblem,
  safeNextPath,
} from "@/lib/registerFlow";

type FieldErrorKey =
  | AuthErrorKey
  | "legalAgreeRequired"
  | "passwordRequired"
  | "passwordConfirmationRequired"
  | "paymentMethodRequired"
  | "paymentDestinationRequired";

interface FieldErrors {
  fullName?: FieldErrorKey;
  username?: FieldErrorKey;
  email?: FieldErrorKey;
  password?: FieldErrorKey;
  passwordConfirmation?: FieldErrorKey;
  legal?: FieldErrorKey;
  paymentMethod?: FieldErrorKey;
  paymentDestination?: FieldErrorKey;
  paymentAccountName?: FieldErrorKey;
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

function ErrorBanner({ errorKey }: { errorKey: AuthErrorKey | null }) {
  const { t } = useI18n();
  if (!errorKey) return null;
  return (
    <p
      role="alert"
      className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
    >
      {t[errorKey]}
    </p>
  );
}

function AuthCard({
  title,
  children,
  footer,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="relative z-10 mx-auto max-w-md py-10 sm:py-14">
      <AuthBackdrop />
      <div className="aks-card p-6 sm:p-8">
        <p aria-hidden="true" className="flex justify-center">
          <Logo markClassName="h-9 w-9" wordmarkClassName="text-2xl" />
        </p>
        <h1 className="aks-page-title mt-4 text-[28px] sm:text-[32px]">
          {title}
        </h1>
        {children}
        <p className="aks-meta mt-6 border-t border-ink/10 pt-5 text-center dark:border-white/10">
          {footer}
        </p>
      </div>
    </div>
  );
}

function AccountTypeIcon({ type }: { type: AccountType }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-7 w-7 shrink-0"
    >
      {type === "reader" ? (
        <path d="M12 6c-1.5-1.4-3.6-2-6-2v14c2.4 0 4.5.6 6 2 1.5-1.4 3.6-2 6-2V4c-2.4 0-4.5.6-6 2zM12 6v14" />
      ) : (
        <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
      )}
    </svg>
  );
}

/** The two big choice cards, shared by the chooser dialog and the
 *  inline fallback behind it (closing the dialog never dead-ends
 *  the page). */
function AccountTypeCards({
  selected,
  onSelect,
}: {
  selected: AccountType | null;
  onSelect: (type: AccountType) => void;
}) {
  const { t } = useI18n();
  const options: { type: AccountType; title: string; desc: string }[] = [
    { type: "reader", title: t.registerAsReader, desc: t.registerReaderDesc },
    {
      type: "creator",
      title: t.registerAsCreator,
      desc: t.registerCreatorDesc,
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {options.map((option) => {
        const active = selected === option.type;
        return (
          <button
            key={option.type}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(option.type)}
            className={`flex min-h-[44px] flex-col items-start gap-2 rounded-lg border p-4 text-left transition active:scale-[0.99] ${
              active
                ? "border-ice-deep bg-ice-soft dark:border-ice-bright dark:bg-ice/15"
                : "border-ink/15 bg-white hover:border-ink/35 dark:border-white/20 dark:bg-graphite-surface dark:hover:border-ice/60"
            }`}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              <AccountTypeIcon type={option.type} />
            </span>
            <span className="text-base font-bold text-ink dark:text-white">
              {option.title}
            </span>
            <span className="text-sm leading-6 text-ink/70 dark:text-white/70">
              {option.desc}
            </span>
          </button>
        );
      })}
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

function LegalCheckbox({
  agreed,
  onChange,
  error,
}: {
  agreed: boolean;
  onChange: (agreed: boolean) => void;
  error?: FieldErrorKey;
}) {
  const { t } = useI18n();
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-ink/80 dark:text-white/80">
        <input
          type="checkbox"
          name="legal_agree"
          checked={agreed}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "legal-agree-error" : undefined}
          className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-ice-deep"
        />
        <span>
          {t.legalAgreeBefore}
          <Link href="/legal/terms" target="_blank" className="aks-link">
            {t.legalTerms}
          </Link>
          {t.legalAgreeAnd}
          <Link href="/legal/privacy" target="_blank" className="aks-link">
            {t.legalPrivacy}
          </Link>
          {t.legalAgreeAfter}
        </span>
      </label>
      <FieldError id="legal-agree-error" errorKey={error} />
    </div>
  );
}

function LanguageSelect({
  value,
  onChange,
}: {
  value: Language;
  onChange: (value: Language) => void;
}) {
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor="preferred-language" className="aks-label">
        {t.preferredLanguage}
      </label>
      <select
        id="preferred-language"
        name="preferred_language"
        value={value}
        onChange={(e) => onChange(e.target.value as Language)}
        className="aks-input"
      >
        <option value="id">{t.languageId}</option>
        <option value="en">{t.languageEn}</option>
      </select>
    </div>
  );
}

/** Creator payout step fields. Holder name is readonly = full
 *  name; only an admin can change it later. */
function PaymentFields({
  method,
  onMethodChange,
  destination,
  onDestinationChange,
  accountName,
  errors,
}: {
  method: string;
  onMethodChange: (value: string) => void;
  destination: string;
  onDestinationChange: (value: string) => void;
  accountName: string;
  errors: FieldErrors;
}) {
  const { t } = useI18n();
  return (
    <>
      <p className="aks-meta leading-6">{t.registerPaymentIntro}</p>
      <div>
        <label htmlFor="payment-method" className="aks-label">
          {t["payout.method"]}
        </label>
        <input
          id="payment-method"
          name="payment_method"
          maxLength={60}
          placeholder={t["payout.methodPlaceholder"]}
          value={method}
          onChange={(e) => onMethodChange(e.target.value)}
          className="aks-input"
          aria-invalid={Boolean(errors.paymentMethod)}
          aria-describedby={
            errors.paymentMethod ? "payment-method-error" : undefined
          }
          required
        />
        <FieldError id="payment-method-error" errorKey={errors.paymentMethod} />
      </div>
      <div>
        <label htmlFor="payment-destination" className="aks-label">
          {t["payout.destination"]}
        </label>
        <input
          id="payment-destination"
          name="payment_destination"
          maxLength={64}
          autoComplete="off"
          inputMode="numeric"
          value={destination}
          onChange={(e) => onDestinationChange(e.target.value)}
          className="aks-input"
          aria-invalid={Boolean(errors.paymentDestination)}
          aria-describedby={
            errors.paymentDestination
              ? "payment-destination-error"
              : "payment-destination-hint"
          }
          required
        />
        {errors.paymentDestination ? (
          <FieldError
            id="payment-destination-error"
            errorKey={errors.paymentDestination}
          />
        ) : (
          <p id="payment-destination-hint" className="aks-meta mt-1.5">
            {t["payout.destinationHint"]}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="payment-account-name" className="aks-label">
          {t["payout.accountName"]}
        </label>
        <input
          id="payment-account-name"
          name="payment_account_name"
          value={accountName}
          readOnly
          aria-readonly="true"
          aria-invalid={Boolean(errors.paymentAccountName)}
          aria-describedby={
            errors.paymentAccountName
              ? "payment-account-name-error"
              : "payment-account-name-note"
          }
          className="aks-input bg-ink/[0.03] text-ink/70 dark:bg-white/5 dark:text-white/70"
        />
        {errors.paymentAccountName ? (
          <FieldError
            id="payment-account-name-error"
            errorKey={errors.paymentAccountName}
          />
        ) : (
          <p id="payment-account-name-note" className="aks-meta mt-1.5">
            {t.paymentNameLockedNote}
          </p>
        )}
      </div>
    </>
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
          router.push(localizedHref("/"));
          router.refresh();
        }}
        className="aks-btn-primary w-full"
      >
        {t.backHome}
      </button>
    </div>
  );
}

function useStaffRedirect() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  // A staff session that lands on login/register belongs in the
  // admin console, not on this form.
  useEffect(() => {
    if (!loading && user && isAdminRole(user.role)) {
      router.replace(localizedHref("/admin"));
    }
  }, [loading, user, router, localizedHref]);
}

function LoginForm({ next, googleError }: { next: string; googleError: string | null }) {
  const { t } = useI18n();
  const { login } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  useStaffRedirect();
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
    document.title = `${t.tabLogin} — Novelovia`;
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
      // Staff always land in /admin; ?next= is ignored for staff.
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

/** Map a failed register/complete call onto field errors + the
 *  step that owns the field; unmapped causes stay a banner. */
function applyServerError(
  err: unknown,
  setFieldErrors: (updater: (prev: FieldErrors) => FieldErrors) => void,
  setError: (key: AuthErrorKey | null) => void,
  setStep: (step: 1 | 2) => void,
) {
  const key = authErrorKey(err);
  const field = authErrorField(err);
  switch (field) {
    case "fullName":
    case "username":
    case "email":
    case "password":
    case "passwordConfirmation":
      setStep(1);
      setFieldErrors((prev) => ({ ...prev, [field]: key }));
      setError(null);
      return;
    case "paymentDestination":
      setStep(2);
      setFieldErrors((prev) => ({ ...prev, paymentDestination: key }));
      setError(null);
      return;
    case "paymentAccountName":
      setStep(2);
      setFieldErrors((prev) => ({ ...prev, paymentAccountName: key }));
      setError(null);
      return;
    case "payment":
      // Whole payout block missing: jump to step 2 with the banner.
      setStep(2);
      setError(key);
      return;
    default:
      setError(key);
  }
}

function RegisterForm({
  next,
  referralCode,
  initialType,
}: {
  next: string;
  referralCode: string;
  initialType: AccountType | null;
}) {
  const { t } = useI18n();
  const { register } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  useStaffRedirect();

  const [accountType, setAccountType] = useState<AccountType | null>(
    initialType,
  );
  // One chooser only (audit klik user): inline cards, no dialog
  // stacked over the same choice. "Ganti tipe akun" returns here.
  const [step, setStep] = useState<1 | 2>(1);

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const usernameStatus = useUsernameCheck(username);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState<Language>("id");
  const [legalAgreed, setLegalAgreed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentDestination, setPaymentDestination] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = `${t.tabRegister} — Novelovia`;
  }, [t]);

  const isCreator = accountType === "creator";
  const clearField = (field: keyof FieldErrors) =>
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  function chooseType(type: AccountType) {
    setAccountType(type);
    setStep(1);
    setError(null);
  }

  function validateAccountStep(): FieldErrors {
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
    if (passwordConfirmation.length === 0) {
      errors.passwordConfirmation = "passwordConfirmationRequired";
    } else if (passwordConfirmation !== password) {
      errors.passwordConfirmation = "passwordConfirmationMismatch";
    }
    if (!legalAgreed) errors.legal = "legalAgreeRequired";
    return errors;
  }

  function goToPaymentStep() {
    setError(null);
    const errors = validateAccountStep();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setStep(2);
    requestAnimationFrame(() => stepHeadingRef.current?.focus());
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!accountType) return;
    // Creator step 1 primary action is "Lanjut", not submit.
    if (isCreator && step === 1) {
      goToPaymentStep();
      return;
    }
    setError(null);
    const errors = validateAccountStep();
    if (isCreator) {
      const payment = paymentProblem({
        method: paymentMethod,
        destination: paymentDestination,
      });
      if (payment.method) errors.paymentMethod = payment.method;
      if (payment.destination) {
        errors.paymentDestination = payment.destination;
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      // Account-step problems send the creator back to step 1.
      if (
        errors.fullName ||
        errors.username ||
        errors.email ||
        errors.password ||
        errors.passwordConfirmation ||
        errors.legal
      ) {
        setStep(1);
      }
      return;
    }
    setSubmitting(true);
    try {
      const user = await register({
        accountType,
        fullName: fullName.trim(),
        username: normalizeUsername(username),
        email: email.trim(),
        password,
        passwordConfirmation,
        preferredLanguage,
        ...(referralCode ? { referralCode } : {}),
        ...(isCreator
          ? {
              payment: {
                method: paymentMethod.trim(),
                destination: paymentDestination.trim(),
                accountName: fullName.trim(),
              },
            }
          : {}),
      });
      if (user.emailVerified === false) {
        setVerifyNotice(user.email);
        return;
      }
      router.push(localizedHref("/"));
      router.refresh();
    } catch (err) {
      applyServerError(err, setFieldErrors, setError, setStep);
    } finally {
      setSubmitting(false);
    }
  }

  const title = verifyNotice
    ? t.verifyEmailTitle
    : accountType === "reader"
      ? t.registerReaderTitle
      : accountType === "creator"
        ? t.registerCreatorTitle
        : t.registerTitle;

  return (
    <AuthCard
      title={title}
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
      ) : accountType === null ? (
        <div className="mt-6">
          <p className="aks-meta leading-6">{t.registerChooseSubtitle}</p>
          <div className="mt-4">
            <AccountTypeCards selected={null} onSelect={chooseType} />
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-6 space-y-5" noValidate>
          {referralCode && (
            <p
              role="note"
              className="border-l-2 border-ice-deep/60 py-1 pl-3 text-sm leading-6 text-ink/80 dark:border-ice-bright/60 dark:text-white/80"
            >
              {t["cn.registerReferralNote"].replace("{code}", referralCode)}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {isCreator ? (
              <p className="aks-meta font-semibold">
                {t.registerStepOf
                  .replace("{step}", String(step))
                  .replace("{total}", "2")}
              </p>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setAccountType(null)}
              className="aks-btn-ghost aks-btn-sm"
            >
              {t.registerChangeType}
            </button>
          </div>

          {step === 1 ? (
            <>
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
                    clearField("paymentAccountName");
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
                    fieldErrors.password ? "password-error" : undefined
                  }
                  required
                />
                <FieldError id="password-error" errorKey={fieldErrors.password} />
              </div>
              <div>
                <label htmlFor="password-confirmation" className="aks-label">
                  {t.passwordConfirmation}
                </label>
                <input
                  id="password-confirmation"
                  name="password_confirmation"
                  type="password"
                  autoComplete="new-password"
                  value={passwordConfirmation}
                  onChange={(e) => {
                    setPasswordConfirmation(e.target.value);
                    clearField("passwordConfirmation");
                  }}
                  className="aks-input"
                  aria-invalid={Boolean(fieldErrors.passwordConfirmation)}
                  aria-describedby={
                    fieldErrors.passwordConfirmation
                      ? "password-confirmation-error"
                      : undefined
                  }
                  required
                />
                <FieldError
                  id="password-confirmation-error"
                  errorKey={fieldErrors.passwordConfirmation}
                />
              </div>
              <LanguageSelect
                value={preferredLanguage}
                onChange={setPreferredLanguage}
              />
              <LegalCheckbox
                agreed={legalAgreed}
                onChange={(agreed) => {
                  setLegalAgreed(agreed);
                  if (agreed) clearField("legal");
                }}
                error={fieldErrors.legal}
              />
            </>
          ) : (
            <>
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="aks-h3 outline-none"
              >
                {t.registerPaymentTitle}
              </h2>
              <PaymentFields
                method={paymentMethod}
                onMethodChange={(value) => {
                  setPaymentMethod(value);
                  clearField("paymentMethod");
                }}
                destination={paymentDestination}
                onDestinationChange={(value) => {
                  setPaymentDestination(value);
                  clearField("paymentDestination");
                }}
                accountName={fullName.trim()}
                errors={fieldErrors}
              />
            </>
          )}

          <ErrorBanner errorKey={error} />
          {isCreator && step === 2 ? (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="aks-btn-secondary"
              >
                {t.registerBack}
              </button>
              <button
                type="submit"
                disabled={submitting || usernameStatus === "checking"}
                className="aks-btn-primary flex-1 disabled:opacity-50"
              >
                {submitting ? t.submitting : t.register}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={submitting || usernameStatus === "checking"}
              className="aks-btn-primary w-full disabled:opacity-50"
            >
              {submitting
                ? t.submitting
                : isCreator
                  ? t.registerContinue
                  : t.register}
            </button>
          )}
          {step === 1 && (
            <GoogleButton
              accountType={accountType}
              next={next}
              referralCode={referralCode}
            />
          )}
        </form>
      )}
    </AuthCard>
  );
}

/** Finish a Google registration: identity locked to the Google
 *  account, username + (creator) payout step collected here. */
function GoogleCompleteForm({
  token,
  next,
  referralCode,
}: {
  token: string;
  next: string;
  referralCode: string;
}) {
  const { t } = useI18n();
  const { completeGoogle } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  useStaffRedirect();

  const [pending, setPending] = useState<GooglePending | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState("");
  const usernameStatus = useUsernameCheck(username);
  const [preferredLanguage, setPreferredLanguage] = useState<Language>("id");
  const [legalAgreed, setLegalAgreed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentDestination, setPaymentDestination] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = `${t.tabRegister} — Novelovia`;
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    fetchGooglePending(token)
      .then((data) => {
        if (!cancelled) setPending(data);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const isCreator = pending?.accountType === "creator";
  const destination = pending
    ? safeNextPath(pending.next) !== "/"
      ? safeNextPath(pending.next)
      : next
    : next;
  const clearField = (field: keyof FieldErrors) =>
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  function validateAccountStep(): FieldErrors {
    const errors: FieldErrors = {};
    if (!isValidUsername(username)) errors.username = "usernameInvalid";
    else if (usernameStatus === "taken") errors.username = "usernameTaken";
    if (!legalAgreed) errors.legal = "legalAgreeRequired";
    return errors;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pending) return;
    if (isCreator && step === 1) {
      setError(null);
      const errors = validateAccountStep();
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) return;
      setStep(2);
      requestAnimationFrame(() => stepHeadingRef.current?.focus());
      return;
    }
    setError(null);
    const errors = validateAccountStep();
    if (isCreator) {
      const payment = paymentProblem({
        method: paymentMethod,
        destination: paymentDestination,
      });
      if (payment.method) errors.paymentMethod = payment.method;
      if (payment.destination) {
        errors.paymentDestination = payment.destination;
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      if (errors.username || errors.legal) setStep(1);
      return;
    }
    setSubmitting(true);
    try {
      const user = await completeGoogle({
        token,
        username: normalizeUsername(username),
        preferredLanguage,
        ...(referralCode ? { referralCode } : {}),
        ...(isCreator
          ? {
              payment: {
                method: paymentMethod.trim(),
                destination: paymentDestination.trim(),
                accountName: pending.fullName,
              },
            }
          : {}),
      });
      if (user.emailVerified === false) {
        setVerifyNotice(user.email);
        return;
      }
      router.push(localizedHref(postLoginDestination(user.role, destination)));
      router.refresh();
    } catch (err) {
      applyServerError(err, setFieldErrors, setError, setStep);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title={verifyNotice ? t.verifyEmailTitle : t.googleCompleteTitle}
      footer={
        <>
          {`${t.haveAccount} `}
          <Link href="/login" className="aks-link">
            {t.login}
          </Link>
        </>
      }
    >
      {verifyNotice ? (
        <VerifyNotice email={verifyNotice} next={destination} />
      ) : loadFailed ? (
        <div className="mt-6 space-y-4">
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
          >
            {t.googlePendingError}
          </p>
          <Link href="/register" className="aks-btn-primary w-full">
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
          <p className="aks-meta leading-6">{t.googleCompleteSubtitle}</p>
          {isCreator && (
            <p className="aks-meta font-semibold">
              {t.registerStepOf
                .replace("{step}", String(step))
                .replace("{total}", "2")}
            </p>
          )}
          {step === 1 ? (
            <>
              <div>
                <label htmlFor="google-full-name" className="aks-label">
                  {t.fullName}
                </label>
                <input
                  id="google-full-name"
                  value={pending.fullName}
                  readOnly
                  aria-readonly="true"
                  className="aks-input bg-ink/[0.03] text-ink/70 dark:bg-white/5 dark:text-white/70"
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
                  aria-readonly="true"
                  className="aks-input bg-ink/[0.03] text-ink/70 dark:bg-white/5 dark:text-white/70"
                />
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
              <LanguageSelect
                value={preferredLanguage}
                onChange={setPreferredLanguage}
              />
              <LegalCheckbox
                agreed={legalAgreed}
                onChange={(agreed) => {
                  setLegalAgreed(agreed);
                  if (agreed) clearField("legal");
                }}
                error={fieldErrors.legal}
              />
            </>
          ) : (
            <>
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="aks-h3 outline-none"
              >
                {t.registerPaymentTitle}
              </h2>
              <PaymentFields
                method={paymentMethod}
                onMethodChange={(value) => {
                  setPaymentMethod(value);
                  clearField("paymentMethod");
                }}
                destination={paymentDestination}
                onDestinationChange={(value) => {
                  setPaymentDestination(value);
                  clearField("paymentDestination");
                }}
                accountName={pending.fullName}
                errors={fieldErrors}
              />
            </>
          )}
          <ErrorBanner errorKey={error} />
          {isCreator && step === 2 ? (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="aks-btn-secondary"
              >
                {t.registerBack}
              </button>
              <button
                type="submit"
                disabled={submitting || usernameStatus === "checking"}
                className="aks-btn-primary flex-1 disabled:opacity-50"
              >
                {submitting ? t.submitting : t.register}
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={submitting || usernameStatus === "checking"}
              className="aks-btn-primary w-full disabled:opacity-50"
            >
              {submitting
                ? t.submitting
                : isCreator
                  ? t.registerContinue
                  : t.register}
            </button>
          )}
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
  // Invite link (/register?ref=CODE): forwarded as referral_code.
  const referralCode = (searchParams.get("ref") ?? "").trim().slice(0, 64);
  const googleToken = searchParams.get("google_token");
  if (googleToken) {
    return (
      <GoogleCompleteForm
        token={googleToken}
        next={next}
        referralCode={referralCode}
      />
    );
  }
  return (
    <RegisterForm
      next={next}
      referralCode={referralCode}
      initialType={parseAccountType(searchParams.get("type"))}
    />
  );
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  return (
    <Suspense fallback={<PageLoader />}>
      <AuthFormInner mode={mode} />
    </Suspense>
  );
}
