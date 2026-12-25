"use client";

// Current hostname after mount ("" during SSR/first paint, so
// hydration never mismatches). Hrefs render locale-prefixed and
// host-correct: creator routes short on studio.<domain>
// (/id/writer), absolute studio.<domain> URLs on the root
// domain, long on the single-origin preview (/id/studio/writer);
// every other internal path just gains the active locale prefix
// (lib/locale.ts). Before mount creator hrefs are the prefixed
// long path and middleware redirects — same as before locales.
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { localizeHref } from "@/lib/locale";
import { creatorHref, isStudioHostname } from "@/lib/studioHost";

export function useHostname(): string {
  const [hostname, setHostname] = useState("");
  useEffect(() => {
    setHostname(window.location.hostname);
  }, []);
  return hostname;
}

function useOrigin(): string {
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  return origin;
}

export function useStudioHost(): {
  hostname: string;
  onStudioHost: boolean;
  /** Internal route -> locale-prefixed href for this host. */
  href: (path: string) => string;
  /** Absolute root-domain URL for a reader path (studio host). */
  rootHref: (path: string) => string;
} {
  const hostname = useHostname();
  const origin = useOrigin();
  const { lang } = useI18n();
  const onStudioHost = isStudioHostname(hostname);
  const href = useCallback(
    (path: string) => creatorHref(path, hostname, origin, undefined, lang),
    [hostname, origin, lang],
  );
  const rootHref = useCallback(
    (path: string) => {
      const localized = localizeHref(path, lang);
      if (!onStudioHost || typeof window === "undefined") return localized;
      const { protocol, port } = window.location;
      const root = hostname.slice("studio.".length);
      return `${protocol}//${root}${port ? `:${port}` : ""}${localized}`;
    },
    [hostname, onStudioHost, lang],
  );
  return { hostname, onStudioHost, href, rootHref };
}
