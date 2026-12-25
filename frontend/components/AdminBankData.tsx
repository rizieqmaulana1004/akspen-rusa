"use client";

// Panel Admin AKSPEN RUSA di /admin (bank data): satu halaman, section bertumpuk
// (tanpa sub-tab kecil), tabel ringkas satu baris per data yang
// bergulir di dalam kotaknya sendiri. Seluruh isi halaman ini data
// contoh statis berlabel contoh, belum terhubung ke backend.

import { useMemo, useState } from "react";

type Baris = { sel: string[]; status: string };
type Seksi = {
  id: string;
  judul: string;
  keterangan: string;
  kolom: string[];
  baris: Baris[];
};

const SEKSI: Seksi[] = [
  {
    id: "materi",
    judul: "Materi",
    keterangan: "Bahan belajar kepenulisan yang dikelola admin.",
    kolom: ["Judul", "Tema", "Penyusun", "Terakhir diubah", "Status"],
    baris: [
      { sel: ["POV Ruangan", "Sudut Pandang", "Admin Utama", "25 Des 2026"], status: "Terbit" },
      { sel: ["Dialog Natural", "Dialog", "Admin Utama", "25 Des 2026"], status: "Terbit" },
      { sel: ["Dialog Aksi dan Dialog Tag", "Dialog", "Admin", "25 Des 2026"], status: "Terbit" },
      { sel: ["Deskripsi", "Deskripsi", "Admin", "25 Des 2026"], status: "Terbit" },
      { sel: ["Paragraf dan Narasi", "Fondasi", "Admin Utama", "—"], status: "Segera" },
      { sel: ["Plot", "Fondasi", "—", "—"], status: "Segera" },
      { sel: ["KBBI", "Fondasi", "—", "—"], status: "Segera" },
    ],
  },
  {
    id: "member",
    judul: "Member",
    keterangan: "Anggota yang sudah diterima masuk grup dan disetujui admin.",
    kolom: ["Nama", "Username", "Peran", "Bergabung", "Status"],
    baris: [
      { sel: ["Rizieq Maulana", "@rizieq", "Super User", "—"], status: "Aktif" },
      { sel: ["Admin Utama Contoh", "@adminutama", "Admin Utama", "—"], status: "Aktif" },
      { sel: ["Admin Contoh", "@admin", "Admin", "—"], status: "Aktif" },
      { sel: ["Sari Contoh", "@sari", "Member", "20 Des 2026"], status: "Aktif" },
      { sel: ["Bima Contoh", "@bima", "Member", "21 Des 2026"], status: "Aktif" },
      { sel: ["Laras Contoh", "@laras", "Member", "22 Des 2026"], status: "Aktif" },
      { sel: ["Dimas Contoh", "@dimas", "Member", "23 Des 2026"], status: "Nonaktif" },
      { sel: ["Nia Contoh", "@nia", "Pengunjung", "—"], status: "Pengunjung" },
    ],
  },
  {
    id: "event",
    judul: "Event",
    keterangan: "Kegiatan komunitas: tantangan menulis, kelas, dan diskusi.",
    kolom: ["Nama event", "Jenis", "Jadwal", "Peserta", "Status"],
    baris: [
      { sel: ["Tantangan Dialog 7 Hari", "Tantangan", "Jan 2027", "0"], status: "Segera" },
      { sel: ["Bedah Materi POV Ruangan", "Diskusi", "Jan 2027", "0"], status: "Segera" },
      { sel: ["Kelas Deskripsi Pemula", "Kelas", "Feb 2027", "0"], status: "Draf" },
      { sel: ["Latihan Dialog Aksi", "Latihan", "Feb 2027", "0"], status: "Draf" },
      { sel: ["Pameran Karya Member", "Pameran", "Mar 2027", "0"], status: "Draf" },
    ],
  },
  {
    id: "pengajuan",
    judul: "Pengajuan",
    keterangan: "Permintaan bergabung dan pengajuan lain yang menunggu keputusan admin.",
    kolom: ["Nama", "Jenis pengajuan", "Tanggal", "Peninjau", "Status"],
    baris: [
      { sel: ["Calon Member Contoh 01", "Bergabung grup", "24 Des 2026", "—"], status: "Menunggu" },
      { sel: ["Calon Member Contoh 02", "Bergabung grup", "24 Des 2026", "Admin"], status: "Menunggu" },
      { sel: ["Calon Member Contoh 03", "Bergabung grup", "23 Des 2026", "Admin Utama"], status: "Disetujui" },
      { sel: ["Sari Contoh", "Usul materi", "22 Des 2026", "Admin"], status: "Disetujui" },
      { sel: ["Bima Contoh", "Usul event", "21 Des 2026", "—"], status: "Menunggu" },
      { sel: ["Calon Member Contoh 04", "Bergabung grup", "20 Des 2026", "Admin"], status: "Ditolak" },
    ],
  },
  {
    id: "pengumuman",
    judul: "Pengumuman",
    keterangan: "Info resmi untuk member dan pengunjung.",
    kolom: ["Judul", "Sasaran", "Tayang", "Oleh", "Status"],
    baris: [
      { sel: ["Selamat datang di AKSPEN RUSA", "Semua", "25 Des 2026", "Super User"], status: "Terbit" },
      { sel: ["Cara bergabung dan persetujuan admin", "Pengunjung", "25 Des 2026", "Admin Utama"], status: "Terbit" },
      { sel: ["Materi baru: Deskripsi", "Member", "25 Des 2026", "Admin"], status: "Terbit" },
      { sel: ["Jadwal tantangan menulis berikutnya", "Member", "—", "Admin"], status: "Draf" },
      { sel: ["Pembaruan tata tertib grup", "Semua", "—", "Admin Utama"], status: "Draf" },
    ],
  },
  {
    id: "arsip",
    judul: "Arsip",
    keterangan: "Dokumen dan catatan lama yang disimpan untuk rujukan admin.",
    kolom: ["Judul", "Jenis", "Periode", "Penyimpan", "Status"],
    baris: [
      { sel: ["Konsep awal AKSPEN RUSA", "Dokumen", "Des 2026", "Super User"], status: "Tersimpan" },
      { sel: ["Daftar materi tahap pertama", "Dokumen", "Des 2026", "Admin Utama"], status: "Tersimpan" },
      { sel: ["Catatan rapat admin pertama", "Notulen", "Des 2026", "Admin"], status: "Tersimpan" },
      { sel: ["Poster perkenalan komunitas", "Media", "Des 2026", "Admin"], status: "Tersimpan" },
      { sel: ["Rekap pengajuan bulan pertama", "Rekap", "Jan 2027", "—"], status: "Segera" },
    ],
  },
];

