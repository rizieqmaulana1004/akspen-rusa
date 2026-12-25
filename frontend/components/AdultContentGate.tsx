"use client";

// Gate for an 18+ novel detail page: anonymous SSR got the
// backend's 403 adult_content_hidden, so no title/cover/synopsis
// exists on this page. A signed-in viewer retries with auth (the
// author and opted-in readers get through); anyone still refused
// sees a plain explanation with a way to Pengaturan (signed in) or
// Masuk (guest) — never the story's metadata.

import { useEffect, useState } from "react";
import { AdultBadge } from "@/components/AdultBadge";
import { NovelDetailClient } from "@/components/NovelDetailClient";
import {
  fetchChapterList,
  fetchNovelAuthed,
  isAdultHiddenError,
  type NovelDetail,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { LoadingState, StateBlock } from "@/components/UiPrimitives";

/**
 * The polite 18+ refusal card, shared by the detail gate and the
 * reader. Shows no story metadata — only that the story is rated
 * 18+ and how to opt in.
 */
export function AdultHiddenCard({ loginNext }: { loginNext: string }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const id = lang === "id";
  return (
    <StateBlock
      kind={user ? "empty" : "login"}
      title={id ? "Cerita ini berlabel 18+" : "This story is rated 18+"}
      description={
        user
          ? id
            ? "Cerita dewasa disembunyikan secara bawaan. Aktifkan \u201cTampilkan cerita dewasa (18+)\u201d di Pengaturan Akun untuk melihatnya."
            : "Adult stories are hidden by default. Turn on \u201cShow adult stories (18+)\u201d in Account Settings to view it."
          : id
            ? "Cerita dewasa hanya tampil untuk pengguna yang masuk dan mengaktifkannya. Masuk, lalu aktifkan \u201cTampilkan cerita dewasa (18+)\u201d di Pengaturan Akun."
            : "Adult stories only appear for signed-in readers who opt in. Log in, then turn on \u201cShow adult stories (18+)\u201d in Account Settings."
      }
      leading={<AdultBadge className="shrink-0" />}
      className="mx-auto my-16 max-w-lg"
      primary={
        user
          ? {
              label: id ? "Buka Pengaturan Akun" : "Open Account Settings",
              href: "/pengaturan",
            }
          : {
              label: id ? "Masuk" : "Log in",
              href: `/login?next=${encodeURIComponent(loginNext)}`,
            }
      }
    />
  );
}

type GateState =
  | { kind: "loading" }
  | { kind: "hidden" }
  | { kind: "error" }
  | { kind: "ready"; detail: NovelDetail };

export function AdultContentGate({ slug }: { slug: string }) {
  const { lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<GateState>({ kind: "loading" });
  const [retryKey, setRetryKey] = useState(0);
  const userId = user?.id ?? null;
  const showAdult = user?.showAdultContent === true;

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      // Guests never see 18+; SSR already proved it is hidden.
      setState({ kind: "hidden" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    Promise.all([
      fetchNovelAuthed(slug),
      fetchChapterList(slug).then(
        (result) => result,
        () => null,
      ),
    ])
      .then(([novel, chapterResult]) => {
        if (cancelled) return;
        setState({
          kind: "ready",
          detail: {
            novel,
            chapters: chapterResult?.chapters ?? [],
            source: "api",
            // A mock chapter list here means the API dropped
            // mid-gate: "unknown", never fake chapters.
            chaptersError:
              chapterResult === null || chapterResult.source === "mock",
          },
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState(
          isAdultHiddenError(err) ? { kind: "hidden" } : { kind: "error" },
        );
      });
    return () => {
      cancelled = true;
    };
    // showAdult: opting in (here or another tab) retries the gate.
  }, [authLoading, userId, showAdult, slug, retryKey]);

  if (state.kind === "ready") {
    return <NovelDetailClient detail={state.detail} />;
  }
  if (state.kind === "hidden") {
    return <AdultHiddenCard loginNext={`/novel/${slug}`} />;
  }
  if (state.kind === "error") {
    return (
      <StateBlock
        kind="error"
        title={
          lang === "id"
            ? "Halaman ini gagal dimuat. Periksa koneksimu lalu coba lagi."
            : "This page failed to load. Check your connection and try again."
        }
        className="mx-auto my-16 max-w-lg"
        primary={{
          label: lang === "id" ? "Coba Lagi" : "Try Again",
          onClick: () => setRetryKey((k) => k + 1),
        }}
      />
    );
  }
  return (
    <LoadingState
      label={lang === "id" ? "Memuat…" : "Loading…"}
      className="mx-auto max-w-md py-20"
    />
  );
}
