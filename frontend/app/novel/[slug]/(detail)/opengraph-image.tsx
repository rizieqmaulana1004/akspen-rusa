import { ImageResponse } from "next/og";
import { LOGO_LEFT_PATH, LOGO_RIGHT_PATH } from "@/components/Logo";
import { fetchNovelDetail } from "@/lib/api";
import { usableCoverUrl } from "@/lib/coverArt";
import { dictionaries } from "@/lib/dictionaries";
import type { Novel } from "@/lib/mock";
import { siteUrl } from "@/lib/site";
import {
  SHARE_CARD_PALETTES,
  briefSynopsis,
  type ShareCardPalette,
} from "@/lib/shareCard";
import { isAdultNovel } from "@/lib/tags";

// Dynamic share card (Kartu Bagikan) 1200×630: cover, genre,
// judul, penulis, sinopsis ringkas, headline/quote custom penulis,
// footer Novelovia. Tema + layout dari share_card novel (diatur
// penulis di Studio); palet flat yang sama dengan preview React
// (lib/shareCard.ts) — tanpa gradasi.
// Novel tak ditemukan / 18+ tersembunyi / draf privat -> kartu
// generik Novelovia, tidak pernah membocorkan judul/cover 18+.

export const alt = "Novelovia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

function markDataUri(palette: ShareCardPalette): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#38BDF8" d="${LOGO_LEFT_PATH}"/><path fill="${palette.logoInk}" d="${LOGO_RIGHT_PATH}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const GENRE_LABEL_KEY: Record<string, keyof (typeof dictionaries)["id"]> = {
  romance: "genreRomance",
  mystery: "genreMystery",
  historical: "genreHistorical",
  contemporary: "genreContemporary",
  fantasy: "genreFantasy",
  "science-fiction": "genreScienceFiction",
  thriller: "genreThriller",
  horror: "genreHorror",
  comedy: "genreComedy",
  drama: "genreDrama",
};

function genreLabelOf(novel: Novel): string {
  // genreLabel() di lib/i18n.tsx adalah modul client; di server
  // baca dictionaries langsung (kunci yang sama).
  const key = GENRE_LABEL_KEY[novel.genre];
  if (key) return dictionaries[novel.language][key];
  const tag = novel.tags.find((t) => t.facet === "genre");
  const fromTag = novel.language === "en" ? tag?.labelEn : tag?.labelId;
  if (fromTag) return fromTag;
  return novel.genre
    .split("-")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

/**
 * Cover sebagai data URI: Satori mengambil <img> sendiri dan
 * kegagalan fetch bisa menggagalkan seluruh gambar, jadi cover
 * diambil di sini dengan timeout + batas ukuran; gagal = placeholder
 * tipografis, kartu tetap terbit.
 */
async function coverDataUri(coverUrl: string | null): Promise<string | null> {
  const usable = usableCoverUrl(coverUrl);
  if (!usable) return null;
  const absolute = usable.startsWith("/") ? siteUrl(usable) : usable;
  try {
    const res = await fetch(absolute, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0];
    if (!type.startsWith("image/")) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 4_000_000) return null;
    return `data:${type};base64,${Buffer.from(buf).toString("base64")}`;
  } catch {
    return null;
  }
}

function Wordmark({
  palette,
  fontSize = 34,
}: {
  palette: ShareCardPalette;
  fontSize?: number;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={markDataUri(palette)} width={44} height={44} alt="" />
      <div
        style={{
          display: "flex",
          fontSize,
          fontWeight: 800,
          letterSpacing: -1,
          color: palette.text,
        }}
      >
        <div style={{ display: "flex" }}>Novelo</div>
        <div style={{ display: "flex", color: palette.accent }}>v</div>
        <div style={{ display: "flex" }}>ia</div>
      </div>
    </div>
  );
}

