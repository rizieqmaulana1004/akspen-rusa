"use client";

// Dashboard Ringkasan panel admin AKSPEN RUSA (Rizieq,
// 2026-12-26): statistik server asli dari
// GET /admin/akspen-dashboard — member online/terdaftar,
// deteksi bot, deteksi copas, materi, praktik, badge, AI.
// Klik kartu pindah ke section terkait.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminSelect } from "@/components/AdminUi";
import { authFetch } from "@/lib/api";
import { ModalShell } from "@/components/ModalShell";

type Stats = Record<string, number>;
type CopasTempat = { path: string; judul: string; cuplikan: string; jenis: string; jumlah: number; terakhir: string };
type Copas = { nama_lengkap: string; username: string; email: string; total: number; terakhir: string; tempat: CopasTempat[] };
const JENIS: Record<string, string> = { copy_attempt: "Coba menyalin", context_menu: "Klik kanan", devtools: "Inspect element" };
const tgl = (v: string) => new Date(v).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const fmt = (n?: number) => (n ?? 0).toLocaleString("id-ID");

function Kartu({ label, nilai, sub, onClick, bahaya }: {
  label: string; nilai: string; sub?: string; onClick?: () => void; bahaya?: boolean;
}) {
  const isi = (
    <>
      <span className="block text-[12px] font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">{label}</span>
      <span className={`mt-1 block font-reader text-[30px] font-bold leading-none ${bahaya ? "text-danger dark:text-danger-bright" : "text-ink dark:text-white"}`}>{nilai}</span>
      {sub ? <span className="mt-1.5 block text-[12px] leading-5 text-ink/55 dark:text-white/55">{sub}</span> : null}
    </>
  );
  const kelas = "aks-admin-glass aks-admin-card rounded-[20px] p-4 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${kelas} transition-transform active:scale-[0.98]`}>{isi}</button>
  ) : (
    <div className={kelas}>{isi}</div>
  );
}

function Judul({ children }: { children: string }) {
  return <h2 className="mt-6 font-reader text-[18px] font-bold text-ink dark:text-white">{children}</h2>;
}


type PantauMember = {
  id: string; nama: string; username: string; email: string;
  peran: string; bergabung: string; banned: boolean; online: boolean;
  aktif_terakhir: string | null; copas_7hari: number; bot_flag: number;
  materi_lulus: number; tes_percobaan: number; tes_lulus: number;
  praktik_kirim: number; praktik_lulus: number; praktik_antre: number;
  badge: number; tools_simpan: number; tools_favorit: number;
  flashcard: number; chat_ai_7hari: number; kerajinan: number;
};

const PERAN_LABEL: Record<string, string> = {
  super_admin: "Super User", admin: "Admin",
  author: "Member", reader: "Member", creator: "Member",
};

