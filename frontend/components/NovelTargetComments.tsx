"use client";

// Editor comments per novel target (Rizieq, 2026-12-21): cover,
// synopsis, title, tag, structure, outline, novel detail,
// notes, characters/terms. The
// guest editor room shows a clean novel detail / outline /
// structure and clicking a target or node opens
// NovelTargetCommentModal — no stacked comment forms. The author
// mounts the stacked NovelTargetComments panel in the novel
// manager and replies there. Server enforces
// author-or-active-editor; nobody edits the target through here,
// and the clicked node/tag context is stored server-side so the
// author knows exactly what was commented on.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createTargetComment,
  fetchTargetComments,
  replyToTargetComment,
  type NovelCommentTarget,
  type NovelTargetComment,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { SkeletonLines } from "@/components/LogoLoader";
import { ModalShell } from "@/components/ModalShell";

export const TARGET_COMMENT_LABELS: Record<
  NovelCommentTarget,
  { id: string; en: string }
> = {
  title: { id: "Judul", en: "Title" },
  cover: { id: "Cover", en: "Cover" },
  synopsis: { id: "Sinopsis", en: "Synopsis" },
  tag: { id: "Tag", en: "Tags" },
  detail: { id: "Detail Novel", en: "Novel Detail" },
  outline: { id: "Outline", en: "Outline" },
  notes: { id: "Catatan", en: "Notes" },
  character: { id: "Tokoh & Kata", en: "Characters & Terms" },
  structure: { id: "Struktur Konflik", en: "Conflict Structure" },
};

/** What was clicked: a node/tag inside a target, or the whole
 *  target when key is empty. label/quote only dress the modal;
 *  key+label are stored with the comment server-side. */
export interface TargetCommentContext {
  key?: string;
  label: string;
  quote?: string;
}

type LoadState = "loading" | "ready" | "error";

function useTargetComments(slug: string, target?: NovelCommentTarget) {
  const [comments, setComments] = useState<NovelTargetComment[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const seqRef = useRef(0);

  const load = useCallback(() => {
    const seq = ++seqRef.current;
    setState("loading");
    fetchTargetComments(slug, target)
      .then((rows) => {
        if (seqRef.current !== seq) return;
        setComments(rows);
        setState("ready");
      })
      .catch(() => {
        if (seqRef.current === seq) setState("error");
      });
  }, [slug, target]);

  useEffect(() => {
    load();
  }, [load]);

  // Satu sumber data penulis-editor, live (Rizieq, 2026-12-21):
  // utas yang sama di modal editor dan manager penulis — balasan
  // pihak lain muncul tanpa reload. Poll diam tiap 15 detik saat
  // tab terlihat + refresh saat fokus balik; draft ketikan aman
  // karena state draft terpisah dari daftar komentar.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const seq = ++seqRef.current;
      fetchTargetComments(slug, target)
        .then((rows) => {
          if (seqRef.current !== seq) return;
          setComments(rows);
          setState("ready");
        })
        .catch(() => {});
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [slug, target]);

  return { comments, setComments, state, load };
}

