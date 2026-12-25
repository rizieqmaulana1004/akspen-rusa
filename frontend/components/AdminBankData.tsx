"use client";

// Panel Admin AKSPEN RUSA di /admin: layout sidebar kayak Studio
// (Rizieq, 2026-12-25 "panel admin di bikin sidebar aja biar rapih").
// PC sidebar melayang blur kiri, klik item tampil section itu saja;
// HP sidebar drawer melayang dari kiri (bukan navbar chip). Materi, konfigurasi Beranda,
// Email, dan Kode Akses dinamis dari server; section lain masih contoh statis berlabel contoh.
//
// Tema simple elegan ala iPhone (Rizieq, 2026-12-25: panel lama
// "jelek banget", tampil datar hitam di HP): semua chrome floating
// pill/blur (.aks-admin-glass di globals.css, scoped /admin saja),
// pill aktif sidebar meluncur spring antar item, drawer buka/tutup
// spring dua arah (selalu ter-mount + data-open, pola
// .aks-drawer-panel Novelovia), ganti section fade-rise, kartu dan
// baris tabel stagger. prefers-reduced-motion mematikan geraknya
// di globals.css; konten tetap tampil.

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminAccessCodes } from "@/components/AdminAccessCodes";
import { AdminCreateAccount } from "@/components/AdminCreateAccount";
import { AdminAkspenHome, AdminAkspenMateri } from "@/components/AdminAkspen";
import { AdminAntreanPraktik, AdminJalurBadge } from "@/components/AdminUjian";
import { AdminEmail } from "@/components/AdminEmail";
import { AdminGlossary } from "@/components/AdminGlossary";
import { AdminAiConfig, AdminKamus, AdminToolsConfig } from "@/components/AdminToolsAi";
import { AdminMateriList } from "@/components/AdminMateriList";
import { AdminSections } from "@/components/AdminNovelsSections";
import {
  AdminMateriAccess,
  useMateriAccess,
} from "@/components/AdminMateriAccess";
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
      return "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30";
    case "Menunggu":
    case "Segera":
      return "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30";
    case "Ditolak":
    case "Nonaktif":
      return "bg-danger-soft text-danger ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30";
    default:
      return "bg-ink/[0.06] text-ink/60 ring-ink/10 dark:bg-white/[0.08] dark:text-white/65 dark:ring-white/15";
  }
}