function PantauMemberSection({ pilih, bolehMember = true }: { pilih: (id: string) => void; bolehMember?: boolean }) {
  const [rows, setRows] = useState<PantauMember[] | null>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("semua");
  const [sort, setSort] = useState("rajin");
  const [detail, setDetail] = useState<PantauMember | null>(null);
  const seqRef = useRef(0);
  const load = useCallback(async (offset: number, append: boolean) => {
    const seq = ++seqRef.current;
    try {
      const params = new URLSearchParams({
        q: query.trim(), filter, sort,
        limit: "200", offset: String(offset),
      });
      const d = await authFetch<{ members: PantauMember[]; total: number; has_more: boolean }>(
        `/api/v1/admin/akspen-dashboard/members?${params.toString()}`);
      if (seq !== seqRef.current) return;
      setRows((prev) => append && prev ? [...prev, ...(d.members ?? [])] : (d.members ?? []));
      setTotal(d.total ?? 0);
      setHasMore(Boolean(d.has_more));
      setError(false);
    } catch {
      if (seq === seqRef.current) setError(true);
    }
  }, [query, filter, sort]);
  useEffect(() => {
    const t = setTimeout(() => void load(0, false), 300);
    return () => clearTimeout(t);
  }, [load]);
  const statusTeks = (m: PantauMember) =>
    m.banned ? "Banned"
      : m.online ? "Online"
        : m.aktif_terakhir ? `Aktif ${tgl(m.aktif_terakhir)}` : "Belum aktif";
  const detailRows = (m: PantauMember): [string, string][] => [
    ["Nama", m.nama],
    ["Username", m.username ? `@${m.username}` : "-"],
    ["Email", m.email],
    ["Peran", PERAN_LABEL[m.peran] ?? m.peran],
    ["Status", statusTeks(m)],
    ["Bergabung", new Date(m.bergabung).toLocaleDateString("id-ID")],
    ["Skor kerajinan", fmt(m.kerajinan)],
    ["Materi lulus tes", fmt(m.materi_lulus)],
    ["Tes Pemahaman", `${fmt(m.tes_lulus)} lulus dari ${fmt(m.tes_percobaan)} percobaan`],
    ["Praktik", `${fmt(m.praktik_lulus)} lulus · ${fmt(m.praktik_antre)} menunggu · ${fmt(m.praktik_kirim)} terkirim`],
    ["Badge", fmt(m.badge)],
    ["Tools", `${fmt(m.tools_simpan)} hasil tersimpan · ${fmt(m.tools_favorit)} favorit`],
    ["Flashcard", fmt(m.flashcard)],
    ["Chat AI 7 hari", fmt(m.chat_ai_7hari)],
    ["Percobaan copas 7 hari", fmt(m.copas_7hari)],
    ["Flag bot terbuka", fmt(m.bot_flag)],
  ];
  return (
    <>
      <Judul>Pantau Member</Judul>
      <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
        Online, copas, bot, dan kemajuan belajar tiap member. Klik nama buat detailnya.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama / username / email…" aria-label="Cari member"
          className="aks-input !mt-0 min-h-[44px] w-full rounded-full sm:max-w-xs" />
        <div className="flex gap-2">
          <AdminSelect ariaLabel="Filter pantau member" className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={filter} onChange={setFilter}
            options={[
              { value: "semua", label: "Semua member" },
              { value: "online", label: "Online" },
              { value: "rajin", label: "Rajin belajar" },
              { value: "copas", label: "Copas 3+ kali" },
              { value: "bot", label: "Flag bot" },
              { value: "banned", label: "Banned" },
            ]} />
          <AdminSelect ariaLabel="Urutkan pantau member" className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={sort} onChange={setSort}
            options={[
              { value: "rajin", label: "Paling rajin" },
              { value: "aktif", label: "Terakhir aktif" },
              { value: "nama", label: "Nama A–Z" },
              { value: "baru", label: "Paling baru" },
            ]} />
        </div>
        <span className="text-sm font-semibold tabular-nums text-ink/60 dark:text-white/60 sm:ml-auto" role="status">
          {rows === null ? "Jumlah belum diketahui" : `${rows.length} dari ${fmt(total)} member`}
        </span>
      </div>
      <section className="aks-admin-glass aks-admin-card mt-3 rounded-[20px] p-2">
        {rows === null ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">
            {error ? "Pantau member belum termuat." : "Memuat pantau member…"}
          </p>
        ) : rows.length === 0 ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">
            {error ? "Pantau member belum termuat." : "Tidak ada member yang cocok."}
          </p>
        ) : (
          <ul className="max-h-[460px] divide-y divide-ink/[0.06] overflow-y-auto overscroll-contain dark:divide-white/[0.06]">
            {rows.map((m) => (
              <li key={m.id} className="flex min-h-[52px] items-center gap-2 px-2 py-1.5">
                <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${m.banned ? "bg-danger" : m.online ? "bg-emerald-500" : "bg-ink/20 dark:bg-white/25"}`} />
                <button type="button" onClick={() => setDetail(m)}
                  className="min-w-0 flex-1 rounded-[12px] px-1.5 py-1 text-left transition-transform active:scale-[0.99]">
                  <span className="block truncate text-[15px] font-semibold text-ink dark:text-white">{m.nama}</span>
                  <span className="block truncate text-[12px] text-ink/50 dark:text-white/50">
                    {`${statusTeks(m)} · ${fmt(m.materi_lulus)} materi lulus · ${fmt(m.badge)} badge${m.copas_7hari >= 3 ? ` · copas ${fmt(m.copas_7hari)}×` : ""}${m.bot_flag > 0 ? ` · bot ${fmt(m.bot_flag)}` : ""}`}
                  </span>
                </button>
                <span className="shrink-0 rounded-full bg-ice-soft px-2.5 py-1 text-[12px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                  title="Skor kerajinan">{fmt(m.kerajinan)}</span>
                <button type="button" onClick={() => setDetail(m)} className="aks-btn-ghost aks-btn-sm shrink-0">Detail</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {hasMore && rows ? (
        <button type="button" className="aks-btn-secondary aks-btn-sm mt-3"
          onClick={() => void load(rows.length, true)}>
          Muat Berikutnya
        </button>
      ) : null}
      {error && rows !== null ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
          Data pantau member gagal dimuat ulang, daftar lama tetap tampil.
        </p>
      ) : null}
      {detail ? (
        <ModalShell label={`Detail member ${detail.nama}`} onClose={() => setDetail(null)} closeOnBack frosted panelClassName="max-w-lg">
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-reader text-[20px] font-bold text-ink dark:text-white">{detail.nama}</h3>
                <p className="truncate text-[13px] text-ink/55 dark:text-white/55">{detail.email}</p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setDetail(null)} className="aks-btn-secondary aks-btn-sm shrink-0">✕</button>
            </div>
            <dl className="mt-4 max-h-[52dvh] space-y-0 overflow-y-auto overscroll-contain pr-1">
              {detailRows(detail).map(([label, nilai]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 border-b border-ink/[0.06] py-2 last:border-0 dark:border-white/[0.06]">
                  <dt className="shrink-0 text-[13px] font-semibold text-ink/55 dark:text-white/55">{label}</dt>
                  <dd className="min-w-0 break-words text-right text-sm font-semibold text-ink dark:text-white">{nilai}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {bolehMember ? (
                <button type="button" className="aks-btn-primary flex-1"
                  onClick={() => { setDetail(null); pilih("member"); }}>
                  Buka Section Member
                </button>
              ) : null}
              <button type="button" className="aks-btn-ghost" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </>
  );
}

export function AdminRingkasan({ pilih, boleh }: {
  pilih: (id: string) => void;
  /** Section tujuan boleh dibuka izin ini? Kartu tanpa izin
   *  tidak bisa diklik (bukan mental balik). */
  boleh?: (id: string) => boolean;
}) {
  const ke = (id: string) => (boleh && !boleh(id) ? undefined : () => pilih(id));
  const [stats, setStats] = useState<Stats | null>(null);
  const [copas, setCopas] = useState<Copas[]>([]);
  const [detail, setDetail] = useState<Copas | null>(null);
  const [error, setError] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [copasQuery, setCopasQuery] = useState("");
  const [copasJenis, setCopasJenis] = useState("all");
  const [copasSort, setCopasSort] = useState("total");
  const load = useCallback(async () => {
    try {
      const d = await authFetch<{ stats: Stats; copas: Copas[] }>("/api/v1/admin/akspen-dashboard");
      setStats(d.stats);
      setCopas(d.copas ?? []);
      setError(false);
      setLastLoadedAt(new Date());
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60000);
    return () => clearInterval(t);
  }, [load]);
  const s = stats ?? {};
  const persenTes = s.tes_percobaan ? Math.round(((s.tes_lulus ?? 0) / s.tes_percobaan) * 100) : 0;
  // Belum termuat / gagal: nilai "—", bukan 0 yang bohong.
  const nilai = (n?: number) => (stats ? fmt(n) : "—");
  const subNilai = (text: string) => (stats ? text : "Belum termuat");
  const copasVisible = useMemo(() => {
    const q = copasQuery.trim().toLowerCase();
    const rows = copas.filter((c) => {
      if (q && !`${c.nama_lengkap} ${c.username} ${c.email}`.toLowerCase().includes(q)) return false;
      if (copasJenis !== "all" && !c.tempat.some((t) => t.jenis === copasJenis)) return false;
      return true;
    });
    return [...rows].sort((a, b) =>
      copasSort === "terakhir"
        ? b.terakhir.localeCompare(a.terakhir)
        : copasSort === "nama"
          ? a.nama_lengkap.localeCompare(b.nama_lengkap, "id")
          : b.total - a.total,
    );
  }, [copas, copasQuery, copasJenis, copasSort]);

  return (
    <div>
      {error ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[16px] bg-danger-soft px-4 py-3 ring-1 ring-inset ring-danger/25 dark:bg-danger/15">
          <p role="alert" className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">Statistik belum bisa dimuat.</p>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
        </div>
      ) : null}
      {!stats && !error ? <p className="text-sm text-ink/55 dark:text-white/55" role="status" aria-busy="true">Memuat statistik…</p> : null}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="text-[12px] text-ink/50 dark:text-white/50" role="status">
          {lastLoadedAt
            ? `Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} · muat ulang otomatis tiap 60 detik`
            : "Statistik belum termuat"}
        </p>
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Member Online" nilai={nilai(s.member_online)} sub={subNilai(`Aktif 24 jam: ${fmt(s.member_aktif_24jam)}`)} onClick={ke("member")} />
        <Kartu label="Member Terdaftar" nilai={nilai(s.member_total)} sub={subNilai(`Baru 7 hari: ${fmt(s.member_baru_7hari)} · Banned: ${fmt(s.member_banned)}`)} onClick={ke("member")} />
        <Kartu label="Deteksi Bot" nilai={nilai(s.bot_flag_terbuka)} sub={subNilai(`Throttle IP aktif: ${fmt(s.throttle_aktif)}`)} bahaya={(s.bot_flag_terbuka ?? 0) > 0} />
        <Kartu label="Deteksi Copas" nilai={nilai(s.copas_member_7hari)} sub={subNilai(`${fmt(s.copas_sinyal_7hari)} percobaan · member 3+ kali · 7 hari`)} bahaya={(s.copas_member_7hari ?? 0) > 0} />
      </div>

      <Judul>Belajar</Judul>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Materi" nilai={nilai(s.materi)} sub={subNilai(`Komentar 7 hari: ${fmt(s.komentar_7hari)}`)} onClick={ke("materi")} />
        <Kartu label="Tes Pemahaman" nilai={nilai(s.tes_percobaan)} sub={subNilai(`Lulus ${fmt(s.tes_lulus)} (${persenTes}%)`)} />
        <Kartu label="Praktik Menunggu" nilai={nilai(s.praktik_menunggu)} sub={subNilai(`Sudah lulus: ${fmt(s.praktik_lulus)}`)} bahaya={(s.praktik_menunggu ?? 0) > 0} onClick={ke("antrean-praktik")} />
        <Kartu label="Badge Terbit" nilai={nilai(s.badge_terbit)} sub={subNilai(`${fmt(s.jalur_badge)} jalur badge`)} onClick={ke("jalur-badge")} />
      </div>

      <Judul>Tanya AI & Lainnya</Judul>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Chat AI Hari Ini" nilai={nilai(s.ai_hari_ini)} sub={subNilai(`7 hari: ${fmt(s.ai_7hari)} dari ${fmt(s.ai_member_7hari)} member`)} onClick={ke("ai")} />
        <Kartu label="Kode Akses Aktif" nilai={nilai(s.kode_akses_aktif)} onClick={ke("kode-akses")} />
        <Kartu label="Email Belum Dibaca" nilai={nilai(s.email_belum_dibaca)} bahaya={(s.email_belum_dibaca ?? 0) > 0} onClick={ke("email")} />
        <Kartu label="Pengajuan Menunggu" nilai={nilai(s.pengajuan_menunggu)} sub={subNilai(`Flag plagiarisme: ${fmt(s.plagiat_flag_terbuka)}`)} bahaya={(s.pengajuan_menunggu ?? 0) > 0} onClick={ke("pengajuan")} />
      </div>

      <Judul>Deteksi Copas (3+ percobaan)</Judul>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          value={copasQuery}
          onChange={(e) => setCopasQuery(e.target.value)}
          placeholder="Cari nama / username / email…"
          aria-label="Cari deteksi copas"
          className="aks-input !mt-0 min-h-[44px] w-full rounded-full sm:max-w-xs"
        />
        <div className="flex gap-2">
          <AdminSelect ariaLabel="Filter jenis copas" className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={copasJenis} onChange={setCopasJenis}
            options={[
              { value: "all", label: "Semua jenis" },
              ...Object.entries(JENIS).map(([value, label]) => ({ value, label })),
            ]} />
          <AdminSelect ariaLabel="Urutkan deteksi copas" className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            value={copasSort} onChange={setCopasSort}
            options={[
              { value: "total", label: "Percobaan terbanyak" },
              { value: "terakhir", label: "Terbaru" },
              { value: "nama", label: "Nama A–Z" },
            ]} />
        </div>
        <span className="text-sm font-semibold tabular-nums text-ink/60 dark:text-white/60 sm:ml-auto" role="status">
          {stats ? `${copasVisible.length} / ${copas.length} member` : "Jumlah belum diketahui"}
        </span>
      </div>
      <section className="aks-admin-glass aks-admin-card mt-3 rounded-[20px] p-2">
        {!stats ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">
            {error ? "Deteksi copas belum termuat." : "Memuat deteksi copas…"}
          </p>
        ) : copas.length === 0 ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">Belum ada member yang 3 kali atau lebih mencoba menyalin dalam 7 hari terakhir.</p>
        ) : copasVisible.length === 0 ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">Tidak ada deteksi copas yang cocok.</p>
        ) : (
          <ul className="max-h-[420px] divide-y divide-ink/[0.06] overflow-y-auto overscroll-contain dark:divide-white/[0.06]">
            {copasVisible.map((c, i) => (
              <li key={i}>
                <button type="button" onClick={() => setDetail(c)} className="flex min-h-[52px] w-full items-center gap-3 px-3 py-2 text-left transition-transform active:scale-[0.99]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink dark:text-white">{c.nama_lengkap}</span>
                    <span className="block truncate text-[12px] text-ink/50 dark:text-white/50">{c.email}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-danger-soft px-2.5 py-1 text-[12px] font-bold text-danger dark:bg-danger/15 dark:text-danger-bright">{fmt(c.total)}×</span>
                  <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PantauMemberSection pilih={pilih} bolehMember={!boleh || boleh("member")} />
      {detail ? (
        <ModalShell label={`Deteksi copas ${detail.nama_lengkap}`} onClose={() => setDetail(null)} closeOnBack frosted panelClassName="max-w-lg">
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-reader text-[20px] font-bold text-ink dark:text-white">{detail.nama_lengkap}</h3>
                <p className="truncate text-[13px] text-ink/55 dark:text-white/55">{`${detail.email}${detail.username ? ` · @${detail.username}` : ""}`}</p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setDetail(null)} className="aks-btn-secondary aks-btn-sm shrink-0">✕</button>
            </div>
            <p className="mt-3 text-sm text-ink/70 dark:text-white/70">
              <b className="text-danger dark:text-danger-bright">{fmt(detail.total)}× percobaan</b> dalam 7 hari · terakhir {tgl(detail.terakhir)}
            </p>
            <h4 className="mt-4 text-[12px] font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Tempat copas</h4>
            <ul className="mt-2 max-h-[320px] space-y-2 overflow-y-auto pr-1">
              {detail.tempat.map((t, i) => (
                <li key={i} className="rounded-[14px] bg-ink/[0.04] px-3 py-2.5 dark:bg-white/[0.06]">
                  <p className="text-[13px] font-semibold text-ink dark:text-white">{t.judul || t.path || "Halaman tidak tercatat"}</p>
                  <p className="mt-0.5 break-all text-[12px] text-ink/50 dark:text-white/50">{t.path} · {JENIS[t.jenis] ?? t.jenis} · {fmt(t.jumlah)}× · {tgl(t.terakhir)}</p>
                  {t.cuplikan ? <p className="mt-1.5 line-clamp-3 text-[13px] leading-5 text-ink/70 dark:text-white/70">“{t.cuplikan}”</p> : null}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setDetail(null)} className="aks-btn-primary mt-4 w-full">Tutup</button>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}