function Footer({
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
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 28,
        }}
      >
        <Wordmark palette={palette} />
        <div
          style={{
            display: "flex",
            fontSize: 25,
            fontWeight: 600,
            color: palette.muted,
          }}
        >
          {readMore}
        </div>
      </div>
    );
  }
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        borderTop: `2px solid ${palette.border}`,
        paddingTop: 24,
      }}
    >
      <Wordmark palette={palette} />
      <div
        style={{
          display: "flex",
          fontSize: 25,
          fontWeight: 600,
          color: palette.muted,
          textAlign: "right",
        }}
      >
        {readMore}
      </div>
    </div>
  );
}

function Cover({
  novel,
  cover,
  palette,
  width,
  height,
  rounded = 10,
}: {
  novel: Novel;
  cover: string | null;
  palette: ShareCardPalette;
  width: number;
  height: number;
  rounded?: number;
}) {
  if (cover) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={cover}
        width={width}
        height={height}
        alt=""
        style={{ objectFit: "cover", borderRadius: rounded }}
      />
    );
  }
  // Placeholder tipografis: judul di tengah bingkai hairline,
  // seperti cover placeholder di katalog.
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width,
        height,
        backgroundColor: palette.surface,
        border: `2px solid ${palette.border}`,
        borderRadius: rounded,
        padding: 28,
      }}
    >
      <div
        style={{
          display: "flex",
          width: 56,
          height: 3,
          backgroundColor: palette.accent,
          marginBottom: 22,
        }}
      />
      <div
        style={{
          display: "flex",
          fontSize: novel.title.length > 40 ? 34 : 42,
          fontWeight: 800,
          lineHeight: 1.15,
          textAlign: "center",
          color: palette.text,
        }}
      >
        {novel.title}
      </div>
      <div
        style={{
          display: "flex",
          width: 56,
          height: 3,
          backgroundColor: palette.accent,
          marginTop: 22,
        }}
      />
      <div
        style={{
          display: "flex",
          marginTop: 20,
          fontSize: 19,
          fontWeight: 700,
          letterSpacing: 3,
          color: palette.muted,
        }}
      >
        NOVELOVIA
      </div>
    </div>
  );
}

function genericCard() {
  const palette = SHARE_CARD_PALETTES.graphite;
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          backgroundColor: palette.bg,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={markDataUri(palette)} width={190} height={190} alt="" />
          <div
            style={{
              display: "flex",
              fontSize: 118,
              fontWeight: 800,
              letterSpacing: -2,
              color: palette.text,
            }}
          >
            <div style={{ display: "flex" }}>Novelo</div>
            <div style={{ display: "flex", color: "#38BDF8" }}>v</div>
            <div style={{ display: "flex" }}>ia</div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 34,
            fontSize: 40,
            fontWeight: 600,
            color: palette.muted,
          }}
        >
          Serial Novels, Worldwide
        </div>
      </div>
    ),
    size,
  );
}

