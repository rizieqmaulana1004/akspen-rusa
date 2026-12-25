"use client";

// Bagikan Novel: tombol + dialog berisi preview Kartu Bagikan
// (cover, judul, penulis, genre, sinopsis ringkas, headline/quote
// custom penulis, footer Novelovia) dan aksi bagikan — native
// share, salin tautan, WhatsApp/X/Facebook, unduh gambar OG.
// ShareCardPreview yang sama dipakai editor custom di Studio
// (ShareCardEditor) supaya pratinjau penulis = yang dilihat
// pembaca = gambar OG (palet flat dari lib/shareCard.ts).

import { useEffect, useRef, useState } from "react";
import { Alert, Modal } from "@/components/UiPrimitives";
import { NovelCover } from "@/components/NovelCover";
import { LOGO_LEFT_PATH, LOGO_RIGHT_PATH } from "@/components/Logo";
import { ApiError, fetchNovelDetail, updateShareCard } from "@/lib/api";
import { genreLabel, useI18n, type Dict } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { siteUrl } from "@/lib/site";
import {
  DEFAULT_SHARE_CARD,
  MAX_SHARE_HEADLINE,
  MAX_SHARE_QUOTE,
  SHARE_CARD_LAYOUTS,
  SHARE_CARD_PALETTES,
  SHARE_CARD_THEMES,
  briefSynopsis,
  facebookShareUrl,
  novelShareUrl,
  shareText,
  whatsappShareUrl,
  xShareUrl,
  type ShareCard,
  type ShareCardLayout,
  type ShareCardPalette,
  type ShareCardTheme,
} from "@/lib/shareCard";

export interface ShareCardNovelInfo {
  title: string;
  authorName: string;
  /** Sudah terlokalisasi oleh pemanggil. */
  genreLabel?: string;
  synopsis?: string;
  coverUrl: string | null;
  coverTone?: string;
}

export interface ShareNovelInfo extends ShareCardNovelInfo {
  slug: string;
  /** Public URL key (opaque ID); slug only for API lookups. */
  id?: string;
  /** Bila belum diketahui (mis. dari reader), dialog memuat detail. */
  shareCard?: ShareCard;
}

const THEME_LABEL_KEY: Record<ShareCardTheme, keyof Dict> = {
  ice: "share.themeIce",
  graphite: "share.themeGraphite",
  paper: "share.themePaper",
  rose: "share.themeRose",
};

const LAYOUT_LABEL_KEY: Record<ShareCardLayout, keyof Dict> = {
  classic: "share.layoutClassic",
  bold: "share.layoutBold",
  minimal: "share.layoutMinimal",
};

export function shareThemeLabel(t: Dict, theme: ShareCardTheme): string {
  return t[THEME_LABEL_KEY[theme]];
}

export function shareLayoutLabel(t: Dict, layout: ShareCardLayout): string {
  return t[LAYOUT_LABEL_KEY[layout]];
}

/** Logo Novelovia di atas ground kartu (warna mengikuti tema). */
function CardLogo({
  palette,
  markClassName = "h-[clamp(18px,4.8cqw,26px)] w-[clamp(18px,4.8cqw,26px)]",
  wordmarkClassName = "text-[length:clamp(13px,3.6cqw,19px)]",
}: {
  palette: ShareCardPalette;
  markClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span className="inline-flex min-w-0 shrink-0 items-center gap-[1.6cqw]">
      <svg viewBox="0 0 100 100" aria-hidden="true" className={`shrink-0 ${markClassName}`}>
        <path fill="#38BDF8" d={LOGO_LEFT_PATH} />
        <path fill={palette.logoInk} d={LOGO_RIGHT_PATH} />
      </svg>
      <span
        className={`font-display font-bold leading-none tracking-[-0.02em] ${wordmarkClassName}`}
        style={{ color: palette.text }}
      >
        Novelo<span style={{ color: palette.accent }}>v</span>ia
      </span>
    </span>
  );
}

