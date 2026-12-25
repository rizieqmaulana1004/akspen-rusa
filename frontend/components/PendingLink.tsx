"use client";

// Link with instant pending feedback while the App Router
// navigation is in flight. Maulana (2026-12-17): no small spinner
// beside the nav text — a blurred overlay with the AKSPEN RUSA logo
// and "Memuat..." underneath instead. Short delay so fast
// navigations never flash the overlay.

import { useLinkStatus } from "next/link";
import Link from "@/components/LocaleLink";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LoadingOverlay } from "@/components/LogoLoader";

function PendingOverlay() {
  const { pending } = useLinkStatus();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!pending) {
      setShow(false);
      return;
    }
    const timer = window.setTimeout(() => setShow(true), 150);
    return () => window.clearTimeout(timer);
  }, [pending]);

  if (!show || typeof document === "undefined") return null;
  return createPortal(<LoadingOverlay />, document.body);
}

export function PendingLink({
  children,
  className = "",
  ...props
}: ComponentProps<typeof Link> & { children: ReactNode }) {
  return (
    <Link {...props} className={className}>
      {children}
      <PendingOverlay />
    </Link>
  );
}
