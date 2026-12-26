"use client";

// Komentar di bawah Klasifikasi detail materi. Publik membaca,
// member login komentar/balas/hapus miliknya, admin moderasi.

import Link from "@/components/LocaleLink";
import { useConfirm } from "@/components/ConfirmDialog";
import { useCallback, useEffect, useState } from "react";
import { API_URL, authFetch, isAdminRole } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { variantImageSrc, variantSrcSet } from "@/lib/optimizedImage";

interface MaterialComment {
  id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
  mine: boolean;
  author: {
    id: string;
    display_name: string;
    username: string | null;
    avatar_url: string | null;
    role: string;
  };
  replies: MaterialComment[];
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return "baru saja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "numeric", month: "short", year: "numeric",
  });
}

export function MateriComments({ slug }: { slug: string }) {
  const confirm = useConfirm();
  const { user, loading: authLoading } = useAuth();
  const [comments, setComments] = useState<MaterialComment[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `${API_URL}/api/v1/akspen-materials/${encodeURIComponent(slug)}/comments`,
        { cache: "no-store", credentials: "include" },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        comments?: MaterialComment[]; total?: number;
      };
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
      setError("");
    } catch {
      setError("Komentar belum bisa dimuat. Coba lagi sebentar.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load, user?.id]);

  const submit = async (body: string, parentId: string | null) => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      await authFetch(
        `/api/v1/akspen-materials/${encodeURIComponent(slug)}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ body: text, parent_id: parentId }),
        },
      );
      if (parentId) { setReplyDraft(""); setReplyTo(null); }
      else setDraft("");
      await load();
    } catch {
      setError("Komentar gagal dikirim. Coba lagi ya.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busy || !await confirm("Hapus komentar ini?")) return;
    setBusy(true);
    setError("");
    try {
      await authFetch(
        `/api/v1/akspen-materials/${encodeURIComponent(slug)}/comments/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      await load();
    } catch {
      setError("Komentar gagal dihapus. Coba lagi ya.");
    } finally {
      setBusy(false);
    }
  };

  const canModerate = isAdminRole(user?.role);

  const renderComment = (c: MaterialComment, isReply: boolean) => (
    <article key={c.id} className={isReply ? "ml-6 mt-4 sm:ml-12" : "mt-6"}>
      <div className="flex items-start gap-3">
        {c.author.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={variantImageSrc(c.author.avatar_url, 160) ?? c.author.avatar_url}
            srcSet={variantSrcSet(c.author.avatar_url, [160], 512)}
            sizes="36px"
            alt="" draggable={false} loading="lazy" decoding="async"
            onError={(e) => {
              const img = e.currentTarget;
              if (img.dataset.fallback !== "1") {
                img.dataset.fallback = "1";
                img.removeAttribute("srcset");
                img.src = c.author.avatar_url as string;
              }
            }}
            className="h-9 w-9 shrink-0 rounded-full object-cover" />
        ) : (
          <span aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white">
            {(c.author.display_name || "?").slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-ink/[0.05] px-4 py-3 dark:bg-white/[0.07]">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="min-w-0 break-words font-bold">{`${c.author.display_name} `}</span>
            {(c.author.role === "admin" || c.author.role === "super_admin") && (
              <span className="rounded-full bg-ice-calm px-2 py-0.5 text-[11px] font-bold text-white">
                Admin
              </span>
            )}
            <span className="text-xs text-ink/50 dark:text-white/50">
              {timeAgo(c.created_at)}
            </span>
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed">
            {c.body}
          </p>
          <div className="mt-2 flex gap-4 text-[13px] font-semibold">
            {user && !isReply && (
              <button type="button" className="inline-flex min-h-[44px] items-center text-ice-deep dark:text-ice-bright"
                onClick={() => { setReplyTo(replyTo === c.id ? null : c.id); setReplyDraft(""); }}>
                Balas
              </button>
            )}
            {(c.mine || canModerate) && (
              <button type="button" disabled={busy}
                className="inline-flex min-h-[44px] items-center text-red-600 dark:text-red-400"
                onClick={() => void remove(c.id)}>
                Hapus
              </button>
            )}
          </div>
        </div>
      </div>
      {replyTo === c.id && user && (
        <div className="ml-0 mt-3 sm:ml-12">
          <textarea value={replyDraft} rows={2} maxLength={1000} autoFocus
            onChange={(e) => setReplyDraft(e.target.value)}
            placeholder={`Balas ${c.author.display_name}…`}
            className="aks-input w-full resize-y" />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" className="aks-btn-ghost aks-btn-sm"
              onClick={() => setReplyTo(null)}>Batal</button>
            <button type="button" disabled={busy || !replyDraft.trim()}
              className="aks-btn-primary aks-btn-sm"
              onClick={() => void submit(replyDraft, c.id)}>
              Kirim Balasan
            </button>
          </div>
        </div>
      )}
      {c.replies.map((r) => renderComment(r, true))}
    </article>
  );

  return (
    <section aria-label="Komentar" className="mt-12 border-t border-ink/10 pt-8 dark:border-white/10">
      <h2 className="aks-section-title">
        {`Komentar${total > 0 ? ` (${total})` : ""}`}
      </h2>

      {authLoading ? null : user ? (
        <div className="mt-5">
          <label htmlFor="komentar-materi" className="sr-only">Tulis komentar</label>
          <textarea id="komentar-materi" value={draft} rows={3} maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Tulis komentar atau pertanyaan soal materi ini…"
            className="aks-input w-full resize-y" />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-ink/50 dark:text-white/50">
              {draft.length}/1000
            </span>
            <button type="button" disabled={busy || !draft.trim()}
              className="aks-btn-primary aks-btn-sm"
              onClick={() => void submit(draft, null)}>
              Kirim Komentar
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink/70 dark:text-white/70">
          <Link href={`/login?next=/materi/${slug}`} className="inline-flex min-h-[44px] items-center font-bold text-ice-deep dark:text-ice-bright">
            Masuk
          </Link>{" atau "}
          <Link href={`/register?next=/materi/${slug}`} className="inline-flex min-h-[44px] items-center font-bold text-ice-deep dark:text-ice-bright">
            Daftar
          </Link>
          {" dulu buat ikut komentar."}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">{error}</p>
          <button type="button" className="aks-btn-secondary" onClick={() => { setLoading(true); void load(); }}>Coba Lagi</button>
        </div>
      )}

      {loading ? (
        <p role="status" className="mt-6 text-sm text-ink/60 dark:text-white/60">Memuat komentar…</p>
      ) : error && comments.length === 0 ? null : comments.length === 0 ? (
        <p className="mt-6 text-sm text-ink/60 dark:text-white/60">
          Belum ada komentar. Jadi yang pertama bertanya atau berbagi.
        </p>
      ) : (
        comments.map((c) => renderComment(c, false))
      )}
    </section>
  );
}