export default async function NovelOpengraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let novel: Novel | null = null;
  try {
    const detail = await fetchNovelDetail(slug);
    if (detail && !("adultHidden" in detail)) novel = detail.novel;
  } catch {
    novel = null;
  }
  // 18+ dan draf privat tidak pernah tampil di kartu publik.
  if (!novel || novel.isPublic === false || isAdultNovel(novel)) {
    return genericCard();
  }

  const card = novel.shareCard;
  const palette = SHARE_CARD_PALETTES[card.theme];
  const t = dictionaries[novel.language];
  const readMore = t["share.readMore"];
  const byline = `${t.by} ${novel.author.displayName}`;
  const kicker = genreLabelOf(novel).toUpperCase();
  const headline = card.headline.trim();
  const quote = card.quote.trim();
  // Budget tinggi 630px: headline + judul panjang + body panjang
  // tidak boleh mendorong footer keluar kartu.
  const body = quote
    ? `“${briefSynopsis(quote, headline ? 110 : 150)}”`
    : briefSynopsis(novel.synopsis, headline ? 110 : 160);
  const cover = await coverDataUri(novel.coverUrl);
  const titleSize =
    novel.title.length <= 26 ? 64 : novel.title.length <= 46 ? 54 : 42;

  const kickerEl = (
    <div
      style={{
        display: "flex",
        fontSize: 24,
        fontWeight: 800,
        letterSpacing: 3,
        color: palette.accent,
      }}
    >
      {kicker}
    </div>
  );
  const bylineEl = (
    <div
      style={{
        display: "flex",
        fontSize: 30,
        fontWeight: 600,
        color: palette.muted,
      }}
    >
      {byline}
    </div>
  );
  const bodyEl = body ? (
    <div
      style={{
        display: "flex",
        fontSize: 27,
        lineHeight: 1.45,
        fontStyle: quote ? "italic" : "normal",
        color: palette.muted,
      }}
    >
      {body}
    </div>
  ) : null;

  const bodyElCentered = body ? (
    <div
      style={{
        display: "flex",
        fontSize: 27,
        lineHeight: 1.45,
        fontStyle: quote ? "italic" : "normal",
        textAlign: "center",
        color: palette.muted,
      }}
    >
      {body}
    </div>
  ) : null;

  let content: React.ReactNode;
  if (card.layout === "bold") {
    content = (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            padding: 60,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              justifyContent: "center",
              gap: 22,
            }}
          >
            {kickerEl}
            {headline ? (
              <div
                style={{
                  display: "flex",
                  alignSelf: "flex-start",
                  backgroundColor: palette.accent,
                  color: palette.onAccent,
                  borderRadius: 10,
                  padding: "12px 22px",
                  fontSize: 30,
                  fontWeight: 800,
                  lineHeight: 1.3,
                }}
              >
                {headline}
              </div>
            ) : null}
            <div
              style={{
                display: "flex",
                fontSize: titleSize + 10,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: -1,
                color: palette.text,
              }}
            >
              {novel.title}
            </div>
            {bylineEl}
            {!headline ? bodyEl : null}
          </div>
          <Footer palette={palette} readMore={readMore} />
        </div>
        <Cover
          novel={novel}
          cover={cover}
          palette={palette}
          width={360}
          height={630}
          rounded={0}
        />
      </div>
    );
  } else if (card.layout === "minimal") {
    content = (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          width: "100%",
          height: "100%",
          padding: "36px 80px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            flex: 1,
            justifyContent: "center",
            gap: 14,
          }}
        >
          <Cover novel={novel} cover={cover} palette={palette} width={120} height={160} />
          {kickerEl}
          <div
            style={{
              display: "flex",
              fontSize: titleSize - 6,
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: -1,
              textAlign: "center",
              color: palette.text,
            }}
          >
            {novel.title}
          </div>
          {bylineEl}
          {headline ? (
            <div
              style={{
                display: "flex",
                fontSize: 32,
                fontWeight: 800,
                lineHeight: 1.3,
                textAlign: "center",
                color: palette.accent,
              }}
            >
              {headline}
            </div>
          ) : null}
          {!headline ? bodyElCentered : null}
        </div>
        <Footer palette={palette} readMore={readMore} centered />
      </div>
    );
  } else {
    content = (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          padding: 48,
          gap: 48,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
          }}
        >
          <Cover novel={novel} cover={cover} palette={palette} width={300} height={400} />
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              justifyContent: "center",
              gap: 16,
            }}
          >
            {kickerEl}
            {headline ? (
              <div
                style={{
                  display: "flex",
                  fontSize: 33,
                  fontWeight: 800,
                  lineHeight: 1.3,
                  color: palette.accent,
                }}
              >
                {headline}
              </div>
            ) : null}
            <div
              style={{
                display: "flex",
                fontSize: titleSize,
                fontWeight: 800,
                lineHeight: 1.12,
                letterSpacing: -1,
                color: palette.text,
              }}
            >
              {novel.title}
            </div>
            {bylineEl}
            {bodyEl}
          </div>
          <Footer palette={palette} readMore={readMore} />
        </div>
      </div>
    );
  }

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: palette.bg,
          fontFamily: "sans-serif",
        }}
      >
        {content}
      </div>
    ),
    size,
  );
}
