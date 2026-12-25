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
  const rawArt = materi.image_url ? akspenImageUrl(materi.image_url) : null;
  const artUrl = rawArt && rawArt !== failedArt ? rawArt : null;

  return (
    <span
      className={`aks-cover group/cover relative block overflow-hidden rounded-r-md rounded-l-[3px] bg-navy shadow-cover ring-1 ring-black/10 transition-shadow duration-300 group-hover:shadow-lift dark:ring-white/10 ${className}`}
    >
      {artUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={artUrl}
          alt={alt ?? materi.title}
          draggable={false}
          loading="lazy"
          onError={() => setFailedArt(artUrl)}
          className={`absolute inset-0 h-full w-full transition duration-500 ease-out group-hover/cover:scale-[1.04] ${
            fit === "contain" ? "object-contain" : "object-cover"
          }`}
        />
      ) : (
        <span
          role="img"
          aria-label={alt ?? materi.title}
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
          <span className="absolute inset-0 flex flex-col items-center px-[13%] py-[7%] text-center">
            <LogoMark className="h-[22%] max-h-20 w-auto" />
            <span className="mt-[6%] line-clamp-2 w-full break-words text-[length:clamp(8px,6.5cqw,11px)] font-semibold uppercase leading-snug tracking-[0.08em] text-ice-bright">
              {materi.theme}
            </span>
            <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden py-[2%]">
              <span aria-hidden="true" className="mb-[clamp(4px,3.5cqw,12px)] flex items-center gap-2">
                <span className="block h-px w-7 bg-white/60" />
                <span className="block h-[5px] w-[5px] rotate-45 bg-white/60" />
                <span className="block h-px w-7 bg-white/60" />
              </span>
              <span className="line-clamp-4 break-words font-reader text-[length:clamp(13px,13cqw,26px)] font-bold leading-[1.18] [hyphens:none]">
                {materi.title}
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