function CommentThread({
  comments,
  currentUserId,
  showContext,
  onReply,
}: {
  comments: NovelTargetComment[];
  currentUserId: string;
  showContext: boolean;
  onReply: (comment: NovelTargetComment, body: string) => Promise<boolean>;
}) {
  const { lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const dateLabel = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(lang === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const authorLine = (
    name: string,
    authorId: string,
    isNovelAuthor: boolean,
    iso: string,
  ) => (
    <p className="flex flex-wrap items-center gap-1.5 text-[13px] leading-5">
      <span className="font-semibold text-ink dark:text-white">
        {name || L("Tanpa nama", "Unnamed")}
        {authorId === currentUserId && (
          <span className="font-medium text-ink/45 dark:text-white/45">
            {` · ${L("Kamu", "You")}`}
          </span>
        )}
      </span>
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          isNovelAuthor
            ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
            : "bg-ink/[0.05] text-ink/60 dark:bg-white/[0.07] dark:text-white/60"
        }`}
      >
        {isNovelAuthor ? L("Penulis", "Author") : "Editor"}
      </span>
      {dateLabel(iso) && (
        <span className="font-medium tabular-nums text-ink/45 dark:text-white/45">
          {dateLabel(iso)}
        </span>
      )}
    </p>
  );

  const submitReply = async (comment: NovelTargetComment) => {
    const body = (replyDrafts[comment.id] ?? "").trim();
    if (!body || busy) return;
    setBusy(comment.id);
    const ok = await onReply(comment, body);
    if (ok) {
      setReplyDrafts((prev) => ({ ...prev, [comment.id]: "" }));
    }
    setBusy(null);
  };

  if (comments.length === 0) {
    return (
      <p className="text-sm font-medium text-ink/55 dark:text-white/55">
        {L("Belum ada komentar.", "No comments yet.")}
      </p>
    );
  }

  return (
    <ul className="space-y-2.5">
      {comments.map((comment) => (
        <li
          key={comment.id}
          className="aks-fade-in rounded-[20px] border border-ink/10 bg-white/60 p-3.5 backdrop-blur dark:border-white/10 dark:bg-white/[0.03]"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {authorLine(
              comment.authorName,
              comment.authorId,
              comment.isNovelAuthor,
              comment.createdAt,
            )}
            {showContext && comment.contextLabel && (
              <span className="max-w-full truncate rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                {comment.contextLabel}
              </span>
            )}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-[1.6] text-ink/90 dark:text-white/90">
            {comment.body}
          </p>
          {comment.replies.length > 0 && (
            <ul className="mt-2.5 space-y-2.5 border-t border-ink/[0.08] pt-2.5 dark:border-white/10">
              {comment.replies.map((reply) => (
                <li key={reply.id} className="pl-3">
                  {authorLine(
                    reply.authorName,
                    reply.authorId,
                    reply.isNovelAuthor,
                    reply.createdAt,
                  )}
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-[1.6] text-ink/90 dark:text-white/90">
                    {reply.body}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2.5 flex gap-1.5">
            <input
              value={replyDrafts[comment.id] ?? ""}
              maxLength={2000}
              onChange={(e) =>
                setReplyDrafts((prev) => ({
                  ...prev,
                  [comment.id]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitReply(comment);
                }
              }}
              placeholder={L("Balas…", "Reply…")}
              aria-label={L("Balasan", "Reply")}
              className="aks-input !mt-0 min-w-0 flex-1 text-sm"
            />
            <button
              type="button"
              disabled={
                !(replyDrafts[comment.id] ?? "").trim() || busy === comment.id
              }
              onClick={() => void submitReply(comment)}
              className="aks-btn-primary shrink-0"
            >
              {L("Balas", "Reply")}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="aks-popover rounded-[20px] border border-danger/25 bg-danger-soft/80 px-3.5 py-2.5 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
    >
      {text}
    </p>
  );
}

/**
 * Click-target comment modal (Rizieq, 2026-12-21): same feel as
 * the chapter editor — tap the thing, a modal pops with the
 * quoted target, its thread, and one composer. Node/tag clicks
 * filter the thread to that context; whole-target clicks show
 * the target's general thread.
 */
export function NovelTargetCommentModal({
  slug,
  target,
  context,
  currentUserId,
  onClose,
  onCreated,
}: {
  slug: string;
  target: NovelCommentTarget;
  context: TargetCommentContext;
  currentUserId: string;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const { lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const { comments, setComments, state, load } = useTargetComments(slug, target);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const label = TARGET_COMMENT_LABELS[target][lang];
  const contextKey = context.key ?? "";
  const rows = comments.filter((c) => c.contextKey === contextKey);

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const created = await createTargetComment(
        slug,
        target,
        body,
        contextKey
          ? { key: contextKey, label: context.label }
          : undefined,
      );
      setComments((prev) => [...prev, created]);
      setDraft("");
      onCreated?.();
    } catch {
      setNotice(L("Komentar gagal terkirim.", "Comment failed to send."));
    } finally {
      setBusy(false);
    }
  };

  const reply = async (comment: NovelTargetComment, body: string) => {
    setNotice(null);
    try {
      const created = await replyToTargetComment(comment.id, body);
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, replies: [...c.replies, created] }
            : c,
        ),
      );
      return true;
    } catch {
      setNotice(L("Balasan gagal terkirim.", "Reply failed to send."));
      return false;
    }
  };

  return (
    <ModalShell
      label={`${L("Komentar", "Comments")} · ${context.label}`}
      onClose={onClose}
      closeOnBack
      panelClassName="max-w-lg"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="aks-kicker">
            {`${L("Komentar", "Comments")} · ${label}`}
            {rows.length > 0 && (
              <span className="tabular-nums">{` · ${rows.length}`}</span>
            )}
          </p>
          <h2 className="aks-dialog-title mt-1 break-words">{context.label}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={L("Tutup", "Close")}
          className="aks-icon-btn -mr-1.5 -mt-1.5 shrink-0 !rounded-full bg-ink/[0.04] dark:bg-white/[0.06] [&_svg]:h-5 [&_svg]:w-5"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {context.quote?.trim() && (
        <p className="mt-3 max-h-28 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words border-l-2 border-ice-deep/40 pl-3 font-reader text-[15px] italic leading-6 text-ink/75 dark:border-ice/50 dark:text-white/75">
          {context.quote.trim()}
        </p>
      )}

      <div className="mt-4 space-y-3">
        {notice && <Notice text={notice} />}
        {state === "loading" ? (
          <SkeletonLines
            label={L("Memuat komentar…", "Loading comments…")}
            lines={3}
          />
        ) : state === "error" ? (
          <div>
            <p
              role="alert"
              className="text-sm font-semibold text-ink/80 dark:text-white/80"
            >
              {L("Komentar gagal dimuat.", "Comments failed to load.")}
            </p>
            <button
              type="button"
              onClick={load}
              className="aks-btn-primary mt-3 !px-5 text-sm"
            >
              {L("Coba lagi", "Retry")}
            </button>
          </div>
        ) : (
          <CommentThread
            comments={rows}
            currentUserId={currentUserId}
            showContext={false}
            onReply={reply}
          />
        )}
      </div>

      <label className="aks-label mt-4">
        {L("Komentar", "Comment")}
        <textarea
          value={draft}
          maxLength={2000}
          rows={3}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={L(
            `Komentar soal ${context.label.toLowerCase()}…`,
            `Comment on ${context.label.toLowerCase()}…`,
          )}
          className="aks-input resize-y text-sm leading-6"
        />
      </label>
      <div className="mt-3 flex gap-1.5">
        <button type="button" onClick={onClose} className="aks-btn-ghost flex-1">
          {L("Batal", "Cancel")}
        </button>
        <button
          type="button"
          disabled={!draft.trim() || busy}
          onClick={() => void submit()}
          className="aks-btn-primary flex-1"
        >
          {L("Kirim", "Send")}
        </button>
      </div>
    </ModalShell>
  );
}

/** Stacked per-target panel — the author's reply surface in the
 *  novel manager (the guest room uses the click modal instead). */
export function NovelTargetComments({
  slug,
  targets,
  currentUserId,
}: {
  slug: string;
  targets: NovelCommentTarget[];
  currentUserId: string;
}) {
  const { lang } = useI18n();
  const L = useCallback(
    (id: string, en: string) => (lang === "id" ? id : en),
    [lang],
  );
  const { comments, setComments, state, load } = useTargetComments(slug);
  const [drafts, setDrafts] = useState<Partial<Record<NovelCommentTarget, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (target: NovelCommentTarget) => {
    const body = (drafts[target] ?? "").trim();
    if (!body || busy) return;
    setBusy(`new:${target}`);
    setNotice(null);
    try {
      const created = await createTargetComment(slug, target, body);
      setComments((prev) => [...prev, created]);
      setDrafts((prev) => ({ ...prev, [target]: "" }));
    } catch {
      setNotice(L("Komentar gagal terkirim.", "Comment failed to send."));
    } finally {
      setBusy(null);
    }
  };

  const reply = async (comment: NovelTargetComment, body: string) => {
    setNotice(null);
    try {
      const created = await replyToTargetComment(comment.id, body);
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, replies: [...c.replies, created] }
            : c,
        ),
      );
      return true;
    } catch {
      setNotice(L("Balasan gagal terkirim.", "Reply failed to send."));
      return false;
    }
  };

  if (state === "loading") {
    return (
      <SkeletonLines
        label={L("Memuat komentar…", "Loading comments…")}
        lines={3}
      />
    );
  }
  if (state === "error") {
    return (
      <div>
        <p role="alert" className="text-sm font-semibold text-ink/80 dark:text-white/80">
          {L("Komentar gagal dimuat.", "Comments failed to load.")}
        </p>
        <button
          type="button"
          onClick={load}
          className="aks-btn-primary mt-3 !px-5 text-sm"
        >
          {L("Coba lagi", "Retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {notice && <Notice text={notice} />}
      {targets.map((target) => {
        const rows = comments.filter((c) => c.target === target);
        const label = TARGET_COMMENT_LABELS[target][lang];
        return (
          <section key={target} aria-label={`${L("Komentar", "Comments")} ${label}`}>
            <h3 className="aks-kicker">
              {`${L("Komentar", "Comments")} · ${label}`}
              {rows.length > 0 && (
                <span className="tabular-nums">{` · ${rows.length}`}</span>
              )}
            </h3>
            <div className="mt-3">
              <CommentThread
                comments={rows}
                currentUserId={currentUserId}
                showContext
                onReply={reply}
              />
            </div>
            <div className="mt-3 flex gap-1.5">
              <input
                value={drafts[target] ?? ""}
                maxLength={2000}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [target]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void submit(target);
                  }
                }}
                placeholder={L(
                  `Komentar soal ${label.toLowerCase()}…`,
                  `Comment on the ${label.toLowerCase()}…`,
                )}
                aria-label={`${L("Komentar", "Comment")} ${label}`}
                className="aks-input !mt-0 min-w-0 flex-1 text-sm"
              />
              <button
                type="button"
                disabled={!(drafts[target] ?? "").trim() || busy === `new:${target}`}
                onClick={() => void submit(target)}
                className="aks-btn-primary shrink-0"
              >
                {L("Kirim", "Send")}
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
