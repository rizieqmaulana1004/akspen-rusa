"use client";

// Ajakan masuk/daftar untuk tamu di halaman publik (Tes &
// Praktik, Praktik, Misi): dua CTA jelas (Masuk utama, Daftar
// pendamping, keduanya kembali ke halaman asal sesudahnya)
// plus pratinjau singkat isi halaman supaya tamu tahu apa yang
// menunggunya, bukan tembok kosong.

import Link from "@/components/LocaleLink";

export function TamuCta({
  next,
  judul,
  teks,
  pratinjau,
}: {
  /** Halaman tujuan sesudah masuk/daftar. */
  next: string;
  judul: string;
  teks: string;
  /** Langkah/isi singkat yang akan didapat member. */
  pratinjau: string[];
}) {
  const tujuan = encodeURIComponent(next);
  return (
    <div className="rounded-[24px] border border-ink/10 bg-white/70 p-6 text-center shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70 sm:p-8">
      <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
        {judul}
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink/70 dark:text-white/70">
        {teks}
      </p>
      {pratinjau.length > 0 ? (
        <ol className="mx-auto mt-5 grid max-w-xl gap-2 text-left sm:grid-cols-3">
          {pratinjau.map((langkah, i) => (
            <li
              key={langkah}
              className="rounded-2xl bg-ice-soft/70 px-3.5 py-3 text-[13px] font-semibold leading-5 text-ice-deep dark:bg-ice/10 dark:text-ice-bright"
            >
              <span aria-hidden="true" className="mr-1.5 tabular-nums opacity-60">
                {i + 1}.
              </span>
              {langkah}
            </li>
          ))}
        </ol>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Link href={`/login?next=${tujuan}`} className="aks-btn-primary min-w-[132px]">
          Masuk
        </Link>
        <Link href={`/register?next=${tujuan}`} className="aks-btn-secondary min-w-[132px]">
          Daftar
        </Link>
      </div>
      <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
        Belum punya akun? Daftar memakai Kode Akses dari admin grup
        WhatsApp AKSPEN RUSA.
      </p>
    </div>
  );
}
