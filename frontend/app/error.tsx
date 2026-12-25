"use client";

// Branded, bilingual error boundary with retry (Next's default error
// screen is English-only). One state language: StateBlock
// (UiPrimitives).
//
// Stale chunk after a deploy: reset() re-renders the same segment
// with the same dead chunk references and fails forever, so chunk
// errors auto-reload once (guarded) and "Coba Lagi" is a hard
// reload, not reset — a fresh document is the only way to get the
// new build's chunk map.

import { useEffect } from "react";
import { LogoMark } from "@/components/Logo";
import { StateBlock } from "@/components/UiPrimitives";
import { useI18n } from "@/lib/i18n";
import {
  isChunkLoadError,
  reloadOnceForStaleChunk,
} from "@/lib/chunkRecovery";

export default function ErrorPage({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t, lang } = useI18n();
  const staleChunk = isChunkLoadError(error);

  useEffect(() => {
    if (staleChunk) reloadOnceForStaleChunk();
  }, [staleChunk]);

  return (
    <StateBlock
      kind="error"
      title={t.errorTitle}
      description={t.errorBody}
      leading={<LogoMark className="h-20 w-20 shrink-0" />}
      className="mx-auto my-16 max-w-lg"
      primary={{
        label: t.retry,
        onClick: () => window.location.reload(),
      }}
      secondary={{ label: t.backHome, href: `/${lang}` }}
    />
  );
}
