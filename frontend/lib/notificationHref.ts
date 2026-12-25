// Notification deep links. Older suggestion_new rows point at
// /studio?view=comments (reader-comments inbox, no chapter
// context); rewrite them from the payload so existing
// notifications land in the chapter's suggestion mode too.
// Seed comment_reply rows pointed at /chat?tab=fanshub — the
// Fanshub tab left Pesan (2026-12-20), so stale hrefs land on
// the novel chapter from the payload, else Komunitas.

export function notificationHref(notification: {
  kind: string;
  href: string;
  payload: {
    novel_slug?: string;
    novel_id?: string;
    chapter_number?: number;
  };
}): string {
  if (
    notification.kind === "suggestion_new" &&
    notification.payload.novel_slug &&
    typeof notification.payload.chapter_number === "number" &&
    notification.payload.chapter_number >= 1
  ) {
    return `/studio/write/${encodeURIComponent(notification.payload.novel_slug)}/${notification.payload.chapter_number}?panel=suggestions`;
  }
  if (
    notification.href.includes("tab=fanshub") ||
    notification.href.includes("view=comments")
  ) {
    const novel = notification.payload.novel_id || notification.payload.novel_slug;
    if (novel && typeof notification.payload.chapter_number === "number") {
      return `/novel/${encodeURIComponent(novel)}/chapter/${notification.payload.chapter_number}`;
    }
    return "/komunitas";
  }
  return notification.href || "/studio";
}
