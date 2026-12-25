"use client";

// Moderation inspection as its own pages (Maulana, 2026-12-16:
// "periksa nya juga di bikinin halaman aja jangan modal gini").
// Novel: /admin/moderation/[slug] — cover, synopsis, author,
// full chapter list, and every action (hapus cover, takedown/
// pulihkan, peringatan, banned, hapus bab) on the page itself.
// Chapter: /admin/moderation/[slug]/chapter/[chapterId] — full
// body rendered exactly like the reader, prev/next navigation,
// same actions. No sheet/modal and no inner scroll boxes: the
// page scrolls, so long chapters and long chapter lists are
// readable end to end and the URL is shareable/bookmarkable
// among staff. All writes go through the existing moderation
// API (reason >= 3 chars, confirm, audit log server-side).

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AdminBadge,
  AdminGuard,
  AdminLoadingRows,
  AdminSectionError,
  AdminShell,
  adminErrorMessage,
} from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ErrorBox,
  SuccessBox,
  inputClass,
  labelClass,
  secondaryButtonClass,
} from "@/components/MarketplaceUi";
import { NovelCover } from "@/components/NovelCover";
import { formatCount, useI18n } from "@/lib/i18n";
import { humanizeKey } from "@/lib/apiShape";
import {
  FormattedParagraph,
  shouldIndentParagraph,
} from "@/lib/formatChapter";
import {
  adminModerationAction,
  adminModerationChapter,
  adminModerationNovel,
  adminModerationWarn,
  type ModerationAction,
  type ModerationAuthor,
  type ModerationChapterDetail,
  type ModerationNovelDetail,
} from "@/lib/adminConsoleApi";
import { adminSuspendUser } from "@/lib/platformApi";

const smallSecondary = `${secondaryButtonClass} aks-btn-sm`;
const smallDanger = "aks-btn-danger aks-btn-sm";

export function moderationInspectHref(slug: string): string {
  return `/admin/moderation/${encodeURIComponent(slug)}`;
}

export function moderationChapterHref(
  slug: string,
  chapterId: string,
): string {
  return `${moderationInspectHref(slug)}/chapter/${encodeURIComponent(chapterId)}`;
}

/**
 * Shared reason + action state for both inspect pages. `reload`
 * refetches the page data after a successful action so status
 * badges/buttons always reflect the server, while the notice
 * (what happened + new status) stays on screen.
 */
