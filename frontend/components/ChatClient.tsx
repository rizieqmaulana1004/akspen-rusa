"use client";

// Chat (Maulana, 2026-12-16): inbox + thread, WA-like bubbles.
// User mode: support (admin) + direct reader/creator threads,
// new chats started IG-style by username search.
// Admin mode: support inbox from the console + chat reports.
// Polling keeps it fresh without websockets (10s thread, 15s
// inbox), pauses while the tab is hidden, and a transient poll
// failure never replaces a good thread/inbox with an error.

import Link from "@/components/LocaleLink";
import { profileHref } from "@/lib/profileHref";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  adminFetchChatReports,
  adminResolveChatReport,
  adminSetChatStatus,
  blockChatUser,
  fetchChatConversations,
  fetchChatMessages,
  fetchChatPeople,
  reportChatConversation,
  sendChatMessage,
  startDirectChat,
  startSupportChat,
  unblockChatUser,
  type ChatConversation,
  type ChatMessage,
  type ChatPerson,
  type ChatReport,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  CHAT_READ_EVENT,
  appendInboxPage,
  chatErrorKey,
  chatReportStatusKey,
  daySeparatorKind,
  isNearBottom,
  isReadByPeer,
  isValidReportReason,
  mergeInboxPage,
  normalizePeopleQuery,
  startsNewDay,
} from "@/lib/chatHelpers";
import { useI18n } from "@/lib/i18n";
import { ModalShell } from "@/components/ModalShell";

const INBOX_LIMIT = 30;
const MAX_BODY = 2000;

function timeLabel(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    ...(sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { day: "numeric", month: "short" }),
  }).format(d);
}

