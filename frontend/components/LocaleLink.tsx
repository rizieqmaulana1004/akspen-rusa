"use client";

// Drop-in replacement for next/link that renders internal hrefs
// locale-prefixed and host-correct (lib/locale.ts +
// lib/studioHost.ts creatorHref): /jelajahi -> /id/jelajahi,
// /studio/writer -> studio.domain.com/id/writer from root,
// /id/writer on the studio host, /id/studio/writer on the
// single-origin preview. External URLs, #hash, mailto: and
// already-prefixed hrefs pass through. Every internal <Link> in
// the app goes through here so no link can forget the prefix;
// backend hrefs without one (notifications) are wrapped the
// same way.

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { useStudioHost } from "@/components/useStudioHost";

export default function Link(props: ComponentProps<typeof NextLink>) {
  const { href } = useStudioHost();
  const target =
    typeof props.href === "string" ? href(props.href) : props.href;
  return <NextLink {...props} href={target} />;
}
