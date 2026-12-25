// Floating writing-toolbar visibility (Rizieq, 2026-12-18), same
// pattern as the Struktur Konflik graph toolbar and the reader /
// bottom nav: sink while scrolling down through the text, rise
// again on scroll up or a tap on empty editor area. Programmatic
// typewriter centering must never hide it mid-typing, and the
// box-customization toolbar always stays while a box is selected.

export function nextToolbarVisibility(input: {
  visible: boolean;
  scrollTop: number;
  lastScrollTop: number;
  now: number;
  lastProgrammaticAt: number;
  boxSelected: boolean;
}): boolean {
  if (input.boxSelected) return true;
  // Our own centering scroll, not the author's hand.
  if (input.now - input.lastProgrammaticAt < 450) return input.visible;
  const delta = input.scrollTop - input.lastScrollTop;
  if (delta > 24) return false; // scrolling down to read/write on
  if (delta < -12) return true; // scrolling back up
  if (input.scrollTop <= 0) return true;
  return input.visible;
}
