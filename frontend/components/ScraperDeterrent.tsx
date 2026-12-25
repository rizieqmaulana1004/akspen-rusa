"use client";

// Scraper deterrent: console warning + DevTools-open heuristic.
// Deterrent only — never blocks reading, never bans anyone. On
// detection it prints the warning and marks the anti-abuse signal
// header (see lib/deviceSignals) so the next authenticated request
// records a 'devtools' signal for admin review (flag + evidence).
// Skipped in Studio/admin so writers and staff are not punished.

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { markDevToolsSuspected } from "@/lib/deviceSignals";
import {
  CONSOLE_WARNING_BODY,
  CONSOLE_WARNING_TITLE,
  isDevToolsLikelyOpen,
  shouldRunDeterrent,
} from "@/lib/scraperDeterrent";

function printConsoleWarning() {
  try {
    console.log(
      `%c${CONSOLE_WARNING_TITLE}`,
      "color:#0284c7;font-size:28px;font-weight:800;",
    );
    console.log(`%c${CONSOLE_WARNING_BODY}`, "font-size:13px;line-height:1.6;");
  } catch {
    // Console unavailable: nothing to warn through.
  }
}

export function ScraperDeterrent() {
  const pathname = usePathname() ?? "/";
  const warnedRef = useRef(false);

  useEffect(() => {
    if (!shouldRunDeterrent(pathname)) return;

    const check = () => {
      if (warnedRef.current) return;
      const open = isDevToolsLikelyOpen({
        outerWidth: window.outerWidth,
        innerWidth: window.innerWidth,
        outerHeight: window.outerHeight,
        innerHeight: window.innerHeight,
      });
      if (!open) return;
      warnedRef.current = true;
      printConsoleWarning();
      markDevToolsSuspected();
    };

    check();
    const timer = window.setInterval(check, 1500);
    window.addEventListener("resize", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", check);
    };
  }, [pathname]);

  return null;
}