function statusClass(status: string): string {
  switch (status) {
    case "Terbit":
    case "Aktif":
    case "Disetujui":
    case "Tersimpan":
      return "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright";
    case "Menunggu":
    case "Segera":
      return "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright";
    case "Ditolak":
    case "Nonaktif":
      return "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright";
    default:
      return "bg-ink/[0.06] text-ink/60 dark:bg-white/[0.08] dark:text-white/65";
  }
}

function SeksiTabel({ seksi, query }: { seksi: Seksi; query: string }) {
  const q = query.trim().toLowerCase();
  const baris = q
    ? seksi.baris.filter((b) =>
        [...b.sel, b.status].join(" ").toLowerCase().includes(q),
      )
    : seksi.baris;

  return (
    <section aria-labelledby={`bank-${seksi.id}`} className="aks-card p-2">
      <div className="rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              id={`bank-${seksi.id}`}
              className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
            >
              {seksi.judul}
            </h2>
            <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              {seksi.keterangan}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <span className="inline-flex min-h-[36px] items-center rounded-full border border-ink/10 bg-white/70 px-3 text-[13px] font-semibold text-ink/70 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/75">
              {baris.length} data
            </span>
            <span className="inline-flex min-h-[36px] items-center rounded-full bg-warning-soft px-3 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
              Contoh
            </span>
          </div>
        </div>

        <div className="mt-4 max-h-[320px] overflow-auto rounded-lg border border-ink/10 dark:border-white/10">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="bg-ice-soft/70 backdrop-blur dark:bg-graphite-raised/90">
                {seksi.kolom.map((k) => (
                  <th
                    key={k}
                    scope="col"
                    className="whitespace-nowrap px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60"
                  >
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {baris.length === 0 ? (
                <tr>
                  <td
                    colSpan={seksi.kolom.length}
                    className="px-3.5 py-6 text-center text-ink/55 dark:text-white/55"
                  >
                    Tidak ada data contoh yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                baris.map((b, i) => (
                  <tr
                    key={`${b.sel[0]}-${i}`}
                    className="border-t border-ink/[0.07] transition hover:bg-ice-soft/40 dark:border-white/[0.07] dark:hover:bg-white/[0.04]"
                  >
                    {b.sel.map((sel, j) => (
                      <td
                        key={j}
                        className={`max-w-[280px] truncate whitespace-nowrap px-3.5 py-2.5 leading-6 ${
                          j === 0
                            ? "font-semibold text-ink dark:text-white"
                            : "text-ink/70 dark:text-white/70"
                        }`}
                        title={sel}
                      >
                        {sel}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ${statusClass(b.status)}`}
                      >
                        {b.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export function AdminBankData() {
  const [query, setQuery] = useState("");
  const total = useMemo(
    () => SEKSI.reduce((sum, s) => sum + s.baris.length, 0),
    [],
  );

  return (
    <div className="w-full py-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Panel Admin</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Panel Admin
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/70 dark:text-white/70">
          Ringkasan data materi, member, event, pengajuan, pengumuman, dan
          arsip dalam satu halaman. Setiap tabel bergulir di dalam kotaknya
          sendiri.
        </p>
      </header>

      <div
        role="note"
        className="mt-5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm font-semibold leading-6 text-warning dark:border-warning-bright/30 dark:bg-warning/10 dark:text-warning-bright"
      >
        Data contoh statis: seluruh isi halaman ini contoh tampilan dan belum
        terhubung ke backend.
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {SEKSI.map((s) => (
          <a
            key={s.id}
            href={`#bank-${s.id}`}
            className="aks-card p-2 transition hover:border-ice-deep/40 dark:hover:border-ice-bright/40"
          >
            <span className="block rounded-md border border-ink/10 px-3.5 py-3 dark:border-white/10">
              <span className="block text-[13px] font-semibold text-ink/60 dark:text-white/60">
                {s.judul}
              </span>
              <span className="mt-0.5 block font-reader text-[26px] font-bold leading-none text-ink dark:text-white">
                {s.baris.length}
              </span>
            </span>
          </a>
        ))}
      </div>
      <p className="mt-2.5 text-[13px] font-semibold text-ink/50 dark:text-white/50">
        Total {total} baris data contoh. Klik kartu untuk loncat ke section-nya.
      </p>

      <div className="mt-6">
        <label htmlFor="cari-bank-data" className="aks-label">
          Cari di semua tabel
        </label>
        <input
          id="cari-bank-data"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Coba: dialog, menunggu, member…"
          className="aks-input max-w-xl"
        />
      </div>

      <div className="mt-6 space-y-5">
        {SEKSI.map((s) => (
          <SeksiTabel key={s.id} seksi={s} query={query} />
        ))}
      </div>
    </div>
  );
}
