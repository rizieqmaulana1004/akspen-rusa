"use client";

// Cover materi model novel: gambar infografis admin jadi cover
// bila ada; tanpa gambar (atau gambar gagal dimuat) fallback-nya
// cover navy berlogo AKSPEN RUSA dengan tema + judul materi,
// disusun seperti cover tipografi NovelCover (bingkai hairline,
// garis punggung buku, imprint di kaki). Tanpa gradien.

import { useState } from "react";
import { LogoMark } from "@/components/Logo";
import { akspenImageUrl, type AkspenMaterial } from "@/lib/akspen";

interface MateriCoverProps {
  materi: Pick<AkspenMaterial, "title" | "theme" | "image_url">;
  className?: string;
  alt?: string;
  /**
   * "cover" mengisi bingkai (kartu 2:3); "contain" menampilkan
   * gambar utuh tanpa kepotong (detail, cover utuh di kiri) di
   * atas alas navy.
   */
  fit?: "cover" | "contain";
}

export function MateriCover({
  materi,
  className = "aspect-[2/3] w-full",
  alt,
  fit = "cover",
}: MateriCoverProps) {
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const imageUrl = (materi.image_url ?? "").trim();
  const rawArt = imageUrl ? akspenImageUrl(imageUrl) : null;
  const artUrl = rawArt && rawArt !== failedArt ? rawArt : null;
  // Cover kosong tidak boleh tampil polos: tema/judul kosong
  // tetap diberi tulisan cover tipografi.
  const theme = materi.theme.trim() || "Materi";
  const title = materi.title.trim() || "Materi AKSPEN RUSA";

  return (
    <span
      className={`aks-cover group/cover relative block overflow-hidden rounded-r-md rounded-l-[3px] bg-navy shadow-cover ring-1 ring-black/10 transition-shadow duration-300 group-hover:shadow-lift dark:ring-white/10 ${className}`}
    >
      {artUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={artUrl}
          alt={alt ?? title}
          draggable={false}
          loading="lazy"
          onError={() => setFailedArt(artUrl)}
          onLoad={(e) => {
            // Gambar placeholder 1x1/transparan dari unggahan
            // gagal: anggap tidak ada cover, pakai tipografi.
            const img = e.currentTarget;
            if (img.naturalWidth <= 2 || img.naturalHeight <= 2) {
              setFailedArt(artUrl);
            }
          }}
          className={`absolute inset-0 h-full w-full transition duration-500 ease-out group-hover/cover:scale-[1.04] ${
            fit === "contain" ? "object-contain" : "object-cover"
          }`}
        />
      ) : (
        <span
          role="img"
          aria-label={alt ?? title}
          className="absolute inset-0 block bg-navy text-white"
        >
          {/* Garis engsel dekat punggung + bingkai hairline,
              sama seperti cover tipografi novel. */}
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-[11%] w-px bg-white/20"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-[4.5%] left-[10%] right-[5%] top-[4.5%] border border-white/25"
          />
          <span className="absolute inset-0 flex flex-col items-center px-[13%] py-[6%] text-center">
            <LogoMark className="h-[15%] max-h-16 w-auto" />
            <span className="mt-[4%] line-clamp-2 w-full break-words text-[length:clamp(8px,6.5cqw,11px)] font-semibold uppercase leading-snug tracking-[0.08em] text-ice-bright">
              {theme}
            </span>
            <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden py-[2%]">
              <span aria-hidden="true" className="mb-[clamp(4px,3.5cqw,12px)] flex items-center gap-2">
                <span className="block h-px w-7 bg-white/60" />
                <span className="block h-[5px] w-[5px] rotate-45 bg-white/60" />
                <span className="block h-px w-7 bg-white/60" />
              </span>
              {/* Judul panjang: huruf mengecil + baris bertambah
                  supaya kata tidak kepotong bingkai cover. */}
              <span
                className={`break-words font-reader font-bold leading-[1.18] [hyphens:none] ${
                  title.length > 60
                    ? "line-clamp-7 text-[length:clamp(10px,8.5cqw,17px)] leading-[1.12]"
                    : title.length > 36
                      ? "line-clamp-5 text-[length:clamp(12px,11cqw,22px)]"
                      : "line-clamp-4 text-[length:clamp(13px,13cqw,26px)]"
                }`}
              >
                {title}
              </span>
              <span aria-hidden="true" className="mt-[clamp(4px,3.5cqw,12px)] flex items-center gap-2">
                <span className="block h-px w-7 bg-white/60" />
                <span className="block h-[5px] w-[5px] rotate-45 bg-white/60" />
                <span className="block h-px w-7 bg-white/60" />
              </span>
            </span>
            <span
              aria-hidden="true"
              className="text-[length:clamp(7px,5.5cqw,9px)] font-semibold uppercase tracking-[0.14em] text-ice-bright"
            >
              AKSPEN RUSA
            </span>
          </span>
        </span>
      )}
      {/* Strip punggung buku tipis, sama seperti NovelCover. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[5%] border-r border-white/10 bg-black/15"
      />
    </span>
  );
}