function useModerationActions(reload: () => Promise<void>) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLInputElement>(null);

  function requireReason(): boolean {
    if (reason.trim().length >= 3) return true;
    setNotice(null);
    setError(t["admx.modReasonRequired"]);
    reasonRef.current?.focus();
    reasonRef.current?.scrollIntoView({ block: "center" });
    return false;
  }

  async function moderate(
    modType: string,
    id: string,
    action: ModerationAction,
    title: string,
  ) {
    if (action !== "restore" && !requireReason()) return;
    const confirmText =
      action === "takedown"
        ? t["admx.modConfirmTakedown"]
        : action === "restore"
          ? t["admx.modConfirmRestore"]
          : t["admx.modConfirmDelete"];
    if (
      !(await confirm(confirmText.replace("{title}", title), {
        destructive: action !== "restore",
      }))
    ) {
      return;
    }
    setBusyKey(`${modType}-${id}-${action}`);
    setError(null);
    setNotice(null);
    try {
      await adminModerationAction(modType, id, action, reason);
      setReason("");
      setNotice(
        t["admx.modActionDoneStatus"]
          .replace(
            "{action}",
            action === "takedown"
              ? t["admx.takedown"]
              : action === "delete"
                ? t["admx.modDelete"]
                : t["admx.restore"],
          )
          .replace("{title}", title)
          .replace(
            "{status}",
            action === "takedown"
              ? t["admx.takenDown"]
              : action === "delete"
                ? humanizeKey("deleted", lang)
                : t["admx.live"],
          ),
      );
      await reload();
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  async function warnOrBan(
    kind: "warn" | "ban",
    author: ModerationAuthor,
    context: string,
  ) {
    if (!author.id || !requireReason()) return;
    const confirmText =
      kind === "warn" ? t["admx.modConfirmWarn"] : t["admx.modConfirmBan"];
    if (
      !(await confirm(confirmText.replace("{name}", author.name), {
        destructive: kind === "ban",
      }))
    ) {
      return;
    }
    setBusyKey(kind);
    setError(null);
    setNotice(null);
    try {
      if (kind === "warn") {
        await adminModerationWarn(author.id, reason, context);
        setNotice(t["admx.modWarnDone"].replace("{name}", author.name));
      } else {
        await adminSuspendUser(author.id, reason);
        setNotice(t["admx.modBanDone"].replace("{name}", author.name));
      }
      setReason("");
      await reload();
    } catch (err) {
      setError(adminErrorMessage(t, err));
    } finally {
      setBusyKey(null);
    }
  }

  return {
    reason,
    setReason,
    reasonRef,
    busyKey,
    notice,
    error,
    moderate,
    warnOrBan,
  };
}

type ModerationActions = ReturnType<typeof useModerationActions>;

function ReasonField({ actions }: { actions: ModerationActions }) {
  const { t } = useI18n();
  return (
    <div className="max-w-2xl">
      <label className={labelClass} htmlFor="mod-inspect-reason">
        {t["admx.modReason"]}
      </label>
      <input
        id="mod-inspect-reason"
        ref={actions.reasonRef}
        className={inputClass}
        value={actions.reason}
        maxLength={500}
        onChange={(e) => actions.setReason(e.target.value)}
      />
      <p className="aks-meta mt-1.5">{t["admx.modReasonHint"]}</p>
    </div>
  );
}

function ActionNotices({ actions }: { actions: ModerationActions }) {
  if (!actions.notice && !actions.error) return null;
  return (
    <div className="mb-4">
      {actions.notice && <SuccessBox message={actions.notice} />}
      {actions.error && <ErrorBox message={actions.error} />}
    </div>
  );
}

function AuthorActions({
  actions,
  author,
  context,
}: {
  actions: ModerationActions;
  author: ModerationAuthor;
  context: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <button
        type="button"
        disabled={actions.busyKey !== null}
        className={smallSecondary}
        onClick={() => void actions.warnOrBan("warn", author, context)}
      >
        {t["admx.modWarnAuthor"]}
      </button>
      {!author.suspended && (
        <button
          type="button"
          disabled={actions.busyKey !== null}
          className={smallDanger}
          onClick={() => void actions.warnOrBan("ban", author, context)}
        >
          {t["admx.modBanAuthor"]}
        </button>
      )}
    </>
  );
}

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <p className="mb-4">
      <Link href={href} className={`${smallSecondary} inline-flex`}>
        {`← ${label}`}
      </Link>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Novel inspection page: /admin/moderation/[slug]
// ---------------------------------------------------------------------------

function ModerationInspectNovelInner({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const [novel, setNovel] = useState<ModerationNovelDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setNovel(await adminModerationNovel(slug));
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const actions = useModerationActions(load);

  return (
    <AdminShell
      active="moderation"
      title={novel?.title || t["admx.modInspectTitle"]}
      subtitle={
        novel
          ? `${novel.author.name} · ${novel.genre} · ${humanizeKey(novel.status, lang)}`
          : t["admx.moderationSubtitle"]
      }
    >
      <BackLink href="/admin/moderation" label={t["admx.modBackToList"]} />
      <ActionNotices actions={actions} />
      {loading && !novel ? (
        <AdminLoadingRows />
      ) : loadError !== null && !novel ? (
        <AdminSectionError error={loadError} onRetry={() => void load()} />
      ) : novel ? (
        <>
          <section className="aks-card aks-card-pad">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <NovelCover
                title={novel.title}
                author={novel.author.name}
                genre={novel.genre}
                coverUrl={novel.coverUrl || null}
                coverTone=""
                className="aspect-[3/4] w-36 shrink-0 sm:w-44"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge
                    label={humanizeKey(novel.status, lang)}
                    tone={
                      novel.status === "public"
                        ? "green"
                        : novel.status === "deleted"
                          ? "red"
                          : "muted"
                    }
                  />
                  <span className="aks-meta">
                    {[
                      novel.language.toUpperCase(),
                      humanizeKey(novel.completionStatus, lang),
                      novel.author.suspended
                        ? t["admx.modAuthorSuspended"]
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                <h2 className="aks-stat-label mt-4">
                  {t["admx.modSynopsis"]}
                </h2>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-ink/85 dark:text-white/85">
                  {novel.synopsis || t["admx.modNoSynopsis"]}
                </p>
              </div>
            </div>
            <div className="mt-6 border-t border-ink/[0.07] pt-5 dark:border-white/[0.07]">
              <ReasonField actions={actions} />
              <div className="mt-4 flex flex-wrap gap-2">
                {novel.coverUrl && (
                  <button
                    type="button"
                    disabled={actions.busyKey !== null}
                    className={smallDanger}
                    onClick={() =>
                      void actions.moderate(
                        "cover",
                        novel.slug,
                        "delete",
                        novel.title,
                      )
                    }
                  >
                    {t["admx.modDeleteCover"]}
                  </button>
                )}
                {novel.status === "public" && (
                  <button
                    type="button"
                    disabled={actions.busyKey !== null}
                    className={smallDanger}
                    onClick={() =>
                      void actions.moderate(
                        "novel",
                        novel.slug,
                        "takedown",
                        novel.title,
                      )
                    }
                  >
                    {t["admx.takedown"]}
                  </button>
                )}
                {(novel.status === "taken_down" ||
                  novel.status === "deleted") && (
                  <button
                    type="button"
                    disabled={actions.busyKey !== null}
                    className={smallSecondary}
                    onClick={() =>
                      void actions.moderate(
                        "novel",
                        novel.slug,
                        "restore",
                        novel.title,
                      )
                    }
                  >
                    {t["admx.restore"]}
                  </button>
                )}
                <AuthorActions
                  actions={actions}
                  author={novel.author}
                  context={novel.title}
                />
              </div>
            </div>
          </section>

          <section className="aks-card aks-card-pad mt-4">
            <h2 className="aks-stat-label">{t["admx.modChapters"]}</h2>
            <ul className="mt-2 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {novel.chapters.map((chapter) => (
                <li
                  key={chapter.id}
                  className="flex flex-wrap items-center gap-3 py-2.5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                      {`${chapter.number}. ${chapter.title}`}
                    </span>
                    <span className="aks-meta block">
                      {[
                        humanizeKey(chapter.status, lang),
                        t["admx.modWords"].replace(
                          "{count}",
                          formatCount(chapter.wordCount, lang),
                        ),
                        chapter.isLocked
                          ? t["admx.modLocked"].replace(
                              "{cost}",
                              String(chapter.unlockCost),
                            )
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Link
                    href={moderationChapterHref(novel.slug, chapter.id)}
                    className={smallSecondary}
                  >
                    {t["admx.modReadChapter"]}
                  </Link>
                  {chapter.status !== "deleted" && (
                    <button
                      type="button"
                      disabled={actions.busyKey !== null}
                      className={smallDanger}
                      onClick={() =>
                        void actions.moderate(
                          "chapter",
                          chapter.id,
                          "delete",
                          `${chapter.number}. ${chapter.title}`,
                        )
                      }
                    >
                      {t["admx.modDeleteChapter"]}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </AdminShell>
  );
}

export function ModerationInspectNovelPage({ slug }: { slug: string }) {
  return (
    <AdminGuard>
      <ModerationInspectNovelInner slug={slug} />
    </AdminGuard>
  );
}

// ---------------------------------------------------------------------------
// Chapter inspection page: /admin/moderation/[slug]/chapter/[chapterId]
// ---------------------------------------------------------------------------

function ModerationInspectChapterInner({
  slug,
  chapterId,
}: {
  slug: string;
  chapterId: string;
}) {
  const { t, lang } = useI18n();
  const [chapter, setChapter] =
    useState<ModerationChapterDetail | null>(null);
  const [novel, setNovel] = useState<ModerationNovelDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setChapter(await adminModerationChapter(chapterId));
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
    // The novel (chapter list) only feeds prev/next navigation;
    // failing to load it must never block reading the chapter.
    try {
      setNovel(await adminModerationNovel(slug));
    } catch {
      setNovel(null);
    }
  }, [slug, chapterId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const actions = useModerationActions(load);

  const chapterIndex =
    novel?.chapters.findIndex((c) => c.id === chapterId) ?? -1;
  const prevChapter =
    chapterIndex > 0 ? novel?.chapters[chapterIndex - 1] : undefined;
  const nextChapter =
    chapterIndex >= 0 && novel && chapterIndex < novel.chapters.length - 1
      ? novel.chapters[chapterIndex + 1]
      : undefined;

  const chapterNav = (prevChapter || nextChapter) && (
    <nav className="flex flex-wrap items-center justify-between gap-2">
      {prevChapter ? (
        <Link
          href={moderationChapterHref(slug, prevChapter.id)}
          className={smallSecondary}
        >
          {`← ${t["admx.modPrevChapter"]}`}
        </Link>
      ) : (
        <span />
      )}
      {nextChapter && (
        <Link
          href={moderationChapterHref(slug, nextChapter.id)}
          className={smallSecondary}
        >
          {`${t["admx.modNextChapter"]} →`}
        </Link>
      )}
    </nav>
  );

  return (
    <AdminShell
      active="moderation"
      title={
        chapter
          ? `${chapter.number}. ${chapter.title}`
          : t["admx.modInspectTitle"]
      }
      subtitle={chapter?.novelTitle || t["admx.moderationSubtitle"]}
    >
      <BackLink
        href={moderationInspectHref(slug)}
        label={t["admx.modBackToNovel"]}
      />
      <ActionNotices actions={actions} />
      {loading && !chapter ? (
        <AdminLoadingRows />
      ) : loadError !== null && !chapter ? (
        <AdminSectionError error={loadError} onRetry={() => void load()} />
      ) : chapter ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <AdminBadge
              label={humanizeKey(chapter.status, lang)}
              tone={chapter.status === "published" ? "green" : "muted"}
            />
            <span className="aks-meta">
              {[
                t["admx.modWords"].replace(
                  "{count}",
                  formatCount(chapter.wordCount, lang),
                ),
                chapter.isLocked
                  ? t["admx.modLocked"].replace(
                      "{cost}",
                      String(chapter.unlockCost),
                    )
                  : "",
                chapter.author.suspended
                  ? t["admx.modAuthorSuspended"]
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          <article className="aks-card aks-card-pad mt-4">
            <div className="mx-auto max-w-3xl space-y-3">
              {/* Render exactly like the reader (one stored line =
                  one paragraph): alignment markers, headings,
                  quotes, dividers, text boxes and inline markup
                  must never show raw to staff. */}
              {chapter.body
                .split("\n")
                .filter((line) => line.trim())
                .map((line, index, lines) => (
                  <FormattedParagraph
                    key={index}
                    text={line}
                    lang={lang}
                    indent={shouldIndentParagraph(
                      index === 0 ? null : lines[index - 1],
                    )}
                    className="font-reader text-[15px] leading-7 text-ink/90 dark:text-white/90"
                  />
                ))}
            </div>
          </article>

          {chapterNav && <div className="mt-4">{chapterNav}</div>}

          <section className="aks-card aks-card-pad mt-4">
            <ReasonField actions={actions} />
            <div className="mt-4 flex flex-wrap gap-2">
              {chapter.status !== "deleted" && (
                <button
                  type="button"
                  disabled={actions.busyKey !== null}
                  className={smallDanger}
                  onClick={() =>
                    void actions.moderate(
                      "chapter",
                      chapter.id,
                      "delete",
                      `${chapter.number}. ${chapter.title}`,
                    )
                  }
                >
                  {t["admx.modDeleteChapter"]}
                </button>
              )}
              {chapter.status === "published" && (
                <button
                  type="button"
                  disabled={actions.busyKey !== null}
                  className={smallDanger}
                  onClick={() =>
                    void actions.moderate(
                      "chapter",
                      chapter.id,
                      "takedown",
                      `${chapter.number}. ${chapter.title}`,
                    )
                  }
                >
                  {t["admx.takedown"]}
                </button>
              )}
              <AuthorActions
                actions={actions}
                author={chapter.author}
                context={`${chapter.novelTitle} — ${chapter.number}. ${chapter.title}`}
              />
            </div>
          </section>
        </>
      ) : null}
    </AdminShell>
  );
}

export function ModerationInspectChapterPage({
  slug,
  chapterId,
}: {
  slug: string;
  chapterId: string;
}) {
  return (
    <AdminGuard>
      <ModerationInspectChapterInner slug={slug} chapterId={chapterId} />
    </AdminGuard>
  );
}
