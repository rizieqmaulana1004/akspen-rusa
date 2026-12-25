"use client";

// Google OAuth callback landing for EXISTING accounts:
// /auth/google?code=…&next=… — trade the one-time code for a
// session (POST /auth/google/exchange), then continue to the
// sanitized return path. Brand-new Google users never land here;
// the backend sends them to /register?google_token=… instead.
// The code is single-use, so the exchange runs once even under
// React strict-mode double effects.

import Link from "@/components/LocaleLink";
import { AuthBackdrop } from "@/components/AuthBackdrop";
import { useRouter, useSearchParams } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { Suspense, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { PageLoader } from "@/components/LogoLoader";
import { useAuth } from "@/lib/auth";
import { authErrorKey, type AuthErrorKey } from "@/lib/authErrors";
import { postLoginDestination } from "@/lib/authRedirect";
import { useI18n } from "@/lib/i18n";
import { safeNextPath } from "@/lib/registerFlow";
import { googleStartUrl } from "@/lib/api";

function GoogleAuthInner() {
  const { t } = useI18n();
  const { exchangeGoogle } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const searchParams = useSearchParams();
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    document.title = `${t.tabLogin} — AKSPEN RUSA`;
  }, [t]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (!code) {
      setError("authGoogleFailed");
      return;
    }
    exchangeGoogle(code)
      .then((user) => {
        router.replace(localizedHref(postLoginDestination(user.role, next)));
        router.refresh();
      })
      .catch((err) => {
        setError(authErrorKey(err));
      });
    // code/next are fixed for this landing; exchange is one-shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="aks-auth-shell relative z-10 mx-auto w-full max-w-md px-1 py-10 sm:py-14">
      <AuthBackdrop />
      <div className="aks-admin-glass aks-panel-in rounded-[28px] p-6 sm:p-8">
        <p aria-hidden="true" className="flex justify-center">
          <Logo markClassName="h-9 w-9" wordmarkClassName="text-2xl" />
        </p>
        <h1 className="aks-page-title mt-4 break-words text-center text-[28px] sm:text-[32px]">
          {t.googleExchangeTitle}
        </h1>
        {error ? (
          <div className="mt-6 space-y-4">
            <p
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
            >
              {error === "authGoogleEmailExists" ||
              error === "authGoogleExpired" ||
              error === "authNetworkError" ||
              error === "authTimeout" ||
              error === "authServerError"
                ? t[error]
                : t.googleExchangeError}
            </p>
            <button
              type="button"
              onClick={() => window.location.assign(googleStartUrl({ next }))}
              className="aks-btn-primary w-full"
            >
              {t.googleLogin}
            </button>
            <Link href="/login" className="aks-btn-secondary w-full">
              {t.login}
            </Link>
          </div>
        ) : (
          <div className="mt-6 flex flex-col gap-2" aria-busy="true">
            <div className="aks-skeleton h-12" />
            <div className="aks-skeleton h-12" />
          </div>
        )}
      </div>
    </div>
  );
}

export function GoogleAuthClient() {
  return (
    <Suspense fallback={<PageLoader />}>
      <GoogleAuthInner />
    </Suspense>
  );
}
