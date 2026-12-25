"use client";

// Scroll-reveal wrapper (Maulana, 2026-12-13): homepage sections fade +
// rise into view once, staggered children via .aks-stagger in globals.css.
// IntersectionObserver only; content is visible immediately when JS/IO is
// unavailable or the user prefers reduced motion (CSS also forces it).

import { useEffect, useRef, type ReactNode } from "react";

export function Reveal({
  children,
  className = "",
  id,
  ariaLabel,
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  ariaLabel?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.classList.add("aks-revealed");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("aks-revealed");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -6% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      id={id}
      aria-label={ariaLabel}
      className={`aks-reveal ${className}`}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
    >
      {children}
    </section>
  );
}
