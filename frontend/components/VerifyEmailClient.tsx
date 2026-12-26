"use client";

// /verify-email?token=... — consumes the email-verification token
// via POST /api/v1/auth/verify-email. No session is issued by the
// backend here; an already signed-in user's stored emailVerified
// flag is updated in place.

import Link from "@/components/LocaleLink";
import { AuthBackdrop } from "@/components/AuthBackdrop";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { resendVerification, verifyEmail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { safeNextPath } from "@/lib/registerFlow";
import { Logo } from "@/components/Logo";
import { PageLoader } from "@/components/LogoLoader";

type State = "pending" | "done" | "already" | "invalid" | "missing";

function VerifyEmailInner() {
  const { t, lang } = useI18n();
  const { user, updateUser } = useAuth();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const next = safeNextPath(searchParams.get("next"));
  const [state, setState] = useState<State>(token ? "pending" : "missing");
  const [resendState, setResendState] = useState<
    "idle" | "pending" | "sent" | "error"
  >("idle");
  const [devVerifyToken, setDevVerifyToken] = useState<string | null>(null);
  const startedRef = useRef(false);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    if (!token || startedRef.current) return;
    startedRef.current = true;
    verifyEmail(token)
      .then((res) => {
        setState(res.alreadyVerified ? "already" : "done");
        const current = userRef.current;
        if (current && current.emailVerified !== true) {
          updateUser({ ...current, emailVerified: true });
        }
      })
      .catch(() => setState("invalid"));
  }, [token, updateUser]);

  const message =
    state === "pending"
      ? t.verifyEmailPending
      : state === "done"
        ? t.verifyEmailDone
        : state === "already"
          ? t.verifyEmailAlready
          : state === "missing"
            ? t.verifyEmailMissingToken
            : t.verifyEmailInvalid;
  const ok = state === "done" || state === "already";

  return (
    <div className="aks-auth-shell relative z-10 mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md items-center justify-center px-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:pt-10 lg:pb-14">
      <AuthBackdrop />
      <div className="aks-admin-glass aks-panel-in relative w-full overflow-hidden rounded-[28px] p-6 sm:p-8">
        <p aria-hidden="true" className="flex justify-center">
          <Logo markClassName="h-9 w-9" wordmarkClassName="text-2xl" />
        </p>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-navy dark:text-white">
          {t.verifyEmailTitle}
        </h1>
        <p
          role={state === "invalid" || state === "missing" ? "alert" : "status"}
          className={`mt-5 rounded-lg border px-4 py-3 text-sm font-semibold ${
            ok
              ? "border-success/40 bg-success-soft text-success dark:border-success-bright/30 dark:bg-success/10 dark:text-success-bright"
              : state === "pending"
                ? "border-ice/30 bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                : "border-danger/40 bg-danger-soft text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
          }`}
        >
          {message}
        </p>

        {(state === "invalid" || state === "missing") && user && (
          <div className="mt-5 space-y-3">
            {resendState === "sent" && (
              <p role="status" className="text-sm font-semibold text-success dark:text-success-bright">
                {t.verifyEmailResent}
              </p>
            )}
            {resendState === "error" && (
              <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">
                {t.authError}
              </p>
            )}
            {devVerifyToken && process.env.NODE_ENV !== "production" && (
              <Link
                href={`/verify-email?token=${encodeURIComponent(devVerifyToken)}`}
                className="aks-btn-secondary block w-full !py-3 text-center"
              >
                {t.verifyEmailTitle} (dev)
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
              className="aks-btn-secondary w-full !py-3"
            >
              {resendState === "pending" ? t.submitting : t.verifyEmailResend}
            </button>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          <Link href={ok ? next : "/"} className="aks-btn-primary w-full !py-3 text-center text-base">
            {ok && next !== "/" ? "Lanjut" : t.backHome}
          </Link>
          {!ok && !user && (
            <Link
              href={`/login?next=${encodeURIComponent(withLocale("/pengaturan", lang))}`}
              className="aks-btn-secondary w-full !py-3 text-center"
            >
              {t.login}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export function VerifyEmailClient() {
  return (
    <Suspense fallback={<PageLoader />}>
      <VerifyEmailInner />
    </Suspense>
  );
}
