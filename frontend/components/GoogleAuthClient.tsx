"use client";

// Halaman penukar kode Google (/auth/google?code=...&next=...).
// Callback backend tidak pernah menaruh sesi di URL: ia memberi
// kode sekali pakai (2 menit, hash di server) yang di sini
// ditukar lewat POST /api/v1/auth/google/exchange menjadi sesi
// cookie yang sama persis dengan login email (saveSession di
// lib/api). Kode langsung dibuang dari URL supaya tidak
// tertinggal di riwayat/back. Gagal = kembali ke /login dengan
// ?google_error= yang diterjemahkan AuthForm ke bahasa
// Indonesia. Exchange hanya boleh jalan sekali: kode sekali
// pakai, effect ganda (StrictMode) dijaga ref.

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthBackdrop } from "@/components/AuthBackdrop";
import { LogoLoader } from "@/components/LogoLoader";
import { useStudioHost } from "@/components/useStudioHost";
import { ApiError, exchangeGoogleLoginCode } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { postLoginDestination } from "@/lib/authRedirect";
import { safeNextPath } from "@/lib/registerFlow";

/** Kode error yang aman diteruskan ke /login?google_error=. */
const KNOWN_GOOGLE_ERRORS = new Set([
  "access_denied",
  "invalid_state",
  "exchange_failed",
  "email_exists",
  "account_suspended",
  "google_not_configured",
  "invalid_google_code",
]);

export function GoogleAuthClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const { updateUser } = useAuth();
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const code = searchParams.get("code") ?? "";
    const next = safeNextPath(searchParams.get("next"));
    // Buang kode dari URL sebelum apa pun: tidak boleh
    // tertinggal di riwayat, tab yang dibagikan, atau back.
    window.history.replaceState(null, "", "/auth/google");
    const fail = (errorCode: string) => {
      const params = new URLSearchParams({ google_error: errorCode });
      if (next !== "/") params.set("next", next);
      router.replace(localizedHref(`/login?${params.toString()}`));
    };
    if (!code) {
      fail("invalid_google_code");
      return;
    }
    exchangeGoogleLoginCode(code)
      .then((auth) => {
        updateUser(auth.user);
        router.replace(
          localizedHref(
            postLoginDestination(
              auth.user.role,
              safeNextPath(auth.nextPath ?? next),
              auth.user.mustChangePassword,
            ),
          ),
        );
        router.refresh();
      })
      .catch((err: unknown) => {
        const errorCode =
          err instanceof ApiError && KNOWN_GOOGLE_ERRORS.has(err.code)
            ? err.code
            : "exchange_failed";
        fail(errorCode);
      });
    // Sekali jalan saja (kode sekali pakai); dependensi sengaja
    // tidak memicu ulang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="aks-auth-shell relative z-10 mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md items-center justify-center px-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:pt-10 lg:pb-14">
      <AuthBackdrop />
      <div className="aks-admin-glass aks-panel-in w-full rounded-[28px] p-6 text-center sm:p-8">
        <h1 className="aks-page-title text-[28px] sm:text-[32px]">
          Masuk dengan Google
        </h1>
        <div className="mt-5 flex justify-center">
          <LogoLoader label="Menyelesaikan masuk kamu" />
        </div>
      </div>
    </div>
  );
}