/** Chip pill kaca kecil: hitungan data, label Dinamis/Contoh. */
function Chip({ children, contoh = false }: { children: React.ReactNode; contoh?: boolean }) {
  return (
    <span
      className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold ring-1 ring-inset backdrop-blur ${
        contoh
          ? "bg-ink/[0.05] text-ink/55 ring-ink/10 dark:bg-white/[0.07] dark:text-white/55 dark:ring-white/15"
          : "bg-ice-soft/80 text-ice-deep ring-ice-calm/20 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

function SeksiTabel({ seksi, query }: { seksi: Seksi; query: string }) {
  const q = query.trim().toLowerCase();
  const baris = q
    ? seksi.baris.filter((b) =>
        [...b.sel, b.status].join(" ").toLowerCase().includes(q),
      )
    : seksi.baris;

  return (
    <section
      aria-labelledby={`bank-${seksi.id}`}
      className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id={`bank-${seksi.id}`}
            className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
          >
            {seksi.judul}
          </h2>
          <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
          <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
            {seksi.keterangan}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Chip>{`${baris.length} data`}</Chip>
          <Chip contoh>Contoh</Chip>
        </div>
      </div>

      <div className="mt-5 max-h-[340px] overflow-auto rounded-[20px] border border-ink/10 bg-white/45 backdrop-blur dark:border-white/10 dark:bg-black/20">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-ice-soft/85 backdrop-blur-xl dark:bg-graphite-raised/90">
              {seksi.kolom.map((k) => (
                <th
                  key={k}
                  scope="col"
                  className="whitespace-nowrap px-4 py-3 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60"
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
                  className="px-4 py-8 text-center text-ink/55 dark:text-white/55"
                >
                  Tidak ada data contoh yang cocok dengan pencarian.
                </td>
              </tr>
            ) : (
              baris.map((b, i) => (
                <tr
                  key={`${b.sel[0]}-${i}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
                  className="aks-admin-row border-t border-ink/[0.07] transition-colors duration-200 hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]"
                >
                  {b.sel.map((sel, j) => (
                    <td
                      key={j}
                      className={`max-w-[280px] truncate whitespace-nowrap px-4 py-3 leading-6 ${
                        j === 0
                          ? "font-semibold text-ink dark:text-white"
                          : "text-ink/70 dark:text-white/70"
                      }`}
                      title={sel}
                    >
                      {sel}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ring-1 ring-inset ${statusClass(b.status)}`}
                    >
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {b.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type PanelId =
  | "ringkasan"
  | "materi"
  | "antrean-praktik"
  | "jalur-badge"
  | "kamus"
  | "tools"
  | "ai"
  | "kamus-istilah"
  | "beranda"
  | "section-beranda"
  | "email"
  | "kode-akses"
  | "member"
  | "event"
  | "pengajuan"
  | "pengumuman"
  | "arsip";

const NAV: { id: PanelId; label: string; icon: string; contoh?: boolean }[] = [
  { id: "ringkasan", label: "Ringkasan", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "materi", label: "Materi", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h6" },
  { id: "antrean-praktik", label: "Antrean Praktik", icon: "M5 4h14v16H5zM9 9l2 2 4-4M9 15h6" },
  { id: "jalur-badge", label: "Jalur Badge", icon: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 14 6.5 21l5.5-3 5.5 3-2-7" },
  { id: "kamus", label: "Kelola Kamus", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" },
  { id: "tools", label: "Atur Tools", icon: "M14.7 6.3a4 4 0 0 0-5.4 5L3 17.6V21h3.4l6.3-6.3a4 4 0 0 0 5-5.4l-2.8 2.8-2.1-.7-.7-2.1z" },
  { id: "ai", label: "Konfigurasi AI", icon: "M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" },
  { id: "beranda", label: "Konfigurasi Beranda", icon: "M4 11l8-7 8 7M6 9v11h12V9" },
  { id: "section-beranda", label: "Section Beranda", icon: "M4 5h16M4 10h16M4 15h10M4 20h13" },
  { id: "email", label: "Email", icon: "M4 6h16v12H4zM4 7l8 6 8-6" },
  { id: "kode-akses", label: "Kode Akses", icon: "M14 10a4 4 0 1 0-4 4c.5 0 1-.1 1.4-.3L13 15h2v2h2v2h3v-3l-4.3-4.3c.2-.4.3-.9.3-1.4z" },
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
  nav,
  panel,
  pilih,
  stagger,
  tutup,
  tombolTutupRef,
}: {
  nav: typeof NAV;
  panel: PanelId;
  pilih: (id: PanelId) => void;
  /** Item cascade masuk (drawer baru dibuka / sidebar PC mount). */
  stagger: boolean;
  /** Drawer HP saja: tampilkan tombol tutup di kepala sidebar. */
  tutup?: () => void;
  tombolTutupRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const navRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);

  // Pill aktif diukur dari item aktif lalu meluncur spring ke
  // sana. Instance yang sedang disembunyikan breakpoint
  // (drawer di PC / sidebar di HP) ukurannya 0: pill disembunyikan
  // dan diukur ulang saat resize/observer menembak lagi.
  const ukur = useCallback(() => {
    const el = itemRefs.current[nav.findIndex((n) => n.id === panel)];
    if (!el || el.offsetHeight === 0) {
      setPill(null);
      return;
    }
    setPill((prev) =>
      prev && prev.top === el.offsetTop && prev.height === el.offsetHeight
        ? prev
        : { top: el.offsetTop, height: el.offsetHeight },
    );
  }, [nav, panel]);

  useEffect(() => {
    ukur();
    window.addEventListener("resize", ukur);
    const nav = navRef.current;
    const ro = nav ? new ResizeObserver(ukur) : null;
    if (nav && ro) ro.observe(nav);
    return () => {
      window.removeEventListener("resize", ukur);
      ro?.disconnect();
    };
  }, [ukur]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2.5 rounded-[20px] bg-ice-soft/60 p-3 ring-1 ring-inset ring-ice-calm/10 backdrop-blur dark:bg-white/[0.06] dark:ring-white/10">
        <LogoMark className="h-11 w-11 shrink-0" />
        <span className="min-w-0 flex-1">
          <LogoWordmark className="block truncate text-[16px]" />
          <span className="block text-[12px] font-semibold text-ink/55 dark:text-white/55">Panel Admin</span>
        </span>
        {tutup ? (
          <button
            ref={tombolTutupRef}
            type="button"
            onClick={tutup}
            aria-label="Tutup sidebar"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/70 text-ink/60 ring-1 ring-inset ring-ink/10 backdrop-blur transition-colors hover:text-ink dark:bg-white/[0.08] dark:text-white/60 dark:ring-white/10 dark:hover:text-white"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        ) : null}
      </div>
      <nav
        ref={navRef}
        aria-label="Panel Admin"
        className="relative mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-0.5"
      >
        <span
          aria-hidden="true"
          className="aks-admin-nav-indicator pointer-events-none absolute inset-x-0 top-0 rounded-full"
          style={{
            height: pill?.height ?? 44,
            opacity: pill ? 1 : 0,
            transform: `translateY(${pill?.top ?? 0}px)`,
          }}
        />
        {nav.map((n, i) => (
          <button
            key={n.id}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            type="button"
            onClick={() => pilih(n.id)}
            aria-current={panel === n.id ? "page" : undefined}
            style={stagger ? { animationDelay: `${i * 35}ms` } : undefined}
            className={`aks-admin-nav-item relative z-10 flex min-h-[44px] w-full items-center gap-2.5 rounded-full px-3.5 text-left text-[14px] ${
              stagger ? "aks-nav-item" : ""
            } ${
              panel === n.id
                ? "font-bold text-ice-deep dark:text-ice-bright"
                : "font-semibold text-ink/65 hover:bg-ink/[0.04] hover:text-ink dark:text-white/65 dark:hover:bg-white/[0.05] dark:hover:text-white"
            }`}
          >
            <NavIcon d={n.icon} />
            <span className="min-w-0 flex-1 truncate">{n.label}</span>
            {n.contoh ? (
              <span className="shrink-0 rounded-full bg-ink/[0.05] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink/50 ring-1 ring-inset ring-ink/10 dark:bg-white/[0.07] dark:text-white/50 dark:ring-white/15">
                Contoh
              </span>
            ) : null}
          </button>
        ))}
      </nav>
      <p className="mt-3 shrink-0 border-t border-ink/[0.07] px-3.5 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/[0.07] dark:text-white/50">
        Materi, praktik, jalur badge, kamus, tools, AI, Beranda, Email, dan Kode Akses dinamis dari server.
      </p>
    </div>
  );
}

export function AdminBankData() {
  const materiAccess = useMateriAccess();
  const bolehMateri = materiAccess?.can_write_materials === true;
  const nav = bolehMateri
    ? NAV
    : NAV.filter(
        (n) =>
          n.id !== "materi" &&
          n.id !== "antrean-praktik" &&
          n.id !== "jalur-badge" &&
          n.id !== "kamus" &&
          n.id !== "tools" &&
          n.id !== "ai",
      );
  const [panel, setPanel] = useState<PanelId>("ringkasan");
  const [query, setQuery] = useState("");
  const [sidebarBuka, setSidebarBuka] = useState(false);
  const tombolMenuRef = useRef<HTMLButtonElement>(null);
  const tombolTutupRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPanel(panelFromHash());
    const onHash = () => setPanel(panelFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const tutupSidebar = useCallback(() => {
    setSidebarBuka(false);
    tombolMenuRef.current?.focus({ preventScroll: true });
  }, []);

  // Drawer terbuka: Esc menutup, scroll latar dikunci, fokus
  // pindah ke tombol tutup (dan balik ke tombol menu saat tutup).
  // Drawer terbuka: navbar atas AppShell hide beranimasi,
  // tutup: muncul lagi (Rizieq, 2026-12-25).
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("akspen:drawer", { detail: { open: sidebarBuka } }),
    );
    return () => {
      if (sidebarBuka)
        window.dispatchEvent(
          new CustomEvent("akspen:drawer", { detail: { open: false } }),
        );
    };
  }, [sidebarBuka]);

  useEffect(() => {
    if (!sidebarBuka) return;
    tombolTutupRef.current?.focus({ preventScroll: true });
    const overflowLama = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") tutupSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflowLama;
      window.removeEventListener("keydown", onKey);
    };
  }, [sidebarBuka, tutupSidebar]);

  const pilih = (id: PanelId) => {
    setPanel(id);
    setSidebarBuka(false);
    window.history.replaceState(null, "", `#${id}`);
  };

  const pilihDariDrawer = (id: PanelId) => {
    pilih(id);
    tombolMenuRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (
      materiAccess &&
      !bolehMateri &&
      (panel === "materi" ||
        panel === "antrean-praktik" ||
        panel === "jalur-badge" ||
        panel === "kamus" ||
        panel === "tools" ||
        panel === "ai")
    ) {
      setPanel("ringkasan");
    }
  }, [materiAccess, bolehMateri, panel]);

  const seksiAktif = SEKSI.find((s) => s.id === panel);
  const navAktif = NAV.find((n) => n.id === panel);
  const chipAktif =
    panel === "ringkasan" ? `${nav.length} section` : navAktif?.contoh ? "Contoh" : "Dinamis";

  return (
    <div className="aks-admin-shell relative isolate w-full py-5 sm:py-8">
      {/* Tint navy datar di belakang kaca: bahan blur pill/kartu,
          supaya permukaan tembus pandang terbaca melayang dan
          mode gelap tidak hitam datar. Tanpa gradasi. */}
      <span aria-hidden="true" className="pointer-events-none absolute -left-16 top-16 -z-10 h-72 w-72 rounded-full bg-ice-soft opacity-70 blur-3xl dark:bg-ice/15 dark:opacity-60" />
      <span aria-hidden="true" className="pointer-events-none absolute right-0 top-[30rem] -z-10 h-80 w-80 rounded-full bg-ice-soft/80 opacity-60 blur-3xl dark:bg-navy/50 dark:opacity-70" />

      {/* HP: chrome floating pill nempel di bawah header AppShell */}
      <div className="aks-admin-glass aks-panel-in mb-5 flex items-center gap-2 rounded-full p-1.5 lg:hidden">
        <button
          ref={tombolMenuRef}
          type="button"
          onClick={() => setSidebarBuka(true)}
          aria-expanded={sidebarBuka}
          aria-controls="sidebar-admin-hp"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-ice-calm px-4 text-[14px] font-bold text-white shadow-lift transition-colors hover:bg-ice-calmHover dark:bg-ice-calmDark dark:hover:bg-ice-calm"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          Menu
        </button>
        <span key={panel} className="aks-panel-in min-w-0 flex-1 truncate text-[14px] font-bold text-ink dark:text-white">
          {navAktif?.label}
        </span>
        <Chip contoh={Boolean(navAktif?.contoh)}>{chipAktif}</Chip>
      </div>

      {/* HP: drawer selalu ter-mount supaya animasi tutupnya
          jalan juga; tertutup = inert + visibility hidden. */}
      <div
        aria-hidden={!sidebarBuka}
        inert={!sidebarBuka}
        className="fixed inset-0 z-drawer lg:hidden"
      >
        <button
          type="button"
          aria-label="Tutup sidebar"
          tabIndex={-1}
          onClick={tutupSidebar}
          data-open={sidebarBuka}
          className="aks-drawer-backdrop absolute inset-0 h-full w-full cursor-default bg-ink/35 backdrop-blur-md dark:bg-black/55"
        />
        <aside
          id="sidebar-admin-hp"
          role="dialog"
          aria-modal="true"
          aria-label="Sidebar Panel Admin"
          data-open={sidebarBuka}
          className="aks-drawer-panel aks-admin-glass absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex w-[min(308px,88vw)] flex-col overflow-hidden rounded-[28px] p-3"
        >
          <SidebarIsi
            nav={nav}
            panel={panel}
            pilih={pilihDariDrawer}
            stagger={sidebarBuka}
            tutup={tutupSidebar}
            tombolTutupRef={tombolTutupRef}
          />
        </aside>
      </div>

      <div className="lg:grid lg:grid-cols-[256px_minmax(0,1fr)] lg:items-start lg:gap-6">
        {/* PC: sidebar melayang blur kayak Studio */}
        <aside className="aks-panel-in sticky top-24 hidden lg:block">
          <div className="aks-admin-glass flex max-h-[calc(100dvh-8rem)] flex-col rounded-[28px] p-3">
            <SidebarIsi nav={nav} panel={panel} pilih={pilih} stagger />
          </div>
        </aside>

        <div className="min-w-0">
          {/* Ganti section: seluruh isi fade-rise spring sekali,
              dikunci key panel (pola .aks-panel-in AKSPEN RUSA). */}
          <div key={panel} className="aks-panel-in">
            <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="aks-kicker">AKSPEN RUSA · Panel Admin</p>
                <h1 className="aks-section-title mt-1.5 text-[30px] sm:text-[36px]">
                  {navAktif?.label}
                </h1>
                <span aria-hidden="true" className="mt-2.5 block h-[3px] w-14 rounded-full bg-ice" />
              </div>
              <span className="hidden lg:inline-flex">
                <Chip contoh={Boolean(navAktif?.contoh)}>{chipAktif}</Chip>
              </span>
            </header>

            {panel === "ringkasan" ? (
              <section className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
                <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                  Materi, antrean praktik, jalur badge, kamus, tools, konfigurasi AI, Beranda, Email, dan Kode Akses sudah dinamis dari server.
                  Member, event, pengajuan, pengumuman, dan arsip masih contoh.
                </p>
                <ul className="aks-stagger mt-5 space-y-1.5">
                  {nav.slice(1).map((n) => {
                    const seksi = SEKSI.find((s) => s.id === n.id);
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => pilih(n.id)}
                          className="group flex min-h-[52px] w-full items-center gap-3 rounded-full px-3 py-2 text-left transition-colors duration-200 hover:bg-ice-soft/70 dark:hover:bg-white/[0.06]"
                        >
                          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/70 text-ice-deep ring-1 ring-inset ring-ice-calm/15 backdrop-blur transition-colors group-hover:bg-white dark:bg-white/[0.08] dark:text-ice-bright dark:ring-white/10 dark:group-hover:bg-white/[0.12]">
                            <NavIcon d={n.icon} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink dark:text-white">{n.label}</span>
                          <span className="shrink-0 text-[13px] font-semibold text-ink/50 dark:text-white/50">
                            {seksi ? `${seksi.baris.length} data contoh` : "Dinamis"}
                          </span>
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-ink/35 motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 dark:text-white/35">
                            <path d="m9 6 6 6-6 6" />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {panel === "materi" && bolehMateri ? (
              <>
                <AdminMateriAccess />
                <AdminAkspenMateri />
                <AdminMateriList />
              </>
            ) : null}
            {panel === "antrean-praktik" && bolehMateri ? (
              <AdminAntreanPraktik />
            ) : null}
            {panel === "jalur-badge" && bolehMateri ? <AdminJalurBadge /> : null}
            {panel === "kamus" && bolehMateri ? <AdminKamus /> : null}
            {panel === "tools" && bolehMateri ? <AdminToolsConfig /> : null}
            {panel === "ai" && bolehMateri ? <AdminAiConfig /> : null}
            {panel === "beranda" ? <AdminAkspenHome /> : null}
            {panel === "section-beranda" ? <AdminSections /> : null}
            {panel === "email" ? <AdminEmail /> : null}
            {panel === "kode-akses" ? (
              <>
                <AdminCreateAccount />
                <AdminAccessCodes />
              </>
            ) : null}

            {seksiAktif ? (
              <div>
                {panel === "member" ? <AdminCreateAccount /> : null}
                <div className="mb-4">
                  <label htmlFor="cari-bank-data" className="aks-label">Cari di tabel ini</label>
                  <div className="relative mt-1.5 max-w-xl">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink/40 dark:text-white/40">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                    <input
                      id="cari-bank-data"
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Coba: dialog, menunggu, member…"
                      className="aks-input mt-0 rounded-full pl-11 shadow-lift"
                    />
                  </div>
                </div>
                <SeksiTabel seksi={seksiAktif} query={query} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
