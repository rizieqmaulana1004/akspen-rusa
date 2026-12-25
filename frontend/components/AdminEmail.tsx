"use client";

// Panel Email admin AKSPEN RUSA (section "email" di AdminBankData):
// kirim email keluar, kotak masuk, dan penerusan Cloudflare Email
// Routing (destination + rules). Semua data dinamis dari API
// /api/v1/admin/email/* lewat authFetch; tidak ada data contoh.
//
// Tema sama dengan panel admin lain: chrome floating pill/blur
// (.aks-admin-glass), segmented pill Kirim/Inbox/Penerusan, kartu
// kaca rounded besar. Isi email ditampilkan sebagai teks polos
// (tanpa dangerouslySetInnerHTML) supaya email masuk tidak bisa
// menyuntikkan markup ke panel admin.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, authFetch, fetchMe } from "@/lib/api";

type Id = string | number;

interface EmailStatus {
  from?: string | null;
  sending_configured: boolean;
  routing_configured: boolean;
  inbox_configured: boolean;
}

interface EmailMessage {
  id: Id;
  direction: string;
  from_address: string;
  to_address: string;
  subject: string;
  body: string;
  is_read: boolean;
  status: string;
  error?: string | null;
  created_at: string;
}

interface RoutingDestination {
  id: Id;
  email: string;
  verified: boolean;
}

interface RoutingRule {
  id: Id;
  name?: string | null;
  custom_address: string;
  destination: string;
  enabled: boolean;
}

interface EmailRouting {
  configured: boolean;
  error?: string | null;
  destinations: RoutingDestination[];
  rules: RoutingRule[];
}

type TabEmail = "kirim" | "inbox" | "penerusan";

const TAB: { id: TabEmail; label: string }[] = [
  { id: "kirim", label: "Kirim" },
  { id: "inbox", label: "Inbox" },
  { id: "penerusan", label: "Penerusan" },
];

