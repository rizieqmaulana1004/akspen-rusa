import Link from "@/components/LocaleLink";

// 404 bermerek buat slug novel yang tidak ada/ditarik.
export default function NovelDetailNotFound() {
  return (
    <div className="mx-auto max-w-lg pb-16 pt-16">
      <p
        aria-hidden="true"
        className="font-reader text-[64px] font-bold leading-none tracking-tight text-ice-deep dark:text-ice-bright"
      >
        404
      </p>
      <div className="aks-empty !my-0 border-y-0 pt-3 text-left">
        <p className="aks-empty-title">Novel tidak ditemukan.</p>
        <p className="aks-empty-sub">
          Mungkin novelnya sudah ditarik penulisnya dari katalog.
        </p>
        <Link href="/novel" className="aks-btn-primary mt-4">
          Lihat Katalog Novel
        </Link>
      </div>
    </div>
  );
}
