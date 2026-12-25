"use client";

// Light/dark toggle as a labeled segmented control: "Terang | Gelap"
// (sun/moon + word), the active side filled. The old icon-only switch
// was ambiguous — a moon in light mode read as the current state when
// it meant the target. Words leave nothing to guess.
//
// The `dark` class on <html> is set pre-paint by the inline script in
// app/layout.tsx (localStorage "novelovia-theme", legacy "aksara-theme"
// read as fallback, else prefers-color-scheme). Active styling is pure
// CSS `dark:` variants so there is no hydration mismatch; a small
// observer only mirrors the class into aria-pressed after mount.

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { writePrefCookie } from "@/lib/prefCookie";

function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      className="h-3.5 w-3.5 shrink-0"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { lang } = useI18n();
  const [isDark, setIsDark] = useState<boolean | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  function setTheme(dark: boolean) {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    // Domain-wide cookie so studio.<domain> follows root (and back).
    writePrefCookie("novelovia-theme", dark ? "dark" : "light");
    try {
      localStorage.setItem("novelovia-theme", dark ? "dark" : "light");
      localStorage.removeItem("aksara-theme");
    } catch {
      // Storage unavailable (private mode): theme still applies this session.
    }
  }

  if (compact) {
    // Icon-only toggle for the guest top bar: shows the CURRENT
    // theme's icon with a label naming the target, so it never
    // reads backwards. Pure CSS dark: variants pick the icon.
    return (
      <button
        type="button"
        onClick={() => setTheme(isDark !== true)}
        aria-label={
          isDark
            ? lang === "id" ? "Tema terang" : "Light theme"
            : lang === "id" ? "Tema gelap" : "Dark theme"
        }
        title={
          isDark
            ? lang === "id" ? "Tema terang" : "Light theme"
            : lang === "id" ? "Tema gelap" : "Dark theme"
        }
        className="aks-icon-btn"
      >
        <span className="dark:hidden [&>svg]:h-[18px] [&>svg]:w-[18px]"><MoonIcon /></span>
        <span className="hidden dark:inline [&>svg]:h-[18px] [&>svg]:w-[18px]"><SunIcon /></span>
      </button>
    );
  }

  const optionClass =
    "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition active:scale-[0.97]";

  return (
    <div
      role="group"
      aria-label={lang === "id" ? "Tema tampilan" : "Display theme"}
      className="flex shrink-0 rounded-lg bg-ice-soft p-1 ring-1 ring-ice-deep/20 dark:bg-white/10 dark:ring-white/20"
    >
      <button
        type="button"
        aria-pressed={isDark === false}
        onClick={() => setTheme(false)}
        className={`${optionClass} bg-ice-calm text-white dark:bg-transparent dark:text-white/70 dark:hover:text-white`}
      >
        <SunIcon />
        {lang === "id" ? "Terang" : "Light"}
      </button>
      <button
        type="button"
        aria-pressed={isDark === true}
        onClick={() => setTheme(true)}
        className={`${optionClass} text-ice-deep hover:text-ice-calmHover dark:bg-ice-calmDark dark:text-white`}
      >
        <MoonIcon />
        {lang === "id" ? "Gelap" : "Dark"}
      </button>
    </div>
  );
}