function CardFooter({
  palette,
  readMore,
  centered = false,
}: {
  palette: ShareCardPalette;
  readMore: string;
  centered?: boolean;
}) {
  if (centered) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-x-[3cqw] gap-y-1 text-center">
        <CardLogo palette={palette} />
        <p
          className="text-[length:clamp(10px,2.6cqw,13px)] font-semibold leading-snug"
          style={{ color: palette.muted }}
        >
          {readMore}
        </p>
      </div>
    );
  }
  return (
    <div
      className="flex items-end justify-between gap-[3cqw] border-t pt-[2.2cqw]"
      style={{ borderColor: palette.border }}
    >
      <CardLogo palette={palette} />
      <p
        className="min-w-0 text-right text-[length:clamp(10px,2.6cqw,13px)] font-semibold leading-snug"
        style={{ color: palette.muted }}
      >
        {readMore}
      </p>
    </div>
  );
}

/**
 * Preview Kartu Bagikan (rasio OG 1200×630). Ukuran teks relatif
 * ke lebar kartu (cqw) supaya kartu yang sama rapi di dialog HP
 * sempit maupun panel Studio lebar. Tema = warna flat, layout =
 * komposisi: classic cover kiri, bold cover kanan full-bleed +
 * judul besar, minimal serba tengah.
 */