function emailValid(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function formatTanggal(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw || "—";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/**
 * Pesan error yang jelas: kalimat pembuka dari kita + detail asli
 * dari server/Cloudflare apa adanya (message/error/detail), supaya
 * admin tahu persis kenapa Cloudflare menolak, bukan cuma "gagal".
 */
function pesanError(err: unknown, pembuka: string): string {
  const detail: string[] = [];
  if (err instanceof ApiError) {
    const data = err.data ?? {};
    for (const key of ["message", "detail", "cloudflare_error", "error"]) {
      const v = data[key];
      if (typeof v === "string" && v.trim() && !detail.includes(v.trim())) {
        detail.push(v.trim());
      }
    }
    if (detail.length === 0 && err.message && !/^HTTP \d+$/.test(err.message)) {
      detail.push(err.message);
    }
    if (detail.length === 0) detail.push(`Server menjawab HTTP ${err.status}.`);
  } else if (err instanceof Error && err.message) {
    detail.push(err.message);
  }
  return detail.length ? `${pembuka} Detail: ${detail.join(" · ")}` : pembuka;
}

function statusPesan(status: string): { label: string; kelas: string } {
  const s = status.toLowerCase();
  if (s === "sent" || s === "delivered" || s === "received" || s === "ok") {
    return {
      label: s === "received" ? "Diterima" : "Terkirim",
      kelas:
        "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30",
    };
  }
  if (s === "failed" || s === "error" || s === "bounced" || s === "rejected") {
    return {
      label: s === "bounced" ? "Memantul" : "Gagal",
      kelas:
        "bg-danger-soft text-danger ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30",
    };
  }
  if (s === "queued" || s === "pending" || s === "sending") {
    return {
      label: s === "sending" ? "Mengirim" : "Antre",
      kelas:
        "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30",
    };
  }
  return {
    label: status || "—",
    kelas:
      "bg-ink/[0.06] text-ink/60 ring-ink/10 dark:bg-white/[0.08] dark:text-white/65 dark:ring-white/15",
  };
}

function ChipStatus({ status }: { status: string }) {
  const { label, kelas } = statusPesan(status);
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ring-1 ring-inset ${kelas}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function ChipSiap({ label, siap }: { label: string; siap: boolean }) {
  return (
    <span
      className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold ring-1 ring-inset backdrop-blur ${
        siap
          ? "bg-success-soft/80 text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30"
          : "bg-warning-soft/80 text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30"
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}: {siap ? "Siap" : "Belum diatur"}
    </span>
  );
}

function Banner({
  jenis,
  children,
}: {
  jenis: "error" | "peringatan" | "sukses";
  children: React.ReactNode;
}) {
  const kelas =
    jenis === "error"
      ? "bg-danger-soft text-danger ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30"
      : jenis === "peringatan"
        ? "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30"
        : "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30";
  return (
    <p
      role={jenis === "sukses" ? "status" : "alert"}
      className={`aks-alert mt-4 rounded-[20px] px-4 py-3 text-sm font-semibold leading-6 ring-1 ring-inset backdrop-blur ${kelas}`}
    >
      {children}
    </p>
  );
}

function JudulSeksi({
  id,
  judul,
  keterangan,
  aksi,
}: {
  id: string;
  judul: string;
  keterangan?: string;
  aksi?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2
          id={id}
          className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
        >
          {judul}
        </h2>
        <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
        {keterangan ? (
          <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
            {keterangan}
          </p>
        ) : null}
      </div>
      {aksi}
    </div>
  );
}

function TombolMuatUlang({
  onClick,
  sibuk,
}: {
  onClick: () => void;
  sibuk: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={sibuk}
      className="aks-btn-secondary aks-btn-sm shrink-0"
    >
      {sibuk ? <span aria-hidden="true" className="aks-spinner" /> : null}
      Muat ulang
    </button>
  );
}

function KeadaanKosong({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-5 rounded-[20px] border border-ink/10 bg-white/45 px-4 py-8 text-center text-sm leading-6 text-ink/55 backdrop-blur dark:border-white/10 dark:bg-black/20 dark:text-white/55">
      {children}
    </p>
  );
}

const KELAS_KARTU = "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const KELAS_BARIS =
  "rounded-[20px] border border-ink/10 bg-white/45 backdrop-blur transition-colors duration-200 hover:bg-ice-soft/50 dark:border-white/10 dark:bg-black/20 dark:hover:bg-white/[0.05]";

export function AdminEmail() {
  const [tab, setTab] = useState<TabEmail>("kirim");
  // Setting Cloudflare (status + Penerusan) hanya Super User.
  const [isSuper, setIsSuper] = useState(false);
  useEffect(() => {
    let hidup = true;
    fetchMe().then((u) => { if (hidup) setIsSuper(u.role === "super_admin"); }).catch(() => {});
    return () => { hidup = false; };
  }, []);
  const [notice, setNotice] = useState("");

  // Status konfigurasi
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [statusSibuk, setStatusSibuk] = useState(true);
  const [statusError, setStatusError] = useState("");

  // Kirim + riwayat keluar
  const [ke, setKe] = useState("");
  const [subjek, setSubjek] = useState("");
  const [isi, setIsi] = useState("");
  const [mengirim, setMengirim] = useState(false);
  const [kirimError, setKirimError] = useState("");
  const [terkirim, setTerkirim] = useState<EmailMessage[]>([]);
  const [terkirimSibuk, setTerkirimSibuk] = useState(false);
  const [terkirimError, setTerkirimError] = useState("");
  const [terbukaOut, setTerbukaOut] = useState<Id | null>(null);

  // Inbox
  const [inbox, setInbox] = useState<EmailMessage[]>([]);
  const [inboxSibuk, setInboxSibuk] = useState(false);
  const [inboxError, setInboxError] = useState("");
  const [inboxAksiError, setInboxAksiError] = useState("");
  const [terbukaIn, setTerbukaIn] = useState<Id | null>(null);
  const [bacaSibukId, setBacaSibukId] = useState<Id | null>(null);

  // Penerusan Cloudflare
  const [routing, setRouting] = useState<EmailRouting | null>(null);
  const [routingSibuk, setRoutingSibuk] = useState(false);
  const [routingError, setRoutingError] = useState("");
  const [routingAksiError, setRoutingAksiError] = useState("");
  const [routingSibukAksi, setRoutingSibukAksi] = useState("");
  const [destBaru, setDestBaru] = useState("");
  const [aturanAlamat, setAturanAlamat] = useState("");
  const [aturanTujuan, setAturanTujuan] = useState("");
  const [editAturanId, setEditAturanId] = useState<Id | null>(null);
  const [editAlamat, setEditAlamat] = useState("");
  const [editTujuan, setEditTujuan] = useState("");
  const [konfirmasiHapus, setKonfirmasiHapus] = useState("");

  const termuat = useRef({ out: false, inbox: false, routing: false });
  const belumDibaca = inbox.filter((m) => !m.is_read).length;

  const muatStatus = useCallback(async () => {
    setStatusSibuk(true);
    setStatusError("");
    try {
      setStatus(await authFetch<EmailStatus>("/api/v1/admin/email/status"));
    } catch (err) {
      setStatusError(pesanError(err, "Status email belum bisa dimuat."));
    } finally {
      setStatusSibuk(false);
    }
  }, []);

  const muatTerkirim = useCallback(async () => {
    setTerkirimSibuk(true);
    setTerkirimError("");
    try {
      const data = await authFetch<{ messages: EmailMessage[] }>(
        "/api/v1/admin/email/messages?direction=out",
      );
      setTerkirim(data.messages ?? []);
      termuat.current.out = true;
    } catch (err) {
      setTerkirimError(pesanError(err, "Riwayat email terkirim belum bisa dimuat."));
    } finally {
      setTerkirimSibuk(false);
    }
  }, []);

  const muatInbox = useCallback(async () => {
    setInboxSibuk(true);
    setInboxError("");
    try {
      const data = await authFetch<{ messages: EmailMessage[] }>(
        "/api/v1/admin/email/messages?direction=in",
      );
      setInbox(data.messages ?? []);
      termuat.current.inbox = true;
    } catch (err) {
      setInboxError(pesanError(err, "Kotak masuk belum bisa dimuat."));
    } finally {
      setInboxSibuk(false);
    }
  }, []);

  const muatRouting = useCallback(async () => {
    setRoutingSibuk(true);
    setRoutingError("");
    try {
      const data = await authFetch<EmailRouting>("/api/v1/admin/email/routing");
      setRouting({
        configured: data.configured === true,
        error: data.error ?? null,
        destinations: data.destinations ?? [],
        rules: data.rules ?? [],
      });
      termuat.current.routing = true;
    } catch (err) {
      setRoutingError(
        pesanError(err, "Data penerusan Cloudflare belum bisa dimuat."),
      );
    } finally {
      setRoutingSibuk(false);
    }
  }, []);

  useEffect(() => {
    if (isSuper) void muatStatus();
    void muatTerkirim();
    // Inbox dimuat diam-diam sejak awal supaya badge belum-dibaca
    // di segmented pill akurat; errornya baru tampil di tab Inbox.
    void muatInbox();
  }, [isSuper, muatStatus, muatTerkirim, muatInbox]);

  useEffect(() => {
    if (tab === "penerusan" && !termuat.current.routing) void muatRouting();
    if (tab === "inbox" && !termuat.current.inbox && !inboxSibuk) void muatInbox();
    if (tab === "kirim" && !termuat.current.out && !terkirimSibuk) void muatTerkirim();
    // inboxSibuk/terkirimSibuk sengaja tidak jadi dependensi:
    // pemuatan awal sudah jalan di efek mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, muatRouting, muatInbox, muatTerkirim]);

  // Tujuan aturan baru mengikuti destination yang ada.
  useEffect(() => {
    const dests = routing?.destinations ?? [];
    if (dests.length === 0) return;
    if (!dests.some((d) => d.email === aturanTujuan)) {
      setAturanTujuan((dests.find((d) => d.verified) ?? dests[0]).email);
    }
  }, [routing, aturanTujuan]);

  const kirimEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice("");
    setKirimError("");
    const tujuan = ke.trim();
    if (!emailValid(tujuan)) {
      setKirimError("Alamat email tujuan belum valid. Cek lagi penulisannya.");
      return;
    }
    if (!subjek.trim()) {
      setKirimError("Subjek wajib diisi.");
      return;
    }
    if (!isi.trim()) {
      setKirimError("Isi email wajib diisi.");
      return;
    }
    setMengirim(true);
    try {
      const data = await authFetch<{ message?: EmailMessage | string }>(
        "/api/v1/admin/email/send",
        {
          method: "POST",
          body: JSON.stringify({
            to: tujuan,
            subject: subjek.trim(),
            body: isi,
          }),
        },
      );
      const pesanBalasan =
        typeof data?.message === "string" && data.message.trim()
          ? data.message.trim()
          : `Email terkirim ke ${tujuan}.`;
      setNotice(pesanBalasan);
      setKe("");
      setSubjek("");
      setIsi("");
      await muatTerkirim();
    } catch (err) {
      setKirimError(
        pesanError(err, `Email ke ${tujuan} gagal dikirim lewat Cloudflare.`),
      );
      // Kegagalan pun biasanya tercatat di riwayat; segarkan.
      void muatTerkirim();
    } finally {
      setMengirim(false);
    }
  };

  const tandaiBaca = async (pesan: EmailMessage, isRead: boolean) => {
    setInboxAksiError("");
    setBacaSibukId(pesan.id);
    setInbox((prev) =>
      prev.map((m) => (m.id === pesan.id ? { ...m, is_read: isRead } : m)),
    );
    try {
      await authFetch(
        `/api/v1/admin/email/messages/${encodeURIComponent(String(pesan.id))}/read`,
        { method: "PATCH", body: JSON.stringify({ is_read: isRead }) },
      );
    } catch (err) {
      setInbox((prev) =>
        prev.map((m) =>
          m.id === pesan.id ? { ...m, is_read: pesan.is_read } : m,
        ),
      );
      setInboxAksiError(
        pesanError(err, "Tanda dibaca gagal diubah."),
      );
    } finally {
      setBacaSibukId(null);
    }
  };

  const bukaInbox = (pesan: EmailMessage) => {
    if (terbukaIn === pesan.id) {
      setTerbukaIn(null);
      return;
    }
    setTerbukaIn(pesan.id);
    if (!pesan.is_read) void tandaiBaca(pesan, true);
  };

  const balas = (pesan: EmailMessage) => {
    setKe(pesan.from_address);
    setSubjek(
      /^re:/i.test(pesan.subject.trim())
        ? pesan.subject
        : `Re: ${pesan.subject || "(tanpa subjek)"}`,
    );
    setKirimError("");
    setTab("kirim");
  };

  /** Jalankan mutasi routing lalu muat ulang daftar dari Cloudflare. */
  const aksiRouting = async (
    kunci: string,
    pembukaGagal: string,
    sukses: string,
    jalan: () => Promise<unknown>,
  ) => {
    setNotice("");
    setRoutingAksiError("");
    setRoutingSibukAksi(kunci);
    try {
      await jalan();
      setKonfirmasiHapus("");
      await muatRouting();
      setNotice(sukses);
      return true;
    } catch (err) {
      setRoutingAksiError(pesanError(err, pembukaGagal));
      return false;
    } finally {
      setRoutingSibukAksi("");
    }
  };

  const tambahDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = destBaru.trim();
    if (!emailValid(email)) {
      setRoutingAksiError("Alamat email destination belum valid.");
      return;
    }
    const ok = await aksiRouting(
      "dest-tambah",
      `Destination ${email} gagal ditambahkan ke Cloudflare.`,
      `Destination ${email} ditambahkan. Cloudflare mengirim email verifikasi ke alamat itu; klik tautan di dalamnya supaya statusnya terverifikasi.`,
      () =>
        authFetch("/api/v1/admin/email/routing/destinations", {
          method: "POST",
          body: JSON.stringify({ email }),
        }),
    );
    if (ok) setDestBaru("");
  };

  const hapusDestination = (dest: RoutingDestination) =>
    aksiRouting(
      `dest-hapus-${dest.id}`,
      `Destination ${dest.email} gagal dihapus dari Cloudflare.`,
      `Destination ${dest.email} dihapus.`,
      () =>
        authFetch(
          `/api/v1/admin/email/routing/destinations/${encodeURIComponent(String(dest.id))}`,
          { method: "DELETE" },
        ),
    );

  const tambahAturan = async (e: React.FormEvent) => {
    e.preventDefault();
    const alamat = aturanAlamat.trim();
    const tujuan = aturanTujuan.trim();
    if (!emailValid(alamat)) {
      setRoutingAksiError(
        "Alamat penerusan belum valid. Tulis alamat lengkap, contoh halo@domainmu.id.",
      );
      return;
    }
    if (!emailValid(tujuan)) {
      setRoutingAksiError("Pilih atau tulis email destination tujuan dulu.");
      return;
    }
    const ok = await aksiRouting(
      "aturan-tambah",
      `Aturan penerusan ${alamat} gagal dibuat di Cloudflare.`,
      `Aturan penerusan ${alamat} ke ${tujuan} dibuat dan aktif.`,
      () =>
        authFetch("/api/v1/admin/email/routing/rules", {
          method: "POST",
          body: JSON.stringify({ custom_address: alamat, destination: tujuan }),
        }),
    );
    if (ok) setAturanAlamat("");
  };

  const simpanAturan = async (aturan: RoutingRule) => {
    const alamat = editAlamat.trim();
    const tujuan = editTujuan.trim();
    if (!emailValid(alamat) || !emailValid(tujuan)) {
      setRoutingAksiError("Alamat penerusan dan destination harus email yang valid.");
      return;
    }
    const ok = await aksiRouting(
      `aturan-simpan-${aturan.id}`,
      `Aturan penerusan ${aturan.custom_address} gagal diubah di Cloudflare.`,
      `Aturan penerusan ${alamat} ke ${tujuan} disimpan.`,
      () =>
        authFetch(
          `/api/v1/admin/email/routing/rules/${encodeURIComponent(String(aturan.id))}`,
          {
            method: "PUT",
            body: JSON.stringify({
              custom_address: alamat,
              destination: tujuan,
              enabled: aturan.enabled,
            }),
          },
        ),
    );
    if (ok) setEditAturanId(null);
  };

  const toggleAturan = async (aturan: RoutingRule) => {
    const berikutnya = !aturan.enabled;
    setRouting((prev) =>
      prev
        ? {
            ...prev,
            rules: prev.rules.map((r) =>
              r.id === aturan.id ? { ...r, enabled: berikutnya } : r,
            ),
          }
        : prev,
    );
    const ok = await aksiRouting(
      `aturan-toggle-${aturan.id}`,
      `Aturan penerusan ${aturan.custom_address} gagal ${berikutnya ? "diaktifkan" : "dinonaktifkan"} di Cloudflare.`,
      `Aturan penerusan ${aturan.custom_address} ${berikutnya ? "diaktifkan" : "dinonaktifkan"}.`,
      () =>
        authFetch(
          `/api/v1/admin/email/routing/rules/${encodeURIComponent(String(aturan.id))}`,
          {
            method: "PUT",
            body: JSON.stringify({
              custom_address: aturan.custom_address,
              destination: aturan.destination,
              enabled: berikutnya,
            }),
          },
        ),
    );
    if (!ok) void muatRouting();
  };

  const hapusAturan = (aturan: RoutingRule) =>
    aksiRouting(
      `aturan-hapus-${aturan.id}`,
      `Aturan penerusan ${aturan.custom_address} gagal dihapus dari Cloudflare.`,
      `Aturan penerusan ${aturan.custom_address} dihapus.`,
      () =>
        authFetch(
          `/api/v1/admin/email/routing/rules/${encodeURIComponent(String(aturan.id))}`,
          { method: "DELETE" },
        ),
    );

  const kirimNonaktif = status !== null && !status.sending_configured;
  const routingNonaktif = routing !== null && !routing.configured;
  const destinations = routing?.destinations ?? [];
  const rules = routing?.rules ?? [];

  const pilihanTujuan = (nilai: string, ubah: (v: string) => void, id: string) =>
    destinations.length > 0 ? (
      <select
        id={id}
        value={nilai}
        onChange={(e) => ubah(e.target.value)}
        disabled={routingNonaktif}
        className="aks-input"
      >
        {destinations.every((d) => d.email !== nilai) && nilai ? (
          <option value={nilai}>{nilai}</option>
        ) : null}
        {destinations.map((d) => (
          <option key={String(d.id)} value={d.email}>
            {d.email}
            {d.verified ? "" : " (belum terverifikasi)"}
          </option>
        ))}
      </select>
    ) : (
      <input
        id={id}
        type="email"
        value={nilai}
        onChange={(e) => ubah(e.target.value)}
        disabled={routingNonaktif}
        placeholder="tujuan@emailmu.com"
        className="aks-input"
      />
    );

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
        Kirim email resmi AKSPEN RUSA, baca email yang masuk, dan atur
        penerusan alamat domain lewat Cloudflare Email Routing.
      </p>

      {/* Status konfigurasi Cloudflare: hanya Super User */}
      {isSuper ? (
      <section aria-labelledby="email-status" className={KELAS_KARTU}>
        <JudulSeksi
          id="email-status"
          judul="Status Email"
          keterangan={
            status?.from
              ? `Email keluar dikirim dari ${status.from}.`
              : "Alamat pengirim email keluar."
          }
          aksi={<TombolMuatUlang onClick={() => void muatStatus()} sibuk={statusSibuk} />}
        />
        {statusError ? <Banner jenis="error">{statusError}</Banner> : null}
        {statusSibuk && !status ? (
          <p className="mt-4 text-sm text-ink/55 dark:text-white/55">
            Memuat status email…
          </p>
        ) : status ? (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <ChipSiap label="Pengiriman" siap={status.sending_configured} />
              <ChipSiap label="Kotak masuk" siap={status.inbox_configured} />
              <ChipSiap label="Penerusan" siap={status.routing_configured} />
            </div>
            {!status.sending_configured ||
            !status.inbox_configured ||
            !status.routing_configured ? (
              <Banner jenis="peringatan">
                {[
                  !status.sending_configured ? "pengiriman" : null,
                  !status.inbox_configured ? "kotak masuk" : null,
                  !status.routing_configured ? "penerusan Cloudflare" : null,
                ]
                  .filter(Boolean)
                  .join(", ")}{" "}
                belum dikonfigurasi di server, jadi bagian itu belum bisa
                dipakai. Selesaikan konfigurasi Cloudflare Email di server,
                lalu muat ulang halaman ini.
              </Banner>
            ) : null}
          </>
        ) : null}
      </section>
      ) : null}

      {notice ? (
        <div aria-live="polite">
          <Banner jenis="sukses">{notice}</Banner>
        </div>
      ) : null}

      {/* Segmented pill Kirim / Inbox / Penerusan */}
      <div
        role="tablist"
        aria-label="Bagian Email"
        className="aks-admin-glass flex rounded-full p-1.5"
      >
        {TAB.filter((t) => isSuper || t.id !== "penerusan").map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`relative flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm transition-colors duration-200 ${
              tab === t.id
                ? "bg-ice-calm font-bold text-white shadow-lift dark:bg-ice-calmDark"
                : "font-semibold text-ink/65 hover:bg-ink/[0.04] hover:text-ink dark:text-white/65 dark:hover:bg-white/[0.05] dark:hover:text-white"
            }`}
          >
            {t.label}
            {t.id === "inbox" && belumDibaca > 0 ? (
              <span
                aria-label={`${belumDibaca} belum dibaca`}
                className={`inline-flex min-h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                  tab === "inbox"
                    ? "bg-white text-ice-deep"
                    : "bg-ice-calm text-white dark:bg-ice-calmDark"
                }`}
              >
                {belumDibaca}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div key={tab} className="aks-panel-in space-y-4">
        {tab === "kirim" ? (
          <>
            <section aria-labelledby="email-kirim" className={KELAS_KARTU}>
              <JudulSeksi
                id="email-kirim"
                judul="Kirim Email"
                keterangan={
                  status?.from
                    ? `Dari ${status.from} ke alamat tujuan.`
                    : "Tulis email keluar untuk member atau pihak lain."
                }
              />
              {kirimNonaktif ? (
                <Banner jenis="peringatan">
                  Pengiriman belum dikonfigurasi di server, jadi email belum
                  bisa dikirim dari sini.
                </Banner>
              ) : null}
              {kirimError ? <Banner jenis="error">{kirimError}</Banner> : null}
              <form onSubmit={kirimEmail} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="email-ke" className="aks-label">
                    Ke
                  </label>
                  <input
                    id="email-ke"
                    type="email"
                    value={ke}
                    onChange={(e) => setKe(e.target.value)}
                    disabled={kirimNonaktif || mengirim}
                    placeholder="nama@email.com"
                    autoComplete="email"
                    className="aks-input"
                  />
                </div>
                <div>
                  <label htmlFor="email-subjek" className="aks-label">
                    Subjek
                  </label>
                  <input
                    id="email-subjek"
                    type="text"
                    value={subjek}
                    onChange={(e) => setSubjek(e.target.value)}
                    disabled={kirimNonaktif || mengirim}
                    placeholder="Subjek email"
                    className="aks-input"
                  />
                </div>
                <div>
                  <label htmlFor="email-isi" className="aks-label">
                    Isi email
                  </label>
                  <textarea
                    id="email-isi"
                    value={isi}
                    onChange={(e) => setIsi(e.target.value)}
                    disabled={kirimNonaktif || mengirim}
                    rows={8}
                    placeholder="Tulis isi email di sini…"
                    className="aks-input resize-y leading-6"
                  />
                </div>
                <button
                  type="submit"
                  disabled={kirimNonaktif || mengirim}
                  className="aks-btn-primary w-full sm:w-auto"
                >
                  {mengirim ? (
                    <span aria-hidden="true" className="aks-spinner" />
                  ) : null}
                  {mengirim ? "Mengirim…" : "Kirim Email"}
                </button>
              </form>
            </section>

            <section aria-labelledby="email-riwayat" className={KELAS_KARTU}>
              <JudulSeksi
                id="email-riwayat"
                judul="Riwayat Terkirim"
                keterangan="Email keluar terakhir beserta status kirimnya. Klik baris untuk membaca isinya."
                aksi={
                  <TombolMuatUlang
                    onClick={() => void muatTerkirim()}
                    sibuk={terkirimSibuk}
                  />
                }
              />
              {terkirimError ? (
                <Banner jenis="error">{terkirimError}</Banner>
              ) : null}
              {terkirimSibuk && terkirim.length === 0 ? (
                <p className="mt-5 text-sm text-ink/55 dark:text-white/55">
                  Memuat riwayat terkirim…
                </p>
              ) : terkirim.length === 0 && !terkirimError ? (
                <KeadaanKosong>
                  Belum ada email terkirim. Email pertama yang kamu kirim
                  akan muncul di sini.
                </KeadaanKosong>
              ) : (
                <ul className="aks-stagger mt-5 max-h-[480px] space-y-2 overflow-y-auto overscroll-contain pr-1">
                  {terkirim.map((m) => (
                    <li key={String(m.id)} className={KELAS_BARIS}>
                      <button
                        type="button"
                        onClick={() =>
                          setTerbukaOut(terbukaOut === m.id ? null : m.id)
                        }
                        aria-expanded={terbukaOut === m.id}
                        className="flex min-h-[52px] w-full items-center gap-3 rounded-[20px] px-4 py-3 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-ink dark:text-white">
                            {m.subject || "(tanpa subjek)"}
                          </span>
                          <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                            Ke {m.to_address} · {formatTanggal(m.created_at)}
                          </span>
                        </span>
                        <ChipStatus status={m.status} />
                      </button>
                      {terbukaOut === m.id ? (
                        <div className="border-t border-ink/[0.07] px-4 py-3 dark:border-white/[0.07]">
                          {m.error ? (
                            <p className="mb-2 text-sm font-semibold leading-6 text-danger dark:text-danger-bright">
                              Error: {m.error}
                            </p>
                          ) : null}
                          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink/80 dark:text-white/80">
                            {m.body || "(isi kosong)"}
                          </p>
                        </div>
                      ) : m.error ? (
                        <p className="truncate px-4 pb-3 text-[13px] font-semibold text-danger dark:text-danger-bright">
                          Error: {m.error}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}

        {tab === "inbox" ? (
          <section aria-labelledby="email-inbox" className={KELAS_KARTU}>
            <JudulSeksi
              id="email-inbox"
              judul="Kotak Masuk"
              keterangan={
                belumDibaca > 0
                  ? `${belumDibaca} email belum dibaca. Klik email untuk membacanya; membuka email otomatis menandainya sudah dibaca.`
                  : "Email yang masuk ke alamat domain. Klik email untuk membacanya."
              }
              aksi={
                <TombolMuatUlang onClick={() => void muatInbox()} sibuk={inboxSibuk} />
              }
            />
            {status && !status.inbox_configured ? (
              <Banner jenis="peringatan">
                Kotak masuk belum dikonfigurasi di server. Email masuk baru
                belum akan tercatat di sini sampai konfigurasinya selesai.
              </Banner>
            ) : null}
            {inboxError ? <Banner jenis="error">{inboxError}</Banner> : null}
            {inboxAksiError ? (
              <Banner jenis="error">{inboxAksiError}</Banner>
            ) : null}
            {inboxSibuk && inbox.length === 0 ? (
              <p className="mt-5 text-sm text-ink/55 dark:text-white/55">
                Memuat kotak masuk…
              </p>
            ) : inbox.length === 0 && !inboxError ? (
              <KeadaanKosong>
                Kotak masuk masih kosong. Email yang masuk ke alamat domain
                akan muncul di sini.
              </KeadaanKosong>
            ) : (
              <ul className="aks-stagger mt-5 max-h-[560px] space-y-2 overflow-y-auto overscroll-contain pr-1">
                {inbox.map((m) => {
                  const terbuka = terbukaIn === m.id;
                  return (
                    <li key={String(m.id)} className={KELAS_BARIS}>
                      <button
                        type="button"
                        onClick={() => bukaInbox(m)}
                        aria-expanded={terbuka}
                        className="flex min-h-[52px] w-full items-start gap-3 rounded-[20px] px-4 py-3 text-left"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${
                            m.is_read ? "bg-ink/15 dark:bg-white/15" : "bg-ice-calm dark:bg-ice"
                          }`}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-[15px] text-ink dark:text-white ${
                              m.is_read ? "font-medium" : "font-bold"
                            }`}
                          >
                            {m.subject || "(tanpa subjek)"}
                            {!m.is_read ? (
                              <span className="sr-only"> (belum dibaca)</span>
                            ) : null}
                          </span>
                          <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                            Dari {m.from_address}
                            {m.to_address ? ` ke ${m.to_address}` : ""} ·{" "}
                            {formatTanggal(m.created_at)}
                          </span>
                          {!terbuka && m.body ? (
                            <span className="mt-0.5 block truncate text-[13px] text-ink/45 dark:text-white/45">
                              {m.body.replace(/\s+/g, " ").slice(0, 140)}
                            </span>
                          ) : null}
                        </span>
                      </button>
                      {terbuka ? (
                        <div className="border-t border-ink/[0.07] px-4 py-3 dark:border-white/[0.07]">
                          {m.error ? (
                            <p className="mb-2 text-sm font-semibold leading-6 text-danger dark:text-danger-bright">
                              Error: {m.error}
                            </p>
                          ) : null}
                          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink/80 dark:text-white/80">
                            {m.body || "(isi kosong)"}
                          </p>
                          <div className="mt-4 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => balas(m)}
                              className="aks-btn-primary aks-btn-sm"
                            >
                              Balas
                            </button>
                            <button
                              type="button"
                              onClick={() => void tandaiBaca(m, !m.is_read)}
                              disabled={bacaSibukId === m.id}
                              className="aks-btn-secondary aks-btn-sm"
                            >
                              {bacaSibukId === m.id ? (
                                <span aria-hidden="true" className="aks-spinner" />
                              ) : null}
                              {m.is_read
                                ? "Tandai belum dibaca"
                                : "Tandai sudah dibaca"}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}

        {tab === "penerusan" && isSuper ? (
          <>
            {routingError ? (
              <section className={KELAS_KARTU}>
                <JudulSeksi
                  id="email-penerusan-error"
                  judul="Penerusan Cloudflare"
                  aksi={
                    <TombolMuatUlang
                      onClick={() => void muatRouting()}
                      sibuk={routingSibuk}
                    />
                  }
                />
                <Banner jenis="error">{routingError}</Banner>
              </section>
            ) : null}
            {routing && !routing.configured ? (
              <Banner jenis="peringatan">
                Penerusan belum terhubung ke Cloudflare Email Routing, jadi
                destination dan aturan belum bisa diubah dari sini.
                {routing.error ? ` Detail dari Cloudflare: ${routing.error}` : ""}{" "}
                Selesaikan konfigurasi Cloudflare di server, lalu muat ulang.
              </Banner>
            ) : routing?.error ? (
              <Banner jenis="error">
                Cloudflare mengembalikan error saat memuat penerusan:{" "}
                {routing.error}
              </Banner>
            ) : null}
            {routingAksiError ? (
              <Banner jenis="error">{routingAksiError}</Banner>
            ) : null}

            <section aria-labelledby="email-destination" className={KELAS_KARTU}>
              <JudulSeksi
                id="email-destination"
                judul="Alamat Tujuan (Destination)"
                keterangan="Email pribadi yang menerima terusan. Cloudflare mengirim email verifikasi ke tiap destination; alamat baru bisa dipakai setelah tautan verifikasinya diklik."
                aksi={
                  <TombolMuatUlang
                    onClick={() => void muatRouting()}
                    sibuk={routingSibuk}
                  />
                }
              />
              {routingSibuk && !routing ? (
                <p className="mt-5 text-sm text-ink/55 dark:text-white/55">
                  Memuat destination dari Cloudflare…
                </p>
              ) : destinations.length === 0 && !routingError ? (
                <KeadaanKosong>
                  Belum ada destination. Tambahkan email tujuan di bawah,
                  lalu verifikasi dari kotak masuk email itu.
                </KeadaanKosong>
              ) : (
                <ul className="aks-stagger mt-5 space-y-2">
                  {destinations.map((d) => (
                    <li
                      key={String(d.id)}
                      className={`${KELAS_BARIS} flex flex-wrap items-center gap-3 px-4 py-3`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-ink dark:text-white">
                          {d.email}
                        </span>
                        {!d.verified ? (
                          <span className="block text-[13px] leading-5 text-warning dark:text-warning-bright">
                            Menunggu verifikasi: klik tautan di email dari
                            Cloudflare yang dikirim ke alamat ini.
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ring-1 ring-inset ${
                          d.verified
                            ? "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30"
                            : "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30"
                        }`}
                      >
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                        {d.verified ? "Terverifikasi" : "Belum terverifikasi"}
                      </span>
                      {konfirmasiHapus === `dest:${d.id}` ? (
                        <span className="flex shrink-0 flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={routingSibukAksi !== ""}
                            onClick={() => void hapusDestination(d)}
                            className="aks-btn-danger aks-btn-sm"
                          >
                            {routingSibukAksi === `dest-hapus-${d.id}` ? (
                              <span aria-hidden="true" className="aks-spinner" />
                            ) : null}
                            Yakin hapus?
                          </button>
                          <button
                            type="button"
                            onClick={() => setKonfirmasiHapus("")}
                            className="aks-btn-ghost aks-btn-sm"
                          >
                            Batal
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={routingNonaktif || routingSibukAksi !== ""}
                          onClick={() => setKonfirmasiHapus(`dest:${d.id}`)}
                          className="aks-btn-danger aks-btn-sm shrink-0"
                        >
                          Hapus
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form
                onSubmit={tambahDestination}
                className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <div className="min-w-0 flex-1">
                  <label htmlFor="dest-baru" className="aks-label">
                    Tambah destination
                  </label>
                  <input
                    id="dest-baru"
                    type="email"
                    value={destBaru}
                    onChange={(e) => setDestBaru(e.target.value)}
                    disabled={routingNonaktif || routingSibukAksi !== ""}
                    placeholder="nama@emailpribadi.com"
                    className="aks-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={routingNonaktif || routingSibukAksi !== ""}
                  className="aks-btn-primary shrink-0"
                >
                  {routingSibukAksi === "dest-tambah" ? (
                    <span aria-hidden="true" className="aks-spinner" />
                  ) : null}
                  Tambah
                </button>
              </form>
            </section>

            <section aria-labelledby="email-aturan" className={KELAS_KARTU}>
              <JudulSeksi
                id="email-aturan"
                judul="Aturan Penerusan"
                keterangan="Alamat di domainmu diteruskan ke destination. Contoh: halo@domainmu.id diteruskan ke email pribadi admin."
              />
              {routingSibuk && !routing ? (
                <p className="mt-5 text-sm text-ink/55 dark:text-white/55">
                  Memuat aturan dari Cloudflare…
                </p>
              ) : rules.length === 0 && !routingError ? (
                <KeadaanKosong>
                  Belum ada aturan penerusan. Buat aturan pertama di bawah
                  setelah destination terverifikasi.
                </KeadaanKosong>
              ) : (
                <ul className="aks-stagger mt-5 space-y-2">
                  {rules.map((r) => (
                    <li key={String(r.id)} className={`${KELAS_BARIS} px-4 py-3`}>
                      {editAturanId === r.id ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor={`edit-alamat-${r.id}`}
                                className="aks-label"
                              >
                                Alamat penerusan
                              </label>
                              <input
                                id={`edit-alamat-${r.id}`}
                                type="email"
                                value={editAlamat}
                                onChange={(e) => setEditAlamat(e.target.value)}
                                className="aks-input"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-tujuan-${r.id}`}
                                className="aks-label"
                              >
                                Diteruskan ke
                              </label>
                              {pilihanTujuan(
                                editTujuan,
                                setEditTujuan,
                                `edit-tujuan-${r.id}`,
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={routingSibukAksi !== ""}
                              onClick={() => void simpanAturan(r)}
                              className="aks-btn-primary aks-btn-sm"
                            >
                              {routingSibukAksi === `aturan-simpan-${r.id}` ? (
                                <span aria-hidden="true" className="aks-spinner" />
                              ) : null}
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditAturanId(null)}
                              className="aks-btn-ghost aks-btn-sm"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold text-ink dark:text-white">
                              {r.custom_address}
                              {r.name ? (
                                <span className="font-medium text-ink/50 dark:text-white/50">
                                  {" "}
                                  · {r.name}
                                </span>
                              ) : null}
                            </span>
                            <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                              Diteruskan ke {r.destination}
                              {r.enabled ? "" : " · sedang nonaktif"}
                            </span>
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={r.enabled}
                            aria-label={`Aturan ${r.custom_address} ${r.enabled ? "aktif" : "nonaktif"}`}
                            disabled={routingNonaktif || routingSibukAksi !== ""}
                            onClick={() => void toggleAturan(r)}
                            className={`relative h-8 w-[52px] shrink-0 rounded-full ring-1 ring-inset transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${
                              r.enabled
                                ? "bg-ice-calm ring-ice-calm/30 dark:bg-ice-calmDark"
                                : "bg-ink/10 ring-ink/10 dark:bg-white/10 dark:ring-white/15"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all duration-200 ${
                                r.enabled ? "left-[24px]" : "left-1"
                              }`}
                            />
                          </button>
                          <span className="flex shrink-0 flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={routingNonaktif || routingSibukAksi !== ""}
                              onClick={() => {
                                setEditAturanId(r.id);
                                setEditAlamat(r.custom_address);
                                setEditTujuan(r.destination);
                                setKonfirmasiHapus("");
                              }}
                              className="aks-btn-secondary aks-btn-sm"
                            >
                              Ubah
                            </button>
                            {konfirmasiHapus === `rule:${r.id}` ? (
                              <>
                                <button
                                  type="button"
                                  disabled={routingSibukAksi !== ""}
                                  onClick={() => void hapusAturan(r)}
                                  className="aks-btn-danger aks-btn-sm"
                                >
                                  {routingSibukAksi === `aturan-hapus-${r.id}` ? (
                                    <span aria-hidden="true" className="aks-spinner" />
                                  ) : null}
                                  Yakin hapus?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setKonfirmasiHapus("")}
                                  className="aks-btn-ghost aks-btn-sm"
                                >
                                  Batal
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={routingNonaktif || routingSibukAksi !== ""}
                                onClick={() => setKonfirmasiHapus(`rule:${r.id}`)}
                                className="aks-btn-danger aks-btn-sm"
                              >
                                Hapus
                              </button>
                            )}
                          </span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={tambahAturan} className="mt-5 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="aturan-alamat" className="aks-label">
                      Alamat penerusan baru
                    </label>
                    <input
                      id="aturan-alamat"
                      type="email"
                      value={aturanAlamat}
                      onChange={(e) => setAturanAlamat(e.target.value)}
                      disabled={routingNonaktif || routingSibukAksi !== ""}
                      placeholder="halo@domainmu.id"
                      className="aks-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="aturan-tujuan" className="aks-label">
                      Diteruskan ke
                    </label>
                    {pilihanTujuan(aturanTujuan, setAturanTujuan, "aturan-tujuan")}
                  </div>
                </div>
                {destinations.length === 0 ? (
                  <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
                    Belum ada destination; tambahkan dan verifikasi dulu di
                    bagian atas supaya aturan bisa dibuat.
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={routingNonaktif || routingSibukAksi !== ""}
                  className="aks-btn-primary"
                >
                  {routingSibukAksi === "aturan-tambah" ? (
                    <span aria-hidden="true" className="aks-spinner" />
                  ) : null}
                  Buat Aturan
                </button>
              </form>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
