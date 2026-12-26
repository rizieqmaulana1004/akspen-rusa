"use client";

// Dashboard Ringkasan panel admin AKSPEN RUSA (Rizieq,
// 2026-12-26): statistik server asli dari
// GET /admin/akspen-dashboard — member online/terdaftar,
// deteksi bot, deteksi copas, materi, praktik, badge, AI.
// Klik kartu pindah ke section terkait.

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/api";

type Stats = Record<string, number>;
type Online = { nama: string; username: string; terakhir: string };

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

export function AdminRingkasan({ pilih }: { pilih: (id: string) => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [online, setOnline] = useState<Online[]>([]);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await authFetch<{ stats: Stats; online: Online[] }>("/api/v1/admin/akspen-dashboard");
      setStats(d.stats);
      setOnline(d.online ?? []);
      setError(false);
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

  return (
    <div>
      {error ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[16px] bg-danger-soft px-4 py-3 ring-1 ring-inset ring-danger/25 dark:bg-danger/15">
          <p role="alert" className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">Statistik belum bisa dimuat.</p>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
        </div>
      ) : null}
      {!stats && !error ? <p className="text-sm text-ink/55 dark:text-white/55">Memuat statistik…</p> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Member Online" nilai={fmt(s.member_online)} sub={`Aktif 24 jam: ${fmt(s.member_aktif_24jam)}`} onClick={() => pilih("member")} />
        <Kartu label="Member Terdaftar" nilai={fmt(s.member_total)} sub={`Baru 7 hari: ${fmt(s.member_baru_7hari)} · Banned: ${fmt(s.member_banned)}`} onClick={() => pilih("member")} />
        <Kartu label="Deteksi Bot" nilai={fmt(s.bot_flag_terbuka)} sub={`Throttle IP aktif: ${fmt(s.throttle_aktif)}`} bahaya={(s.bot_flag_terbuka ?? 0) > 0} />
        <Kartu label="Deteksi Copas" nilai={fmt(s.copas_sinyal_7hari)} sub={`${fmt(s.copas_member_7hari)} member · 7 hari`} bahaya={(s.copas_sinyal_7hari ?? 0) > 0} />
      </div>

      <Judul>Belajar</Judul>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Materi" nilai={fmt(s.materi)} sub={`Komentar 7 hari: ${fmt(s.komentar_7hari)}`} onClick={() => pilih("materi")} />
        <Kartu label="Tes Pemahaman" nilai={fmt(s.tes_percobaan)} sub={`Lulus ${fmt(s.tes_lulus)} (${persenTes}%)`} />
        <Kartu label="Praktik Menunggu" nilai={fmt(s.praktik_menunggu)} sub={`Sudah lulus: ${fmt(s.praktik_lulus)}`} bahaya={(s.praktik_menunggu ?? 0) > 0} onClick={() => pilih("antrean-praktik")} />
        <Kartu label="Badge Terbit" nilai={fmt(s.badge_terbit)} sub={`${fmt(s.jalur_badge)} jalur badge`} onClick={() => pilih("jalur-badge")} />
      </div>

      <Judul>Tanya AI & Lainnya</Judul>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kartu label="Chat AI Hari Ini" nilai={fmt(s.ai_hari_ini)} sub={`7 hari: ${fmt(s.ai_7hari)} dari ${fmt(s.ai_member_7hari)} member`} onClick={() => pilih("ai")} />
        <Kartu label="Kode Akses Aktif" nilai={fmt(s.kode_akses_aktif)} onClick={() => pilih("kode-akses")} />
        <Kartu label="Email Belum Dibaca" nilai={fmt(s.email_belum_dibaca)} bahaya={(s.email_belum_dibaca ?? 0) > 0} onClick={() => pilih("email")} />
        <Kartu label="Pengajuan Menunggu" nilai={fmt(s.pengajuan_menunggu)} sub={`Flag plagiarisme: ${fmt(s.plagiat_flag_terbuka)}`} bahaya={(s.pengajuan_menunggu ?? 0) > 0} onClick={() => pilih("pengajuan")} />
      </div>

      <Judul>Aktif Terakhir</Judul>
      <section className="aks-admin-glass aks-admin-card mt-3 rounded-[20px] p-2">
        {online.length === 0 ? (
          <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">Belum ada aktivitas member 24 jam terakhir.</p>
        ) : (
          <ul className="divide-y divide-ink/[0.06] dark:divide-white/[0.06]">
            {online.map((o, i) => (
              <li key={i} className="flex min-h-[48px] items-center gap-3 px-3 py-2">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink dark:text-white">
                  {o.nama}{o.username ? <span className="font-normal text-ink/50 dark:text-white/50"> @{o.username}</span> : null}
                </span>
                <span className="shrink-0 text-[12px] text-ink/50 dark:text-white/50">
                  {new Date(o.terakhir).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