function clockLabel(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function dateLabel(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
}

function Avatar({
  name,
  url,
  small = false,
}: {
  name: string;
  url?: string | null;
  small?: boolean;
}) {
  const size = small ? "h-10 w-10" : "h-12 w-12";
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        onError={() => setFailed(true)}
        className={`${size} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-ice-soft font-reader font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright ${
        small ? "text-base" : "text-lg"
      }`}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** IG-style new chat: search a username (with or without @),
 * tap the person, land straight in the thread. The server only
 * returns people this user may chat with, so an empty result
 * says so honestly instead of showing dead buttons. */
function NewMessageDialog({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (conversationId: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<ChatPerson[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const seqRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // ModalShell focuses its panel on mount; take focus back for
  // the search box so typing works immediately (desktop + HP).
  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const q = normalizePeopleQuery(query);
    if (!q) {
      seqRef.current += 1;
      setPeople(null);
      setSearching(false);
      setSearchError(false);
      return;
    }
    setSearching(true);
    const seq = ++seqRef.current;
    const timer = window.setTimeout(() => {
      fetchChatPeople(q)
        .then((found) => {
          if (seqRef.current !== seq) return;
          setPeople(found);
          setSearchError(false);
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setPeople([]);
          setSearchError(true);
        })
        .finally(() => {
          if (seqRef.current === seq) setSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function openPerson(person: ChatPerson) {
    if (startingId) return;
    setStartingId(person.id);
    setStartError(null);
    try {
      const conv = await startDirectChat(person.id);
      onOpen(conv.id);
    } catch (err) {
      setStartError(t[chatErrorKey(err)]);
      setStartingId(null);
    }
  }

  return (
    <ModalShell label={t["chat.newMessage"]} onClose={onClose}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="aks-h3">{t["chat.newMessage"]}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.menuClose}
          className="aks-icon-btn"
        >
          ×
        </button>
      </div>
      <div className="relative mt-3">
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t["chat.peoplePlaceholder"]}
          aria-label={t["chat.peoplePlaceholder"]}
          autoComplete="off"
          autoCapitalize="none"
          className="aks-input !mt-0"
        />
      </div>
      {startError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {startError}
        </p>
      )}
      <div className="mt-3 max-h-[50dvh] overflow-y-auto">
        {people === null && !searching ? (
          <p className="aks-meta py-4 text-center">{t["chat.peopleHint"]}</p>
        ) : searching && (people === null || people.length === 0) ? (
          <p role="status" className="aks-meta py-4 text-center">
            {t["chat.peopleSearching"]}
          </p>
        ) : searchError ? (
          <p role="alert" className="py-4 text-center text-sm text-danger">
            {t["chat.peopleError"]}
          </p>
        ) : people && people.length === 0 ? (
          <p className="aks-meta px-2 py-4 text-center">
            {t["chat.peopleEmpty"]}
          </p>
        ) : (
          <ul
            aria-busy={searching || undefined}
            className={`divide-y divide-ink/[0.05] dark:divide-white/[0.05] ${
              searching ? "pointer-events-none opacity-60" : ""
            }`}
          >
            {(people ?? []).map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  disabled={startingId !== null}
                  onClick={() => void openPerson(person)}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-ink/[0.03] disabled:opacity-60 dark:hover:bg-white/[0.04]"
                >
                  <Avatar name={person.displayName} url={person.avatarUrl} small />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink dark:text-white">
                      {person.displayName}
                    </span>
                    {person.username && (
                      <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                        @{person.username}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 rounded-md bg-ice-soft px-2 py-1 text-[11px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {startingId === person.id
                      ? t.submitting
                      : person.classification === "creator"
                        ? t["chat.creator"]
                        : t["chat.reader"]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
}

export function ChatClient({ admin = false }: { admin?: boolean }) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const searchParams = useSearchParams();
  const selectedId = searchParams.get("c");
  // Fanshub removed from Pesan (Rizieq, 2026-12-20): readers
  // and creators share this inbox, so no Fanshub tab here.

  // Inbox: server search (debounced) + 30-per-page pagination.
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [inboxTotal, setInboxTotal] = useState(0);
  const [inboxHasMore, setInboxHasMore] = useState(false);
  const [inboxLoading, setInboxLoading] = useState(true);
  const [loadingMoreInbox, setLoadingMoreInbox] = useState(false);
  const [inboxError, setInboxError] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const queryEpochRef = useRef(0);
  const conversationsRef = useRef<ChatConversation[]>([]);
  conversationsRef.current = conversations;

  // Thread.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Older pages loaded on demand; the 10s poll only refreshes the
  // newest page, so history lives separately and is merged for
  // display (deduped by id).
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const olderRef = useRef<ChatMessage[]>([]);
  olderRef.current = older;
  const [active, setActive] = useState<ChatConversation | null>(null);
  // Drafts are per-thread: switching threads never carries text.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = selectedId ? (drafts[selectedId] ?? "") : "";
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showNewPill, setShowNewPill] = useState(false);
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [supportPending, setSupportPending] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportPending, setReportPending] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blockPending, setBlockPending] = useState(false);
  const [reports, setReports] = useState<ChatReport[]>([]);
  const [reportsError, setReportsError] = useState(false);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(
    null,
  );

  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  // Stable loadThread across language switches (no thread reset
  // just because the dictionary identity changed).
  const tRef = useRef(t);
  tRef.current = t;
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevLastRef = useRef<{ thread: string | null; id: string | null }>({
    thread: null,
    id: null,
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const reportTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!reportOpen) return;
    const timer = window.setTimeout(
      () => reportTextareaRef.current?.focus(),
      60,
    );
    return () => window.clearTimeout(timer);
  }, [reportOpen]);

  const loadInbox = useCallback(
    async (source: "search" | "poll" | "more" | "manual", offset = 0) => {
      const epoch = queryEpochRef.current;
      if (source === "more") setLoadingMoreInbox(true);
      try {
        const page = await fetchChatConversations(admin, {
          q: debouncedQuery || undefined,
          limit: INBOX_LIMIT,
          offset,
        });
        if (queryEpochRef.current !== epoch) return;
        setConversations((prev) =>
          source === "more"
            ? appendInboxPage(prev, page.conversations)
            : mergeInboxPage(prev, page.conversations),
        );
        setInboxTotal(page.total);
        setInboxHasMore(page.hasMore);
        setInboxError(false);
      } catch {
        if (queryEpochRef.current !== epoch) return;
        // Poll failures stay silent over a good inbox; a failed
        // first/search/manual load says so with a retry.
        if (source !== "poll") setInboxError(true);
      } finally {
        if (queryEpochRef.current === epoch) {
          setInboxLoading(false);
          setLoadingMoreInbox(false);
        }
      }
    },
    [admin, debouncedQuery],
  );
  const loadInboxRef = useRef(loadInbox);
  loadInboxRef.current = loadInbox;

  // Debounce the inbox search box into the server query.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  // A new search (or first mount) resets the list and reloads.
  useEffect(() => {
    queryEpochRef.current += 1;
    setConversations([]);
    setInboxTotal(0);
    setInboxHasMore(false);
    setInboxError(false);
    setInboxLoading(true);
    void loadInbox("search");
    // loadInbox identity follows debouncedQuery; this effect is
    // the search trigger, so it must not also fire on admin/t.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery]);

  const loadThread = useCallback(
    async (id: string, initial = false) => {
      try {
        const { conversation, messages: msgs, hasMore: more } =
          await fetchChatMessages(id, admin);
        if (selectedIdRef.current !== id) return;
        if (olderRef.current.length === 0) setHasMoreOlder(more);
        setActive((prev) => {
          const fromInbox = conversationsRef.current.find((c) => c.id === id);
          return {
            ...conversation,
            peer: conversation.peer ?? fromInbox?.peer ?? prev?.peer ?? null,
            blockedByMe: fromInbox?.blockedByMe ?? prev?.blockedByMe ?? false,
            blockedMe: fromInbox?.blockedMe ?? prev?.blockedMe ?? false,
            peerLastReadAt:
              conversation.peerLastReadAt ??
              fromInbox?.peerLastReadAt ??
              prev?.peerLastReadAt ??
              null,
          };
        });
        setMessages(msgs);
        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, unreadCount: 0 } : c)),
        );
        if (initial) window.dispatchEvent(new Event(CHAT_READ_EVENT));
      } catch (err) {
        if (selectedIdRef.current !== id) return;
        // Only the initial load surfaces an error; a transient
        // poll failure keeps the thread on screen untouched.
        if (initial) {
          const key = chatErrorKey(err);
          setError(
            key === "chat.errGeneric" ? tRef.current.errNotFound : tRef.current[key],
          );
        }
      }
    },
    [admin],
  );
  const loadThreadRef = useRef(loadThread);
  loadThreadRef.current = loadThread;

  // Inbox poll + refresh-on-return, paused while hidden.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadInboxRef.current("poll");
    }, 15000);
    const onVisible = () => {
      if (document.hidden) return;
      void loadInboxRef.current("poll");
      const id = selectedIdRef.current;
      if (id) void loadThreadRef.current(id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    setOlder([]);
    setHasMoreOlder(false);
    setMenuOpen(false);
    setShowNewPill(false);
    nearBottomRef.current = true;
    prevLastRef.current = { thread: selectedId, id: null };
    if (!selectedId) {
      setActive(null);
      setMessages([]);
      return;
    }
    setActive(null);
    setMessages([]);
    setError(null);
    void loadThread(selectedId, true);
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadThread(selectedId);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [selectedId, loadThread]);

  const visibleMessages = useMemo(() => {
    const seen = new Set<string>();
    return [...older, ...messages].filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [older, messages]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
    nearBottomRef.current = true;
    setShowNewPill(false);
  }, []);

  // Auto-scroll only for a fresh thread, own messages, or when
  // already near the bottom; otherwise offer the new-message pill.
  useEffect(() => {
    const last = visibleMessages[visibleMessages.length - 1];
    if (!selectedId || !last) return;
    const prev = prevLastRef.current;
    if (prev.thread === selectedId && prev.id === last.id) return;
    const firstOfThread = prev.thread !== selectedId || prev.id === null;
    prevLastRef.current = { thread: selectedId, id: last.id };
    if (firstOfThread) {
      scrollToBottom("auto");
    } else if (last.senderId === user?.id || nearBottomRef.current) {
      scrollToBottom("smooth");
    } else {
      setShowNewPill(true);
    }
  }, [visibleMessages, selectedId, user?.id, scrollToBottom]);

  // Textarea autogrow, capped at ~5 lines.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft, selectedId, active?.id]);

  // ⋯ menu closes on outside click / Esc.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const loadReports = useCallback(async () => {
    try {
      setReports(await adminFetchChatReports());
      setReportsError(false);
    } catch {
      setReportsError(true);
    }
  }, []);

  useEffect(() => {
    if (admin) void loadReports();
  }, [admin, loadReports]);

  const select = (id: string | null) => {
    setMenuOpen(false);
    setError(null);
    setNotice(null);
    router.replace(
      localizedHref(
        id
          ? `${admin ? "/admin/chat" : "/chat"}?c=${id}`
          : admin
            ? "/admin/chat"
            : "/chat",
      ),
    );
  };

  async function openSupport() {
    if (supportPending) return;
    setSupportPending(true);
    setError(null);
    try {
      const conv = await startSupportChat();
      await loadInboxRef.current("manual");
      select(conv.id);
    } catch (err) {
      setError(t[chatErrorKey(err)]);
    } finally {
      setSupportPending(false);
    }
  }

  async function onSend() {
    const body = draft.trim();
    const threadId = selectedId;
    if (!body || !threadId || sendingId) return;
    setSendingId(threadId);
    setError(null);
    try {
      const msg = await sendChatMessage(threadId, body, admin);
      if (selectedIdRef.current === threadId) {
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
        );
      }
      // Clear only the text that was sent; anything typed while
      // sending (or in another thread) stays put.
      setDrafts((prev) =>
        (prev[threadId] ?? "").trim() === body
          ? { ...prev, [threadId]: "" }
          : prev,
      );
      void loadInboxRef.current("poll");
    } catch (err) {
      // Draft is untouched on failure — the user just retries.
      setError(t[chatErrorKey(err)]);
    } finally {
      setSendingId(null);
    }
  }

  async function loadOlder() {
    const first = visibleMessages[0];
    if (!selectedId || !first || loadingOlder) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    try {
      const { messages: page, hasMore: more } = await fetchChatMessages(
        selectedId,
        admin,
        `${first.createdAt}|${first.id}`,
      );
      setOlder((prev) => [...page, ...prev]);
      setHasMoreOlder(more);
      // Keep the reading position anchored after prepending.
      window.requestAnimationFrame(() => {
        const box = scrollRef.current;
        if (box) box.scrollTop = prevTop + (box.scrollHeight - prevHeight);
      });
    } catch {
      // Keep the button; the reader can retry.
    } finally {
      setLoadingOlder(false);
    }
  }

  async function toggleThreadStatus() {
    if (!active) return;
    const next = active.status === "closed" ? "open" : "closed";
    setMenuOpen(false);
    try {
      await adminSetChatStatus(active.id, next);
      setActive((prev) => (prev ? { ...prev, status: next } : prev));
      void loadInboxRef.current("poll");
    } catch (err) {
      setError(t[chatErrorKey(err)]);
    }
  }

  async function unblockPeer() {
    if (!active?.peer) return;
    setMenuOpen(false);
    try {
      await unblockChatUser(active.peer.id);
      setActive((prev) => (prev ? { ...prev, blockedByMe: false } : prev));
      setNotice(t["chat.unblockedDone"]);
      void loadInboxRef.current("poll");
    } catch (err) {
      setError(t[chatErrorKey(err)]);
    }
  }

  async function confirmBlock() {
    if (!active?.peer || blockPending) return;
    setBlockPending(true);
    setBlockError(null);
    try {
      await blockChatUser(active.peer.id);
      setActive((prev) => (prev ? { ...prev, blockedByMe: true } : prev));
      setBlockConfirmOpen(false);
      setNotice(t["chat.blockedDone"]);
      void loadInboxRef.current("poll");
    } catch (err) {
      setBlockError(t[chatErrorKey(err)]);
    } finally {
      setBlockPending(false);
    }
  }

  async function submitReport() {
    if (!active || reportPending) return;
    if (!isValidReportReason(reportReason)) {
      setReportError(t["chat.reportMin"]);
      return;
    }
    setReportPending(true);
    setReportError(null);
    try {
      await reportChatConversation(active.id, reportReason.trim(), admin);
      setReportOpen(false);
      setReportReason("");
      setNotice(t["chat.reportSent"]);
      if (admin) void loadReports();
    } catch (err) {
      setReportError(t[chatErrorKey(err)]);
    } finally {
      setReportPending(false);
    }
  }

  async function resolveReport(rep: ChatReport, status: "actioned" | "dismissed") {
    if (resolvingReportId) return;
    setResolvingReportId(rep.id);
    try {
      await adminResolveChatReport(rep.id, status);
      setReports((prev) =>
        prev.map((x) => (x.id === rep.id ? { ...x, status } : x)),
      );
    } catch (err) {
      setError(t[chatErrorKey(err)]);
    } finally {
      setResolvingReportId(null);
    }
  }

  const peerName = (c: ChatConversation) =>
    c.kind === "support" && !admin
      ? t["chat.support"]
      : (c.peer?.displayName ?? t["chat.support"]);

  const blocked = Boolean(active?.blockedByMe || active?.blockedMe);
  const closed = active?.status === "closed" && !admin;
  const canBlock = Boolean(!admin && active?.kind === "direct" && active.peer);
  const canReport = Boolean(active && (admin ? active.peer : true));
  const canToggleStatus = Boolean(admin && active?.kind === "support");
  const showMenu = canBlock || canReport || canToggleStatus;
  const showLoadMoreInbox =
    inboxHasMore && conversations.length < inboxTotal;
  const lastOwnIndex = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i -= 1) {
      if (visibleMessages[i].senderId === user?.id) return i;
    }
    return -1;
  })();

  const inboxBanner = (
    <>
      {notice && (
        <p
          role="status"
          className="border-b border-ink/[0.07] px-4 py-2 text-sm text-ice-deep dark:border-white/[0.07] dark:text-ice-bright lg:hidden"
        >
          {notice}
        </p>
      )}
      {error && !selectedId && (
        <p
          role="alert"
          className="border-b border-ink/[0.07] px-4 py-2 text-sm text-danger dark:border-white/[0.07] lg:hidden"
        >
          {error}
        </p>
      )}
    </>
  );

  return (
    <div className="grid lg:h-[calc(100dvh-12.5rem)] lg:min-h-[520px] lg:grid-cols-[360px_minmax(0,1fr)] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-ink/10 lg:bg-white lg:shadow-card dark:lg:border-white/10 dark:lg:bg-graphite-surface">
      {/* Inbox */}
      <section
        aria-label={t["chat.title"]}
        className={`h-[calc(100dvh-12.5rem)] min-h-[440px] flex-col overflow-hidden lg:h-full lg:border-r lg:border-ink/[0.07] dark:lg:border-white/[0.07] ${
          selectedId ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="shrink-0 px-4 pb-2 pt-3">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink/40 dark:text-white/40">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t["chat.searchPlaceholder"]}
                aria-label={t["chat.searchLabel"]}
                autoComplete="off"
                className={`aks-input !mt-0 !rounded-full !pl-11 ${query ? "!pr-12" : ""}`}
              />
              {query && (
                <button
                  type="button"
                  aria-label={t["chat.clearSearch"]}
                  onClick={() => {
                    setQuery("");
                    setDebouncedQuery("");
                  }}
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink/55 hover:text-ink dark:text-white/55 dark:hover:text-white"
                >
                  ×
                </button>
              )}
            </div>
            {!admin && (
              <button
                type="button"
                onClick={() => setNewMessageOpen(true)}
                aria-label={t["chat.newMessage"]}
                title={t["chat.newMessage"]}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ice-calm text-[22px] font-light leading-none text-white transition hover:bg-ice-calmHover active:scale-[0.97]"
              >
                +
              </button>
            )}
          </div>
        </div>
        {inboxBanner}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!admin &&
            !conversations.some((c) => c.kind === "support") &&
            (!debouncedQuery ||
              "admin akspen rusa".includes(debouncedQuery.toLowerCase()) ||
              t["chat.support"]
                .toLowerCase()
                .includes(debouncedQuery.toLowerCase())) && (
              <button
                type="button"
                disabled={supportPending}
                onClick={() => void openSupport()}
                className="flex min-h-[68px] w-full items-center gap-3 border-b border-ink/[0.05] px-4 py-3 text-left transition-colors hover:bg-ink/[0.03] disabled:opacity-60 dark:border-white/[0.05] dark:hover:bg-white/[0.04]"
              >
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-graphite font-reader text-lg font-bold text-white dark:bg-white/10">
                  A
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-ink dark:text-white">
                    {t["chat.support"]}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-ink/60 dark:text-white/60">
                    {supportPending ? t.submitting : t["chat.supportSub"]}
                  </span>
                </span>
              </button>
            )}
          {inboxLoading && conversations.length === 0 ? (
            <div role="status" aria-label={t["chat.loading"]} className="px-4 py-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex animate-pulse items-center gap-3 py-2.5">
                  <span className="h-11 w-11 shrink-0 rounded-full bg-ink/[0.07] dark:bg-white/[0.08]" />
                  <span className="min-w-0 flex-1">
                    <span className="block h-3.5 w-2/5 rounded bg-ink/[0.07] dark:bg-white/[0.08]" />
                    <span className="mt-2 block h-3 w-3/4 rounded bg-ink/[0.05] dark:bg-white/[0.06]" />
                  </span>
                </div>
              ))}
            </div>
          ) : inboxError && conversations.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p role="alert" className="aks-empty-title">
                {t["chat.inboxError"]}
              </p>
              <button
                type="button"
                className="aks-btn-secondary mt-3 px-4 text-sm"
                onClick={() => {
                  setInboxLoading(true);
                  void loadInbox("manual");
                }}
              >
                {t["chat.retry"]}
              </button>
            </div>
          ) : conversations.length === 0 ? (
            debouncedQuery ? (
              <div className="px-4 py-8 text-center">
                <p className="aks-empty-title">{t["chat.searchEmpty"]}</p>
                <p className="aks-empty-sub">{t["chat.searchEmptySub"]}</p>
                <button
                  type="button"
                  className="aks-btn-secondary mt-3 px-4 text-sm"
                  onClick={() => {
                    setQuery("");
                    setDebouncedQuery("");
                  }}
                >
                  {t["chat.resetSearch"]}
                </button>
              </div>
            ) : (
              <div className="px-4 py-8">
                <p className="aks-empty-title">{t["chat.empty"]}</p>
                {!admin && <p className="aks-empty-sub">{t["chat.emptySub"]}</p>}
              </div>
            )
          ) : (
            <>
              <ul className="divide-y divide-ink/[0.05] dark:divide-white/[0.05]">
                {conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => select(c.id)}
                      aria-current={selectedId === c.id ? "true" : undefined}
                      className={`flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${
                        selectedId === c.id ? "bg-ice-soft/60 dark:bg-ice/10" : ""
                      }`}
                    >
                      <Avatar name={peerName(c)} url={c.peer?.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink dark:text-white">
                            {`${peerName(c)} `}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-ink/45 dark:text-white/45">
                            {timeLabel(c.lastMessageAt, lang)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[13px] text-ink/60 dark:text-white/60">
                            {`${c.lastBody
                              ? `${c.lastFromMe ? `${t["chat.you"]}: ` : ""}${c.lastBody}`
                              : c.kind === "support"
                                ? t["chat.supportSub"]
                                : ""} `}
                          </span>
                          {c.unreadCount > 0 && (
                            <span
                              aria-label={t["chat.unreadLabel"].replace(
                                "{count}",
                                String(c.unreadCount),
                              )}
                              className="inline-flex min-h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-ice-calm px-1 text-[10px] font-bold text-white"
                            >
                              {c.unreadCount > 99 ? "99+" : c.unreadCount}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {showLoadMoreInbox && (
                <div className="px-4 py-3 text-center">
                  <button
                    type="button"
                    disabled={loadingMoreInbox}
                    onClick={() =>
                      void loadInbox("more", conversations.length)
                    }
                    className="aks-btn-secondary min-h-[44px] px-4 text-sm"
                  >
                    {loadingMoreInbox ? t.submitting : t["chat.loadMore"]}
                  </button>
                </div>
              )}
            </>
          )}

          {admin && (
            <div className="border-t border-ink/[0.07] px-4 py-3 dark:border-white/[0.07]">
              <h3 className="text-sm font-bold text-ink dark:text-white">
                {t["chat.reports"]}
              </h3>
              {reportsError ? (
                <p role="alert" className="mt-1 text-sm text-danger">
                  {`${t["chat.errGeneric"]} `}
                  <button
                    type="button"
                    className="font-semibold underline"
                    onClick={() => void loadReports()}
                  >
                    {t["chat.retry"]}
                  </button>
                </p>
              ) : reports.length === 0 ? (
                <p className="aks-meta mt-1">{t["chat.noReports"]}</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {reports.slice(0, 10).map((rep) => {
                    const statusKey = chatReportStatusKey(rep.status);
                    return (
                      <li
                        key={rep.id}
                        className="rounded-lg border border-ink/[0.07] p-2.5 dark:border-white/[0.07]"
                      >
                        <p className="break-words text-[13px] text-ink dark:text-white">
                          <strong>{rep.reporterName}</strong> → <strong>{rep.reportedName}</strong>
                        </p>
                        <p className="aks-meta mt-0.5 break-words">{rep.reason}</p>
                        <p className="aks-meta mt-1">
                          {statusKey ? t[statusKey] : rep.status}
                        </p>
                        <span className="mt-1.5 flex flex-wrap gap-1.5">
                          {rep.conversationId && (
                            <button
                              type="button"
                              className="aks-pill"
                              onClick={() => select(rep.conversationId)}
                            >
                              {t["chat.openConversation"]}
                            </button>
                          )}
                          {rep.status === "open" && (
                            <>
                              <button
                                type="button"
                                disabled={resolvingReportId !== null}
                                className="aks-pill"
                                onClick={() => void resolveReport(rep, "actioned")}
                              >
                                {t["chat.actioned"]}
                              </button>
                              <button
                                type="button"
                                disabled={resolvingReportId !== null}
                                className="aks-pill"
                                onClick={() => void resolveReport(rep, "dismissed")}
                              >
                                {t["chat.dismiss"]}
                              </button>
                            </>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Thread */}
      <section
        aria-label={active ? peerName(active) : t["chat.title"]}
        className={`relative h-[calc(100dvh-12.5rem)] min-h-[440px] flex-col overflow-hidden lg:h-full ${
          selectedId ? "flex" : "hidden lg:flex"
        }`}
      >
        {!selectedId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="text-sm text-ice-deep dark:text-ice-bright">
                {notice}
              </p>
            )}
            <p className="aks-meta">{t["chat.pickThread"]}</p>
          </div>
        ) : !active ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            {error ? (
              <>
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
                <span className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    className="aks-btn-secondary px-4 text-sm lg:hidden"
                    onClick={() => select(null)}
                  >
                    ← {t["chat.back"]}
                  </button>
                  <button
                    type="button"
                    className="aks-btn-primary px-4 text-sm"
                    onClick={() => {
                      setError(null);
                      void loadThread(selectedId, true);
                    }}
                  >
                    {t["chat.retry"]}
                  </button>
                </span>
              </>
            ) : (
              <p role="status" className="aks-meta">
                {t["chat.loading"]}
              </p>
            )}
          </div>
        ) : (
          <>
            <header className="z-10 flex shrink-0 items-center gap-2 border-b border-ink/[0.07] bg-white/80 px-3 py-2.5 backdrop-blur dark:border-white/[0.07] dark:bg-graphite/80 sm:px-4">
              <button
                type="button"
                onClick={() => select(null)}
                aria-label={t["chat.backToInbox"]}
                className="aks-btn-ghost shrink-0 px-2.5 text-sm lg:hidden"
              >
                <span aria-hidden="true">←</span>
                <span className="hidden min-[400px]:inline">
                  {t["chat.back"]}
                </span>
              </button>
              {active.kind === "direct" && active.peer ? (
                <Link
                  href={profileHref(active.peer.username, active.peer.id)}
                  aria-label={t["chat.viewProfile"].replace(
                    "{name}",
                    peerName(active),
                  )}
                  className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-lg px-1 transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                >
                  <Avatar name={peerName(active)} url={active.peer.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink dark:text-white">
                      {`${peerName(active)} `}
                    </span>
                    <span className="aks-meta block truncate">
                      {active.peer.username ? `@${active.peer.username} · ` : ""}
                      {active.peer.classification === "creator"
                        ? t["chat.creator"]
                        : t["chat.reader"]}
                    </span>
                  </span>
                </Link>
              ) : (
                <div className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 px-1">
                  <Avatar name={peerName(active)} url={active.peer?.avatarUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink dark:text-white">
                      {peerName(active)}
                    </p>
                    <p className="aks-meta truncate">
                      {active.kind === "support" && !admin
                        ? t["chat.supportSub"]
                        : active.peer
                          ? `${active.peer.username ? `@${active.peer.username} · ` : ""}${
                              active.peer.classification === "creator"
                                ? t["chat.creator"]
                                : t["chat.reader"]
                            }`
                          : ""}
                    </p>
                  </div>
                </div>
              )}
              {showMenu && (
                <div className="relative shrink-0" ref={menuRef}>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    aria-label={t["chat.menu"]}
                    onClick={() => setMenuOpen((v) => !v)}
                    className="aks-icon-btn text-lg leading-none"
                  >
                    ⋯
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      className="aks-dropdown absolute right-0 top-full z-20 mt-1 w-52 max-w-[calc(100vw-2rem)] rounded-lg border border-ink/10 bg-white/90 p-1.5 shadow-lg backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/90"
                    >
                      {canToggleStatus && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-ink hover:bg-ink/[0.04] dark:text-white dark:hover:bg-white/[0.06]"
                          onClick={() => void toggleThreadStatus()}
                        >
                          {active.status === "closed"
                            ? t["chat.reopenThread"]
                            : t["chat.closeThread"]}
                        </button>
                      )}
                      {canBlock &&
                        (active.blockedByMe ? (
                          <button
                            type="button"
                            role="menuitem"
                            className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-ink hover:bg-ink/[0.04] dark:text-white dark:hover:bg-white/[0.06]"
                            onClick={() => void unblockPeer()}
                          >
                            {t["chat.unblock"]}
                          </button>
                        ) : (
                          <button
                            type="button"
                            role="menuitem"
                            className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-danger hover:bg-danger-soft dark:hover:bg-danger/10"
                            onClick={() => {
                              setMenuOpen(false);
                              setBlockError(null);
                              setBlockConfirmOpen(true);
                            }}
                          >
                            {t["chat.block"]}
                          </button>
                        ))}
                      {canReport && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-ink hover:bg-ink/[0.04] dark:text-white dark:hover:bg-white/[0.06]"
                          onClick={() => {
                            setMenuOpen(false);
                            setReportError(null);
                            setReportOpen(true);
                          }}
                        >
                          {t["chat.report"]}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </header>

            <div
              ref={scrollRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                nearBottomRef.current = isNearBottom(el);
                if (nearBottomRef.current) setShowNewPill(false);
              }}
              className="min-h-0 flex-1 overflow-y-auto bg-ice-soft/30 px-3 py-4 dark:bg-black/20 sm:px-5"
            >
              <div className="mx-auto flex max-w-2xl flex-col gap-1.5">
                {hasMoreOlder && (
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void loadOlder()}
                    className="aks-btn-secondary mx-auto mb-2 min-h-[44px] px-4 text-sm"
                  >
                    {loadingOlder ? t.submitting : t["chat.loadOlder"]}
                  </button>
                )}
                {visibleMessages.length === 0 && (
                  <p className="aks-meta py-8 text-center">
                    {t["chat.threadEmpty"]}
                  </p>
                )}
                {visibleMessages.map((m, i) => {
                  const mine = m.senderId === user?.id;
                  const separator = startsNewDay(
                    visibleMessages[i - 1]?.createdAt,
                    m.createdAt,
                  )
                    ? daySeparatorKind(m.createdAt)
                    : null;
                  return (
                    <Fragment key={m.id}>
                      {separator && (
                        <div className="my-2 flex justify-center">
                          <span className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-ink/55 shadow-sm dark:bg-graphite-surface dark:text-white/55">
                            {separator === "today"
                              ? t["chat.today"]
                              : separator === "yesterday"
                                ? t["chat.yesterday"]
                                : dateLabel(m.createdAt, lang)}
                          </span>
                        </div>
                      )}
                      <div
                        className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`relative max-w-[82%] px-3 py-2 shadow-sm sm:max-w-[70%] ${
                            mine
                              ? "rounded-2xl rounded-br-sm bg-ice-calm text-white"
                              : "rounded-2xl rounded-bl-sm bg-white text-ink dark:bg-graphite-surface dark:text-white"
                          }`}
                        >
                          {!mine &&
                            (active.kind === "support" || m.senderIsStaff) && (
                              <p className="mb-0.5 text-[11px] font-bold text-ice-deep dark:text-ice-bright">
                                {m.senderIsStaff
                                  ? t["chat.support"]
                                  : m.senderName}
                              </p>
                            )}
                          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                            {m.body}
                          </p>
                          <p
                            className={`mt-0.5 text-right text-[10px] tabular-nums ${
                              mine
                                ? "text-white/70"
                                : "text-ink/40 dark:text-white/40"
                            }`}
                          >
                            {clockLabel(m.createdAt, lang)}
                          </p>
                        </div>
                        {mine &&
                          i === lastOwnIndex &&
                          isReadByPeer(m.createdAt, active.peerLastReadAt) && (
                            <p className="mt-0.5 pr-1 text-[11px] font-semibold text-ice-deep dark:text-ice-bright">
                              ✓✓ {t["chat.read"]}
                            </p>
                          )}
                      </div>
                    </Fragment>
                  );
                })}
              </div>
            </div>

            {/* Pill anchors to this footer wrapper so a tall
                autogrown composer can never cover it. */}
            <div className="relative shrink-0">
            {showNewPill && (
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="absolute -top-12 left-1/2 z-10 flex min-h-[44px] -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-ice-deep px-4 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-ice-calmHover"
              >
                {t["chat.newMessages"]} ↓
              </button>
            )}

            {notice && (
              <p
                role="status"
                className="shrink-0 border-t border-ink/[0.07] px-4 py-2 text-sm text-ice-deep dark:border-white/[0.07] dark:text-ice-bright"
              >
                {notice}
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="shrink-0 border-t border-ink/[0.07] px-4 py-2 text-sm text-danger dark:border-white/[0.07]"
              >
                {error}
              </p>
            )}

            {blocked || closed ? (
              <p className="shrink-0 border-t border-ink/[0.07] px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] text-center text-sm text-ink/60 dark:border-white/[0.07] dark:text-white/60">
                {closed
                  ? t["chat.closed"]
                  : active.blockedByMe
                    ? t["chat.blockedNote"]
                    : t["chat.blockedMeNote"]}
              </p>
            ) : (
              <form
                className="flex shrink-0 items-end gap-2 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onSend();
                }}
              >
                <div className="relative min-w-0 flex-1">
                  <textarea
                    ref={textareaRef}
                    value={draft}
                    onChange={(e) => {
                      if (!selectedId) return;
                      const value = e.target.value;
                      setDrafts((prev) => ({ ...prev, [selectedId]: value }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || e.shiftKey) return;
                      if (e.nativeEvent.isComposing) return;
                      // Phones: Enter is a newline (WA-style);
                      // the Kirim button sends. Desktop: Enter sends.
                      if (window.matchMedia("(pointer: coarse)").matches) {
                        return;
                      }
                      e.preventDefault();
                      void onSend();
                    }}
                    rows={1}
                    maxLength={MAX_BODY}
                    placeholder={t["chat.placeholder"]}
                    aria-label={t["chat.placeholder"]}
                    className={`aks-input !mt-0 max-h-[140px] min-h-[48px] resize-none overflow-y-auto !rounded-[24px] px-5 py-3 shadow-card ${
                      draft.length > 1800 ? "!pb-6" : ""
                    }`}
                  />
                  {draft.length > 1800 && (
                    <span
                      aria-live="polite"
                      className={`absolute bottom-1.5 right-3 text-[11px] tabular-nums ${
                        draft.length >= MAX_BODY
                          ? "font-bold text-danger"
                          : "text-ink/45 dark:text-white/45"
                      }`}
                    >
                      {draft.length}/{MAX_BODY}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={sendingId !== null || !draft.trim()}
                  aria-label={t["chat.send"]}
                  title={t["chat.send"]}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ice-calm text-white transition hover:bg-ice-calmHover active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-ink/15 disabled:text-ink/40 dark:disabled:bg-white/10 dark:disabled:text-white/40"
                >
                  {sendingId ? (
                    <span aria-hidden="true" className="text-sm">…</span>
                  ) : (
                    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
                  )}
                </button>
              </form>
            )}
            </div>
          </>
        )}
      </section>

      {newMessageOpen && !admin && (
        <NewMessageDialog
          onClose={() => setNewMessageOpen(false)}
          onOpen={(id) => {
            setNewMessageOpen(false);
            void loadInboxRef.current("manual");
            select(id);
          }}
        />
      )}

      {reportOpen && active && (
        <ModalShell
          label={t["chat.reportTitle"]}
          onClose={() => setReportOpen(false)}
          closeDisabled={reportPending}
        >
          <h2 className="aks-h3">{t["chat.reportTitle"]}</h2>
          <p className="aks-meta mt-1">{t["chat.reportHint"]}</p>
          <label className="aks-label mt-4" htmlFor="chat-report-reason">
            {t["chat.reportReason"]}
          </label>
          <textarea
            id="chat-report-reason"
            ref={reportTextareaRef}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder={t["chat.reportPlaceholder"]}
            rows={4}
            maxLength={1000}
            aria-invalid={reportError ? "true" : undefined}
            className="aks-input resize-none"
          />
          {reportError && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {reportError}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={reportPending}
              onClick={() => setReportOpen(false)}
              className="aks-btn-secondary px-4 text-sm"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={reportPending}
              onClick={() => void submitReport()}
              className="aks-btn-primary px-4 text-sm"
            >
              {reportPending ? t.submitting : t["chat.reportSubmit"]}
            </button>
          </div>
        </ModalShell>
      )}

      {blockConfirmOpen && active?.peer && (
        <ModalShell
          label={t["chat.blockTitle"]}
          onClose={() => setBlockConfirmOpen(false)}
          closeDisabled={blockPending}
          layer="confirm"
        >
          <h2 className="aks-h3">{t["chat.blockTitle"]}</h2>
          <p className="aks-meta mt-1">
            <strong className="text-ink dark:text-white">{peerName(active)}</strong> — {t["chat.blockHint"]}
          </p>
          {blockError && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {blockError}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={blockPending}
              onClick={() => setBlockConfirmOpen(false)}
              className="aks-btn-secondary px-4 text-sm"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={blockPending}
              onClick={() => void confirmBlock()}
              className="aks-btn-danger px-4 text-sm"
            >
              {blockPending ? t.submitting : t["chat.blockConfirm"]}
            </button>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