export function ShareCardPreview({
  novel,
  shareCard,
  className = "",
}: {
  novel: ShareCardNovelInfo;
  shareCard: ShareCard;
  className?: string;
}) {
  const { t } = useI18n();
  const palette = SHARE_CARD_PALETTES[shareCard.theme];
  const headline = shareCard.headline.trim();
  const quote = shareCard.quote.trim();
  const body = quote || briefSynopsis(novel.synopsis ?? "", 150);
  const kicker = novel.genreLabel?.trim();
  const byline = `${t.by} ${novel.authorName}`;

  const cover = (coverClassName: string) => (
    <NovelCover
      title={novel.title}
      author={novel.authorName}
      genre={kicker}
      coverUrl={novel.coverUrl}
      coverTone={novel.coverTone ?? ""}
      bare
      className={coverClassName}
    />
  );

  const kickerEl = kicker ? (
    <p
      className="line-clamp-1 text-[length:clamp(8px,2.1cqw,12px)] font-bold uppercase leading-snug tracking-[0.08em]"
      style={{ color: palette.accent }}
    >
      {kicker}
    </p>
  ) : null;

  const bodyEl = body ? (
    <p
      className={`line-clamp-2 font-reader text-[length:clamp(9.5px,2.8cqw,15px)] leading-[1.45] ${quote ? "italic" : ""}`}
      style={{ color: palette.muted }}
    >
      {quote ? `“${body}”` : body}
    </p>
  ) : null;

  const bylineClass =
    "line-clamp-1 text-[length:clamp(10px,2.8cqw,15px)] font-semibold leading-snug";
  const headlineClass =
    "line-clamp-2 text-[length:clamp(10px,3cqw,16px)] font-bold leading-snug";

  let inner: React.ReactNode;
  if (shareCard.layout === "bold") {
    inner = (
      <div className="flex h-full">
        <div className="flex min-w-0 flex-1 flex-col p-[4%]">
          <div className="flex min-h-0 flex-1 flex-col justify-center gap-[1.5cqw]">
            {kickerEl}
            {headline && (
              <p
                className={`${headlineClass} self-start rounded-md px-[2.4cqw] py-[1.2cqw]`}
                style={{ backgroundColor: palette.accent, color: palette.onAccent }}
              >
                {headline}
              </p>
            )}
            <h3
              className="line-clamp-3 break-words font-reader text-[length:clamp(17px,5.6cqw,34px)] font-bold leading-[1.08] tracking-[-0.01em]"
              style={{ color: palette.text }}
            >
              {novel.title}
            </h3>
            <p className={bylineClass} style={{ color: palette.muted }}>
              {byline}
            </p>
            {/* Headline adalah hook-nya; body ikut tampil hanya
                tanpa headline supaya kartu tidak sesak. */}
            {!headline && bodyEl}
          </div>
          <CardFooter palette={palette} readMore={t["share.readMore"]} />
        </div>
        <div className="relative w-[30%] shrink-0">
          {cover("absolute inset-0 h-full w-full rounded-none")}
        </div>
      </div>
    );
  } else if (shareCard.layout === "minimal") {
    inner = (
      <div className="flex h-full flex-col items-center p-[3.5%] text-center">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[1.3cqw]">
          <div className="w-[clamp(52px,11cqw,140px)] shrink-0">
            {cover("aspect-[3/4] w-full")}
          </div>
          <h3
            className="line-clamp-2 max-w-[92%] break-words font-reader text-[length:clamp(15px,4.4cqw,28px)] font-bold leading-[1.12] tracking-[-0.01em]"
            style={{ color: palette.text }}
          >
            {novel.title}
          </h3>
          <p
            className="line-clamp-1 max-w-[92%] text-[length:clamp(10px,2.7cqw,14px)] font-semibold leading-snug"
            style={{ color: palette.muted }}
          >
            {kicker ? (
              <>
                <span
                  className="font-bold uppercase tracking-[0.08em]"
                  style={{ color: palette.accent }}
                >
                  {kicker}
                </span>
                {` · ${byline}`}
              </>
            ) : (
              byline
            )}
          </p>
          {headline ? (
            <p
              className="line-clamp-2 max-w-[88%] text-[length:clamp(11px,2.9cqw,16px)] font-bold leading-snug"
              style={{ color: palette.accent }}
            >
              {headline}
            </p>
          ) : (
            body && (
              <p
                className={`line-clamp-2 max-w-[88%] font-reader text-[length:clamp(9.5px,2.8cqw,15px)] leading-[1.45] ${quote ? "italic" : ""}`}
                style={{ color: palette.muted }}
              >
                {quote ? `“${body}”` : body}
              </p>
            )
          )}
        </div>
        <CardFooter palette={palette} readMore={t["share.readMore"]} centered />
      </div>
    );
  } else {
    inner = (
      <div className="flex h-full gap-[4%] p-[4%]">
        <div className="w-[25%] shrink-0 self-center">
          {cover("aspect-[3/4] w-full")}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col justify-center gap-[1.4cqw]">
            {kickerEl}
            {headline && (
              <p className={headlineClass} style={{ color: palette.accent }}>
                {headline}
              </p>
            )}
            <h3
              className="line-clamp-2 break-words font-reader text-[length:clamp(13px,4.6cqw,28px)] font-bold leading-[1.12] tracking-[-0.01em]"
              style={{ color: palette.text }}
            >
              {novel.title}
            </h3>
            <p className={bylineClass} style={{ color: palette.muted }}>
              {byline}
            </p>
            {bodyEl}
          </div>
          <CardFooter palette={palette} readMore={t["share.readMore"]} />
        </div>
      </div>
    );
  }

  return (
    <div className={`aks-share-card-wrap w-full ${className}`}>
      <div
        role="img"
        aria-label={`${novel.title} — ${byline}`}
        className="aks-share-card relative w-full overflow-hidden rounded-lg border"
        style={{
          backgroundColor: palette.bg,
          borderColor: palette.border,
        }}
      >
        <div aria-hidden="true" className="absolute inset-0">
          {inner}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ikon kecil (stroke, mengikuti gaya ikon Novelovia)
// ---------------------------------------------------------------------------

function ShareIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 10.6 6.8-4.2M8.6 13.4l6.8 4.2" />
    </svg>
  );
}

function LinkIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M10 14a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7-7.1L11.4 5.6" />
      <path d="M14 10a5 5 0 0 0-7.1 0L4.1 12.8a5 5 0 0 0 7 7.1l1.5-1.5" />
    </svg>
  );
}

function CheckIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="m4.5 12.5 5 5 10-11" />
    </svg>
  );
}

function DownloadIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

function WhatsAppIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.4A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M9 9.8c.3 2 2.2 3.9 4.2 4.2l1.3-1.3 2.3 1.1c-.2 1.2-1.2 2-2.4 1.9-3.6-.3-6.7-3.4-7-7-.1-1.2.7-2.2 1.9-2.4l1.1 2.3L9 9.8Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function XIcon({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.2l7.3-8.3L2.8 2h6.4l4.4 5.9L18.9 2Zm-1.1 18h1.7L7.1 3.9H5.3L17.8 20Z" />
    </svg>
  );
}

function FacebookIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.7c0-.9.3-1.6 1.7-1.6h1.5V4.2c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.7H8V14h2.7v8h2.8Z" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Tombol Bagikan + dialog
// ---------------------------------------------------------------------------

export function ShareNovelButton({
  novel,
  className = "aks-btn-secondary whitespace-nowrap",
  iconOnly = false,
}: {
  novel: ShareNovelInfo;
  className?: string;
  /** Social row: share icon only, label in aria/title. */
  iconOnly?: boolean;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<ShareNovelInfo>(novel);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Detail page passes the full novel; keep the dialog in sync
  // when that copy refreshes (authed re-fetch).
  useEffect(() => {
    setInfo((prev) => ({ ...prev, ...novel }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novel.slug, novel.title, novel.shareCard, novel.synopsis, novel.coverUrl]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const shareCard = info.shareCard ?? DEFAULT_SHARE_CARD;
  const url =
    typeof window !== "undefined"
      ? novelShareUrl(window.location.origin, info.id ?? info.slug, lang)
      : siteUrl(withLocale(`/novel/${info.id ?? info.slug}`, lang));
  const text = shareText({
    title: info.title,
    authorName: info.authorName,
    synopsis: info.synopsis,
    headline: shareCard.headline,
    url,
    lang,
  });

  function openDialog() {
    setOpen(true);
    setCopied(false);
    setCopyFailed(false);
    setDownloadFailed(false);
    setCanNativeShare(
      typeof navigator !== "undefined" &&
        typeof navigator.share === "function",
    );
    // Reader end-of-chapter only knows slug/title/author: load the
    // full detail (genre, synopsis, cover, custom card) so the
    // preview is the real card. Failure keeps the basic info —
    // link + text still share honestly.
    if (!info.shareCard || info.synopsis === undefined || !info.genreLabel) {
      void fetchNovelDetail(info.slug)
        .then((detail) => {
          if (!detail || "adultHidden" in detail) return;
          const fresh = detail.novel;
          setInfo((prev) => ({
            ...prev,
            id: fresh.id,
            title: fresh.title,
            authorName: fresh.author.displayName,
            genreLabel: genreLabel(t, fresh.genre),
            synopsis: fresh.synopsis,
            coverUrl: fresh.coverUrl,
            coverTone: fresh.coverTone,
            shareCard: fresh.shareCard,
          }));
        })
        .catch(() => undefined);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard ditolak browser: pilih teks tautan supaya bisa
      // disalin manual, dan katakan jujur.
      setCopied(false);
      setCopyFailed(true);
      linkInputRef.current?.focus();
      linkInputRef.current?.select();
    }
  }

  async function nativeShare() {
    try {
      // text already carries the URL; passing url too duplicates
      // it in several share targets.
      await navigator.share({ title: info.title, text });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      await copyLink();
    }
  }

  async function downloadImage() {
    setDownloading(true);
    setDownloadFailed(false);
    try {
      const res = await fetch(
        `/novel/${encodeURIComponent(info.id ?? info.slug)}/opengraph-image`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) throw new Error("not an image");
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${info.slug}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }

  const intentClass =
    "aks-btn-secondary min-h-[44px] w-full justify-center whitespace-nowrap";

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={openDialog}
        aria-label={iconOnly ? t["share.button"] : undefined}
        title={iconOnly ? t["share.button"] : undefined}
      >
        <ShareIcon className="h-[18px] w-[18px]" />
        {!iconOnly && t["share.button"]}
      </button>
      {open && (
        <Modal
          title={t["share.title"]}
          onClose={() => setOpen(false)}
          closeLabel={t.close}
          panelClassName="max-w-lg"
          footer={
            <button
              type="button"
              className="aks-btn-ghost"
              onClick={() => setOpen(false)}
            >
              {t.close}
            </button>
          }
        >
          <ShareCardPreview novel={info} shareCard={shareCard} />

          <label className="aks-label mt-5" htmlFor={`share-link-${info.slug}`}>
            {t["share.linkLabel"]}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              ref={linkInputRef}
              id={`share-link-${info.slug}`}
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
              className="aks-input mt-0 min-w-0 flex-1"
            />
            <button
              type="button"
              onClick={() => void copyLink()}
              className="aks-btn-secondary min-h-[44px] shrink-0 whitespace-nowrap"
              aria-live="polite"
            >
              {copied ? <CheckIcon className="h-[18px] w-[18px]" /> : <LinkIcon className="h-[18px] w-[18px]" />}
              {copied ? t.linkCopied : t.copyLink}
            </button>
          </div>
          {copyFailed && (
            <Alert tone="danger" className="mt-3">
              {t["share.copyFailed"]}
            </Alert>
          )}

          {canNativeShare && (
            <button
              type="button"
              onClick={() => void nativeShare()}
              className="aks-btn-primary mt-4 min-h-[44px] w-full justify-center"
            >
              <ShareIcon className="h-[18px] w-[18px]" />
              {t["share.via"]}
            </button>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={whatsappShareUrl(text)}
              target="_blank"
              rel="noopener noreferrer"
              className={intentClass}
            >
              <WhatsAppIcon className="h-[18px] w-[18px]" />
              WhatsApp
            </a>
            <a
              href={xShareUrl(text)}
              target="_blank"
              rel="noopener noreferrer"
              className={intentClass}
            >
              <XIcon />
              X
            </a>
            <a
              href={facebookShareUrl(url, text)}
              target="_blank"
              rel="noopener noreferrer"
              className={intentClass}
            >
              <FacebookIcon className="h-[18px] w-[18px]" />
              Facebook
            </a>
            <button
              type="button"
              onClick={() => void downloadImage()}
              disabled={downloading}
              aria-busy={downloading}
              className={intentClass}
            >
              {downloading ? (
                <span aria-hidden="true" className="aks-spinner" />
              ) : (
                <DownloadIcon className="h-[18px] w-[18px]" />
              )}
              {downloading ? t["share.downloading"] : t["share.download"]}
            </button>
          </div>
          {downloadFailed && (
            <Alert tone="danger" className="mt-3">
              {t["share.downloadFailed"]}
            </Alert>
          )}
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Editor Kartu Bagikan (Studio, pemilik novel)
// ---------------------------------------------------------------------------

export function ShareCardEditor({
  slug,
  novel,
  initial,
  onSaved,
}: {
  slug: string;
  novel: ShareCardNovelInfo;
  initial: ShareCard;
  onSaved?: (card: ShareCard) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<ShareCard>(initial);
  const [saved, setSaved] = useState<ShareCard>(initial);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Novel berganti (navigasi antar-novel di Studio): muat ulang
  // nilai awal. Re-render biasa tidak mereset editan yang berjalan.
  const slugRef = useRef(slug);
  useEffect(() => {
    if (slugRef.current !== slug) {
      slugRef.current = slug;
      setForm(initial);
      setSaved(initial);
      setNotice(null);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const dirty =
    form.headline !== saved.headline ||
    form.quote !== saved.quote ||
    form.theme !== saved.theme ||
    form.layout !== saved.layout;

  async function onSave() {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const card = await updateShareCard(slug, {
        headline: form.headline.trim(),
        quote: form.quote.trim(),
        theme: form.theme,
        layout: form.layout,
      });
      setForm(card);
      setSaved(card);
      setNotice(t["share.saved"]);
      onSaved?.(card);
    } catch (err) {
      // Pesan server yang manusiawi ditampilkan apa adanya; kode
      // mesin / error jaringan jatuh ke pesan jujur generik.
      const message =
        err instanceof ApiError &&
        err.status < 500 &&
        err.message &&
        !/^[a-z0-9_]+$/.test(err.message)
          ? err.message
          : t["share.saveFailed"];
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  const counter = (value: string, max: number) => (
    <span
      className={`aks-meta tabular-nums ${value.length >= max ? "font-bold text-ice-deep dark:text-ice-bright" : ""}`}
    >
      {`${value.length}/${max}`}
    </span>
  );

  return (
    <div>
      <p className="aks-meta max-w-2xl">{t["share.cardHint"]}</p>
      {notice && (
        <Alert tone="success" className="mt-4">
          {notice}
        </Alert>
      )}
      {error && (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      )}

      <div className="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)]">
        {/* Pratinjau duluan di HP: hasil terlihat sebelum form. */}
        <div className="min-w-0 lg:order-2">
          <p className="aks-label">{t["share.preview"]}</p>
          <ShareCardPreview novel={novel} shareCard={form} className="mt-1.5" />
        </div>

        <div className="min-w-0 lg:order-1">
          <div className="flex items-baseline justify-between gap-3">
            <label className="aks-label" htmlFor={`share-headline-${slug}`}>
              {t["share.headline"]}
            </label>
            {counter(form.headline, MAX_SHARE_HEADLINE)}
          </div>
          <input
            id={`share-headline-${slug}`}
            value={form.headline}
            maxLength={MAX_SHARE_HEADLINE}
            placeholder={t["share.headlinePlaceholder"]}
            onChange={(e) => setForm((v) => ({ ...v, headline: e.target.value }))}
            className="aks-input"
          />
          <p className="aks-meta mt-1.5">{t["share.headlineHint"]}</p>

          <div className="mt-5 flex items-baseline justify-between gap-3">
            <label className="aks-label" htmlFor={`share-quote-${slug}`}>
              {t["share.quote"]}
            </label>
            {counter(form.quote, MAX_SHARE_QUOTE)}
          </div>
          <textarea
            id={`share-quote-${slug}`}
            value={form.quote}
            maxLength={MAX_SHARE_QUOTE}
            rows={3}
            placeholder={t["share.quotePlaceholder"]}
            onChange={(e) => setForm((v) => ({ ...v, quote: e.target.value }))}
            className="aks-input resize-y"
          />

          <p className="aks-label mt-5" id={`share-theme-${slug}`}>
            {t["share.theme"]}
          </p>
          <div
            role="radiogroup"
            aria-labelledby={`share-theme-${slug}`}
            className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {SHARE_CARD_THEMES.map((theme) => {
              const palette = SHARE_CARD_PALETTES[theme];
              const selected = form.theme === theme;
              return (
                <button
                  key={theme}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setForm((v) => ({ ...v, theme }))}
                  className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition ${
                    selected
                      ? "border-ice-deep text-ink ring-2 ring-ice/30 dark:border-ice-bright dark:text-white"
                      : "border-ink/15 text-ink/70 hover:border-ink/35 dark:border-white/20 dark:text-white/70 dark:hover:border-white/40"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="relative h-6 w-6 shrink-0 overflow-hidden rounded-md border"
                    style={{ backgroundColor: palette.bg, borderColor: palette.border }}
                  >
                    <span
                      className="absolute inset-x-0 bottom-0 h-[9px]"
                      style={{ backgroundColor: palette.accent }}
                    />
                  </span>
                  {shareThemeLabel(t, theme)}
                </button>
              );
            })}
          </div>

          <p className="aks-label mt-5" id={`share-layout-${slug}`}>
            {t["share.layout"]}
          </p>
          <div
            role="radiogroup"
            aria-labelledby={`share-layout-${slug}`}
            className="mt-1.5 flex flex-wrap gap-2"
          >
            {SHARE_CARD_LAYOUTS.map((layout) => {
              const selected = form.layout === layout;
              return (
                <button
                  key={layout}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setForm((v) => ({ ...v, layout }))}
                  className={`min-h-[44px] px-4 ${selected ? "aks-pill aks-pill-active" : "aks-pill"}`}
                >
                  {shareLayoutLabel(t, layout)}
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void onSave()}
              disabled={saving || !dirty}
              aria-busy={saving}
              className="aks-btn-primary min-h-[44px]"
            >
              {saving && <span aria-hidden="true" className="aks-spinner" />}
              {saving ? t.studioSaving : t["share.save"]}
            </button>
            {dirty && !saving && (
              <span className="aks-meta font-semibold">{t["share.unsaved"]}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
