"use client";

// Sliding tab indicator (Rizieq, 2026-12-20: full animasi ala
// iPhone). One pill/bar is measured to the active tab and sprung
// across when the tab changes, instead of the active background
// snapping from one button to the next.
//
// Usage: attach `containerRef` to the (relative) tablist, render
// an absolutely-positioned span with `indicatorStyle` +
// .aks-slide-indicator behind the buttons (buttons relative,
// active button background transparent), and register each tab
// button with `itemRef(index)`. Measurement is offsetLeft/Top
// based, so a horizontally scrolling tablist keeps the indicator
// glued to its tab. First paint places it without transition;
// later moves spring. prefers-reduced-motion stills the
// transition in globals.css — the indicator still lands exactly
// on the active tab.

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";

export interface SlidingIndicator {
  containerRef: (el: HTMLElement | null) => void;
  itemRef: (index: number) => (el: HTMLElement | null) => void;
  indicatorStyle: CSSProperties;
  /** Raw measured box, for underline bars that only need x/width. */
  box: { x: number; y: number; w: number; h: number } | null;
  ready: boolean;
}

export function useSlidingIndicator(activeIndex: number): SlidingIndicator {
  const container = useRef<HTMLElement | null>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const [box, setBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  // No transition until the first measured position has painted,
  // otherwise the pill would fly in from the corner on load.
  const [ready, setReady] = useState(false);
  const activeRef = useRef(activeIndex);
  activeRef.current = activeIndex;

  const measure = useCallback(() => {
    const el = items.current[activeRef.current];
    if (!el) return;
    const next = {
      x: el.offsetLeft,
      y: el.offsetTop,
      w: el.offsetWidth,
      h: el.offsetHeight,
    };
    setBox((prev) =>
      prev &&
      prev.x === next.x &&
      prev.y === next.y &&
      prev.w === next.w &&
      prev.h === next.h
        ? prev
        : next,
    );
  }, []);

  const containerRef = useCallback(
    (el: HTMLElement | null) => {
      container.current = el;
      if (el) measure();
    },
    [measure],
  );

  const itemRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      items.current[index] = el;
      if (el && index === activeRef.current) measure();
    },
    [measure],
  );

  useLayoutEffect(() => {
    measure();
    if (!ready) {
      const raf = requestAnimationFrame(() => setReady(true));
      return () => cancelAnimationFrame(raf);
    }
  }, [activeIndex, measure, ready]);

  // Re-measure when the bar or the active tab resizes (rotation,
  // font swap, label language change) so the pill never drifts.
  useLayoutEffect(() => {
    const el = container.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    items.current.forEach((item) => item && ro.observe(item));
    if (typeof document !== "undefined" && document.fonts) {
      void document.fonts.ready.then(() => measure());
    }
    return () => ro.disconnect();
  }, [measure, activeIndex]);

  const indicatorStyle: CSSProperties = box
    ? {
        transform: `translate(${box.x}px, ${box.y}px)`,
        width: box.w,
        height: box.h,
        opacity: 1,
        transition: ready ? undefined : "none",
      }
    : { opacity: 0, transition: "none" };

  return { containerRef, itemRef, indicatorStyle, box, ready };
}
