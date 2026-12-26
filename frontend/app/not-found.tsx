"use client";

// Branded Indonesian 404 (Next's default is English-only and unstyled
// inside the shell). Rendered within the root layout/app shell. The
// status code itself is shown — a bare "not found" headline read
// like an empty state, not an error page. One state language:
// StateBlock (UiPrimitives).

import { LogoMark } from "@/components/Logo";
import { StateBlock } from "@/components/UiPrimitives";
import { useI18n } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <StateBlock
      kind="empty"
      title={`${t.pageNotFoundTitle} (404)`}
      description={t.pageNotFoundBody}
      leading={<LogoMark className="h-20 w-20 shrink-0" />}
      className="mx-auto my-16 max-w-lg"
      primary={{ label: t.backHome, href: "/" }}
      secondary={{ label: "Lihat Materi", href: "/materi" }}
    />
  );
}
