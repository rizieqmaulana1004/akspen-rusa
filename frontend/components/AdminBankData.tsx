"use client";

// Panel Admin AKSPEN RUSA di /admin: layout sidebar kayak Studio
// (Rizieq, 2026-12-25 "panel admin di bikin sidebar aja biar rapih").
// PC sidebar melayang blur kiri, klik item tampil section itu saja;
// HP sidebar drawer melayang dari kiri (bukan navbar chip). Materi dan konfigurasi Beranda
// dinamis dari server; section lain masih contoh statis berlabel contoh.

import { useEffect, useState } from "react";
import { AdminAkspenHome, AdminAkspenMateri } from "@/components/AdminAkspen";
import { LogoMark, LogoWordmark } from "@/components/Logo";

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
              {`${baris.length} data`}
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

type PanelId =
  | "ringkasan"
  | "materi"
  | "beranda"
  | "member"
  | "event"
  | "pengajuan"
  | "pengumuman"
  | "arsip";

const NAV: { id: PanelId; label: string; icon: string; contoh?: boolean }[] = [
  { id: "ringkasan", label: "Ringkasan", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "materi", label: "Materi", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h6" },
  { id: "beranda", label: "Konfigurasi Beranda", icon: "M4 11l8-7 8 7M6 9v11h12V9" },
  { id: "member", label: "Member", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5", contoh: true },
  { id: "event", label: "Event", icon: "M5 6h14v14H5zM5 10h14M9 4v4M15 4v4", contoh: true },
  { id: "pengajuan", label: "Pengajuan", icon: "M5 5h14v11H9l-4 4z", contoh: true },
  { id: "pengumuman", label: "Pengumuman", icon: "M4 10v4h3l9 5V5l-9 5H4zM18 9a4 4 0 0 1 0 6", contoh: true },
  { id: "arsip", label: "Arsip", icon: "M4 6h16v4H4zM6 10v9h12v-9M10 14h4", contoh: true },
];

function NavIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
      <path d={d} />
    </svg>
  );
}

function panelFromHash(): PanelId {
  if (typeof window === "undefined") return "ringkasan";
  const raw = window.location.hash.replace("#", "").replace(/^bank-/, "");
  return NAV.some((n) => n.id === raw) ? (raw as PanelId) : "ringkasan";
}

function SidebarIsi({
  panel,
  pilih,
}: {
  panel: PanelId;
  pilih: (id: PanelId) => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2.5 px-2 pb-3 pt-1">
        <LogoMark className="h-11 w-11" />
        <span>
          <LogoWordmark className="block text-[16px]" />
          <span className="block text-[12px] font-semibold text-ink/55 dark:text-white/55">Panel Admin</span>
        </span>
      </div>
      <nav aria-label="Panel Admin" className="space-y-1 border-t border-ink/[0.07] pt-3 dark:border-white/[0.07]">
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => pilih(n.id)}
            aria-current={panel === n.id ? "page" : undefined}
            className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-full px-3.5 text-left text-[14px] font-semibold transition ${
              panel === n.id
                ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                : "text-ink/65 hover:bg-ink/[0.04] hover:text-ink dark:text-white/65 dark:hover:bg-white/[0.05] dark:hover:text-white"
            }`}
          >
            <NavIcon d={n.icon} />
            <span className="min-w-0 flex-1 truncate">{n.label}</span>
            {n.contoh ? (
              <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning dark:bg-warning/15 dark:text-warning-bright">
                Contoh
              </span>
            ) : null}
          </button>
        ))}
      </nav>
    </>
  );
}

export function AdminBankData() {
  const [panel, setPanel] = useState<PanelId>("ringkasan");
  const [query, setQuery] = useState("");
  const [sidebarBuka, setSidebarBuka] = useState(false);

  useEffect(() => {
    setPanel(panelFromHash());
    const onHash = () => setPanel(panelFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!sidebarBuka) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarBuka(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarBuka]);

  const pilih = (id: PanelId) => {
    setPanel(id);
    setSidebarBuka(false);
    window.history.replaceState(null, "", `#${id}`);
  };

  const seksiAktif = SEKSI.find((s) => s.id === panel);

  return (
    <div className="w-full py-5 sm:py-8 lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start lg:gap-6">
      {/* HP: tombol menu membuka sidebar drawer dari kiri */}
      <div className="mb-4 lg:hidden">
        <button
          type="button"
          onClick={() => setSidebarBuka(true)}
          aria-expanded={sidebarBuka}
          aria-controls="sidebar-admin-hp"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-ink/10 bg-white/75 px-4 text-[14px] font-semibold text-ink shadow-sm backdrop-blur transition hover:bg-white dark:border-white/10 dark:bg-graphite-surface/75 dark:text-white"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          Menu Admin
        </button>
      </div>

      {sidebarBuka ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Sidebar Panel Admin">
          <button
            type="button"
            aria-label="Tutup sidebar"
            onClick={() => setSidebarBuka(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-ink/30 backdrop-blur-sm dark:bg-black/50"
          />
          <aside
            id="sidebar-admin-hp"
            className="absolute inset-y-3 left-3 w-[min(300px,86vw)] overflow-y-auto rounded-2xl border border-ink/10 bg-white/90 p-3 shadow-xl backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/90"
          >
            <button
              type="button"
              onClick={() => setSidebarBuka(false)}
              aria-label="Tutup sidebar"
              className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/[0.05] hover:text-ink dark:text-white/60 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <SidebarIsi panel={panel} pilih={pilih} />
          </aside>
        </div>
      ) : null}

      {/* PC: sidebar melayang blur kayak Studio */}
      <aside className="sticky top-24 hidden rounded-2xl border border-ink/10 bg-white/75 p-3 shadow-sm backdrop-blur dark:border-white/10 dark:bg-graphite-surface/75 lg:block">
        <SidebarIsi panel={panel} pilih={pilih} />
      </aside>

      <div className="min-w-0">
        <header className="mb-5">
          <p className="aks-kicker">AKSPEN RUSA · Panel Admin</p>
          <h1 className="aks-section-title mt-1.5 text-[30px] sm:text-[36px]">
            {NAV.find((n) => n.id === panel)?.label}
          </h1>
          <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        </header>

        {panel === "ringkasan" ? (
          <section className="aks-card p-2">
            <div className="rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
              <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                Materi dan konfigurasi Beranda sudah dinamis dari server.
                Member, event, pengajuan, pengumuman, dan arsip masih contoh.
              </p>
              <ul className="mt-4 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                {NAV.slice(1).map((n) => {
                  const seksi = SEKSI.find((s) => s.id === n.id);
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => pilih(n.id)}
                        className="flex min-h-[48px] w-full items-center gap-3 py-2 text-left transition hover:text-ice-deep dark:hover:text-ice-bright"
                      >
                        <span className="text-ink/55 dark:text-white/55"><NavIcon d={n.icon} /></span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink dark:text-white">{n.label}</span>
                        <span className="shrink-0 text-[13px] font-semibold text-ink/50 dark:text-white/50">
                          {seksi ? `${seksi.baris.length} data contoh` : "Dinamis"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        ) : null}

        {panel === "materi" ? <AdminAkspenMateri /> : null}
        {panel === "beranda" ? <AdminAkspenHome /> : null}

        {seksiAktif ? (
          <div>
            <div className="mb-4">
              <label htmlFor="cari-bank-data" className="aks-label">Cari di tabel ini</label>
              <input
                id="cari-bank-data"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Coba: dialog, menunggu, member…"
                className="aks-input max-w-xl"
              />
            </div>
            <SeksiTabel seksi={seksiAktif} query={query} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
