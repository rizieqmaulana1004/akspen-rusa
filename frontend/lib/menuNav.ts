// frontend/lib/menuNav.ts — keyboard navigation for editor menus.
// Pure function, unit tested in lib/menuNav.test.ts.

export const MENU_NAV_KEYS = [
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "Home",
  "End",
] as const;

export type MenuNavKey = (typeof MENU_NAV_KEYS)[number];

export function isMenuNavKey(key: string): key is MenuNavKey {
  return (MENU_NAV_KEYS as readonly string[]).includes(key);
}

/**
 * Next highlighted index for a menu key press. Arrows wrap around;
 * Page keys jump by a page (clamped, no wrap); Home/End go to the
 * first/last item. Returns current index when there are no options.
 */
export function nextMenuIndex(
  current: number,
  key: MenuNavKey,
  count: number,
  pageSize = 8,
): number {
  if (count <= 0) return 0;
  const cur = Math.min(Math.max(current, 0), count - 1);
  switch (key) {
    case "ArrowDown":
      return (cur + 1) % count;
    case "ArrowUp":
      return (cur - 1 + count) % count;
    case "PageDown":
      return Math.min(cur + pageSize, count - 1);
    case "PageUp":
      return Math.max(cur - pageSize, 0);
    case "Home":
      return 0;
    case "End":
      return count - 1;
  }
}
