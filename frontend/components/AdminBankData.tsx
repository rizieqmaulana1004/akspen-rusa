"use client";

// Panel Admin AKSPEN RUSA di /admin: layout sidebar kayak Studio
// (Rizieq, 2026-12-25 "panel admin di bikin sidebar aja biar rapih").
// PC sidebar melayang blur kiri, klik item tampil section itu saja;
// HP sidebar drawer melayang dari kiri (bukan navbar chip).
// Semua 15 section dinamis dari server (audit 2026-12-25:
// tidak ada lagi section contoh/statis).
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
import { AdminCreateAccount } from "@/components/AdminCreateAccount";
import { AdminAkspenMateri } from "@/components/AdminAkspen";
import { AdminAntreanPraktik, AdminJalurBadge } from "@/components/AdminUjian";
import { AdminAntreanAnalisis } from "@/components/AdminAnalisis";
import { AdminNovelModeration } from "@/components/AdminNovelModeration";
import { AdminEmail } from "@/components/AdminEmail";
import { AdminAiConfig, AdminKamus, AdminToolsConfig } from "@/components/AdminToolsAi";
import { AdminR2Config } from "@/components/AdminR2Config";
import { AdminGoogleConfig } from "@/components/AdminGoogleConfig";
import { AdminBotToken } from "@/components/AdminBotToken";
import { AdminMateriList } from "@/components/AdminMateriList";
import { AdminBeranda } from "@/components/AdminNovelsSections";
import { AdminTentangKami } from "@/components/AdminTentangKami";
import { LogoMark, LogoWordmark } from "@/components/Logo";
import { authFetch, fetchMe } from "@/lib/api";
import { imageStorageErrorMessage } from "@/lib/chapterImage";
import {
  adminUploadAkspenMaterialImage,
  akspenImageUrl,
  fetchMateriAccess,
} from "@/lib/akspen";
import {
  AKSPEN_ADMIN_BIDANG,
  AKSPEN_ADMIN_PRESETS,
  AKSPEN_EDITABLE_ROLES,
  AKSPEN_ROLE_LABEL,
  bidangChecked,
  canAccessAdminPanel,
  hasAnyAdminPermission,
  matchAdminPreset,
  normalizeAkspenRole,
  permissionsForBidang,
  resolveAdminPermissions,
  toggleBidang,
  type AdminPermissions,
  type AkspenRole,
} from "@/lib/akspenAdminPermissions";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";
import { AdminList } from "@/components/AdminList";
import { AdminRingkasan } from "@/components/AdminRingkasan";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";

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
    baris: [],
  },
  {
    id: "pengajuan",
    judul: "Pengajuan",
    keterangan: "Pengajuan yang menunggu keputusan admin.",
    kolom: ["Nama", "Jenis pengajuan", "Detail", "Tanggal", "Status"],
    baris: [],
  },
  {
    id: "pengumuman",
    judul: "Pengumuman",
    keterangan: "Muncul sebagai popup setiap buka Beranda (status Terbit).",
    kolom: ["Judul", "Sasaran", "Isi", "Dibuat", "Status"],
    baris: [],
  },
  {
    id: "arsip",
    judul: "Arsip",
    keterangan: "Dokumen lama untuk rujukan admin.",
    kolom: ["Judul", "Jenis", "Detail", "Disimpan", "Status"],
    baris: [],
  },
];

/** Chip pill kaca kecil: hitungan data / label Dinamis. */
function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-ice-soft/80 px-3 text-[12px] font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/20 backdrop-blur dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

type BankItem = {
  id: string;
  title: string;
  category: string;
  detail: string;
  status: string;
  image_url?: string;
  link_url?: string;
  created_at?: string;
  // Member saja:
  email?: string;
  full_name?: string;
  suspended?: boolean;
  /** Peran AKSPEN (member/admin/admin_utama/super_admin). */
  peranAkspen?: AkspenRole;
  /** Set izin Admin biasa (hanya dikirim server ke Super User). */
  permissions?: string[];
};

const STATUS_BANK: Record<string, string[]> = {
  pengumuman: ["Terbit", "Draf"],
  pengajuan: ["Menunggu", "Disetujui", "Ditolak"],
  arsip: ["Tersimpan", "Nonaktif"],
};
const STATUS_AWAL: Record<string, string> = {
  pengumuman: "Terbit",
  pengajuan: "Menunggu",
  arsip: "Tersimpan",
};

const MEMBER_PAGE = 200;

function SeksiTabel({
  seksi,
  bolehUbahPeran,
  izin,
}: {
  seksi: Seksi;
  /** PATCH peran hanya Super User di backend. */
  bolehUbahPeran: boolean;
  /** Izin aktor: aksi Member sembunyi tanpa izin bidangnya. */
  izin: AdminPermissions;
}) {
  const bolehKelolaMember = hasAnyAdminPermission(izin, ["users_manage"]);
  const bolehBanned = hasAnyAdminPermission(izin, ["suspend_user"]);
  const confirm = useConfirm();
  const [items, setItems] = useState<BankItem[] | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<BankItem | null>(null);
  const [formAwal, setFormAwal] = useState<string | null>(null);
  const [akunAwal, setAkunAwal] = useState<string | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [previewPengumuman, setPreviewPengumuman] = useState(false);
  const bukaForm = (item: BankItem) => {
    setFormError("");
    setForm(item);
    setFormAwal(JSON.stringify(item));
  };
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [unggah, setUnggah] = useState(false);
  const [editAkun, setEditAkun] = useState<{ id: string; nama: string; peran: string; permissions: string[] } | null>(null);
  const [akunError, setAkunError] = useState("");
  // Member: dimuat bertahap 200/halaman dari server (bukan
  // diam-diam kepotong di 200), pencarian nama/username/email
  // ke server, total dari server buat indikator jujur.
  const [memberTotal, setMemberTotal] = useState<number | null>(null);
  const [memberHasMore, setMemberHasMore] = useState(false);
  const [memberLoading, setMemberLoading] = useState(false);
  const memberQueryRef = useRef("");
  const memberSeqRef = useRef(0);
  const itemsRef = useRef<BankItem[] | null>(null);
  useEffect(() => { itemsRef.current = items; }, [items]);
  const memberDebounceRef = useRef<number | undefined>(undefined);
  const loadMember = useCallback(async (query: string, offset: number, append: boolean) => {
    const seq = ++memberSeqRef.current;
    setMemberLoading(true);
    try {
      const params = new URLSearchParams({
        limit: String(MEMBER_PAGE), offset: String(offset),
      });
      if (query) params.set("q", query);
      const d = await authFetch<{
        users?: { id: string; display_name?: string; full_name?: string; email: string; username?: string; role?: string; stored_role?: string; akspen_role?: string; permissions_custom?: boolean; permissions?: string[]; suspended_at?: string | null; created_at?: string }[];
        total?: number; has_more?: boolean;
      }>(`/api/v1/admin/users?${params.toString()}`);
      if (seq !== memberSeqRef.current) return; // hasil basi
      const page = (d.users ?? []).map((u) => {
        const peranAkspen = normalizeAkspenRole(u);
        return { id: u.id, title: u.display_name || u.full_name || u.email, category: "@" + (u.username || ""), detail: AKSPEN_ROLE_LABEL[peranAkspen], status: u.suspended_at ? "Banned" : "Aktif", created_at: u.created_at, email: u.email, full_name: u.full_name || u.display_name || "", suspended: Boolean(u.suspended_at), peranAkspen, permissions: u.permissions };
      });
      setMemberTotal(typeof d.total === "number" ? d.total : null);
      const prev = itemsRef.current;
      let freshCount = page.length;
      if (append && prev) {
        const seen = new Set(prev.map((b) => b.id));
        const fresh = page.filter((b) => !seen.has(b.id));
        freshCount = fresh.length;
        setItems([...prev, ...fresh]);
      } else {
        setItems(page);
      }
      // Backend lama tanpa offset mengembalikan halaman sama:
      // tidak ada baris baru = berhenti, jangan loop.
      setMemberHasMore(
        freshCount > 0 &&
          (typeof d.has_more === "boolean"
            ? d.has_more
            : page.length === MEMBER_PAGE),
      );
      setError("");
      setLastLoadedAt(new Date());
    } catch {
      if (seq !== memberSeqRef.current) return;
      // Daftar yang sudah termuat dipertahankan, bukan dikosongkan.
      setError("Daftar member belum bisa dimuat. Daftar ini hanya untuk admin berizin; coba muat ulang.");
    } finally {
      if (seq === memberSeqRef.current) setMemberLoading(false);
    }
  }, []);
  const onSearchMember = useCallback((query: string) => {
    window.clearTimeout(memberDebounceRef.current);
    memberDebounceRef.current = window.setTimeout(() => {
      // "@username" tetap ketemu; backend menolak q > 100.
      const q = query.trim().replace(/^@+/, "").slice(0, 100);
      if (q === memberQueryRef.current) return;
      memberQueryRef.current = q;
      void loadMember(q, 0, false);
    }, 350);
  }, [loadMember]);
  const load = useCallback(async () => {
    if (seksi.id === "member") {
      await loadMember(memberQueryRef.current, 0, false);
      return;
    }
    setError("");
    try {
      const d = await authFetch<{ items?: BankItem[] }>(`/api/v1/admin/akspen-bank?kind=${seksi.id}`);
      setItems(d.items ?? []);
      setLastLoadedAt(new Date());
    } catch {
      // Data lama dipertahankan; kosong hanya bila belum pernah termuat.
      setItems((prev) => prev ?? []);
      setError(`Data ${seksi.judul.toLowerCase()} belum bisa dimuat. Coba muat ulang.`);
    }
  }, [seksi.id, seksi.judul, loadMember]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => {
    window.clearTimeout(memberDebounceRef.current);
    memberSeqRef.current++;
  }, []);
  const baris = items ?? [];
  const save = async () => {
    if (!form?.title.trim() || busy) return;
    // Gambar hasil unggahan berupa path lokal /uploads/…,
    // bukan URL absolut — jangan pakai validasi type="url"
    // bawaan browser (menolak path itu: "Please enter a URL").
    const gambar = (form.image_url ?? "").trim();
    if (gambar && !gambar.startsWith("/uploads/") && !/^https?:\/\/\S+$/.test(gambar)) {
      setFormError("Gambar harus hasil unggahan atau URL https:// yang valid.");
      return;
    }
    const tautan = (form.link_url ?? "").trim();
    if (tautan && !(tautan.startsWith("/") && !tautan.startsWith("//")) && !/^https?:\/\/\S+$/.test(tautan)) {
      setFormError("Link tujuan harus https://… atau path internal seperti /materi.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      // Whitelist field: backend decodeStrict menolak field
      // ekstra (id/created_at) dengan 400 — edit dulu selalu
      // gagal diam-diam karena mengirim seluruh item.
      const body = {
        kind: seksi.id,
        title: form.title.trim(),
        category: form.category,
        detail: form.detail,
        status: form.status,
        image_url: (form.image_url ?? "").trim(),
        link_url: (form.link_url ?? "").trim(),
      };
      if (form.id) await authFetch(`/api/v1/admin/akspen-bank/${form.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await authFetch("/api/v1/admin/akspen-bank", { method: "POST", body: JSON.stringify(body) });
      setForm(null);
      await load();
    } catch {
      setFormError("Gagal menyimpan. Coba lagi sebentar.");
    } finally {
      setBusy(false);
    }
  };
  const ubahStatusPengajuan = async (b: BankItem, status: string) => {
    const ok = await confirm(
      status === "Disetujui"
        ? `Setujui pengajuan "${b.title}"?`
        : status === "Ditolak"
          ? `Tolak pengajuan "${b.title}"?`
          : `Kembalikan pengajuan "${b.title}" ke status Menunggu?`,
      {
        title: status === "Disetujui" ? "Setujui Pengajuan?" : status === "Ditolak" ? "Tolak Pengajuan?" : "Kembalikan Pengajuan?",
        destructive: status === "Ditolak",
        confirmLabel: status === "Disetujui" ? "Setujui" : status === "Ditolak" ? "Tolak" : "Kembalikan",
      },
    );
    if (!ok) return;
    try {
      await authFetch(`/api/v1/admin/akspen-bank/${b.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          kind: seksi.id, title: b.title, category: b.category,
          detail: b.detail, status,
          image_url: b.image_url ?? "", link_url: b.link_url ?? "",
        }),
      });
      await load();
    } catch {
      setError(`Pengajuan "${b.title}" gagal diubah statusnya. Coba lagi.`);
    }
  };
  const hapus = async (b: BankItem) => {
    if (!(await confirm(`Hapus "${b.title}"?`, { title: `Hapus ${seksi.judul}?`, destructive: true, confirmLabel: "Hapus" }))) return;
    try {
      await authFetch(`/api/v1/admin/akspen-bank/${b.id}`, { method: "DELETE" });
      await load();
    } catch {
      setError(`"${b.title}" gagal dihapus. Coba lagi.`);
    }
  };
  const bannedAkun = async (b: BankItem) => {
    const buka = b.suspended;
    if (!(await confirm(
      buka ? `Buka banned akun "${b.title}"? Dia bisa masuk lagi.` : `Banned akun "${b.title}"? Dia langsung tidak bisa masuk.`,
      { title: buka ? "Buka Banned?" : "Banned Akun?", destructive: !buka, confirmLabel: buka ? "Buka Banned" : "Banned" },
    ))) return;
    try {
      await authFetch(`/api/v1/admin/users/${b.id}/${buka ? "unsuspend" : "suspend"}`, {
        method: "POST",
        body: JSON.stringify({ reason: buka ? "Banned dibuka admin" : "Dibanned admin dari panel" }),
      });
      await load();
    } catch {
      setError(`Akun "${b.title}" gagal ${buka ? "dibuka banned-nya" : "dibanned"}. Mungkin akun staff/super user.`);
    }
  };
  const hapusAkun = async (b: BankItem) => {
    if (!(await confirm(`Hapus akun "${b.title}"? Akun hilang dari daftar dan tidak bisa masuk lagi.`, { title: "Hapus Akun?", destructive: true, confirmLabel: "Hapus Akun" }))) return;
    try {
      await authFetch(`/api/v1/admin/users/${b.id}`, { method: "DELETE" });
      await load();
    } catch {
      setError(`Akun "${b.title}" gagal dihapus. Mungkin akun sendiri/staff.`);
    }
  };
  const simpanAkun = async () => {
    if (!editAkun || busy) return;
    if (!editAkun.nama.trim()) {
      setAkunError("Nama lengkap wajib diisi.");
      return;
    }
    setBusy(true);
    setAkunError("");
    try {
      const asli = baris.find((b) => b.id === editAkun.id);
      if (editAkun.nama.trim() && editAkun.nama.trim() !== (asli?.full_name ?? ""))
        await authFetch(`/api/v1/admin/users/${editAkun.id}/full-name`, {
          method: "PATCH", body: JSON.stringify({ full_name: editAkun.nama.trim() }),
        });
      if (bolehUbahPeran && editAkun.peran !== (asli?.peranAkspen ?? "member"))
        await authFetch(`/api/v1/admin/users/${editAkun.id}/role`, {
          method: "PATCH", body: JSON.stringify({ role: editAkun.peran }),
        });
      // Izin bidang Admin biasa: hanya Super User, sesudah peran
      // jadi admin (backend menolak target bukan admin).
      if (bolehUbahPeran && editAkun.peran === "admin") {
        const sebelum = [...(asli?.permissions ?? [])].sort().join(",");
        const sesudah = [...editAkun.permissions].sort().join(",");
        if (sebelum !== sesudah || asli?.peranAkspen !== "admin")
          await authFetch(`/api/v1/admin/admins/${editAkun.id}/permissions`, {
            method: "PATCH",
            body: JSON.stringify({ permissions: editAkun.permissions }),
          });
      }
      setEditAkun(null);
      await load();
    } catch {
      setAkunError("Gagal menyimpan akun. Peran Super User dan akun sendiri tidak bisa diubah dari sini.");
    } finally {
      setBusy(false);
    }
  };
  const memberCountText =
    items === null
      ? error
        ? "Member belum termuat"
        : "Memuat member…"
      : memberTotal !== null
        ? `${baris.length} dari ${memberTotal} member termuat`
        : memberHasMore
          ? `${baris.length} member termuat, masih ada lagi`
          : `${baris.length} member`;
  return (
    <section aria-labelledby={`bank-${seksi.id}`} className="aks-admin-glass aks-admin-card scroll-mt-28 rounded-[24px] p-4 sm:p-6">
      <div>
        <h2 id={`bank-${seksi.id}`} className="sr-only">{seksi.judul}</h2>
        <p className="text-sm leading-6 text-ink/65 dark:text-white/65">{seksi.keterangan}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Chip>{seksi.id === "member" ? memberCountText
            : items === null ? (error ? "Data belum termuat" : "Memuat data…")
            : error && baris.length === 0 ? "Jumlah data belum diketahui"
            : `${baris.length} data`}</Chip>
          {lastLoadedAt ? (
            <span className="text-[12px] text-ink/50 dark:text-white/50" role="status">
              {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
            </span>
          ) : null}
          <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
          {seksi.id === "member" ? (
            <AdminCreateAccount onCreated={() => void load()} />
          ) : (
            <button type="button" className="aks-btn-primary aks-btn-sm" disabled={items === null && !error}
              title={items === null && !error ? "Tunggu data termuat dulu" : undefined}
              onClick={() => bukaForm({ id: "", title: "", category: "", detail: "", status: STATUS_AWAL[seksi.id] ?? "Draf" })}>Tambah</button>
          )}
        </div>
      </div>
      {error ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[16px] bg-danger-soft px-4 py-3 ring-1 ring-inset ring-danger/25 dark:bg-danger/15 dark:ring-danger/30">
          <p role="alert" className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">{error}</p>
          <button type="button" className="aks-btn-secondary aks-btn-sm shrink-0" onClick={() => void load()}>Muat Ulang</button>
        </div>
      ) : null}
      <div className="mt-5">
        <AdminList
          labelHeader={seksi.kolom[0]}
          searchPlaceholder={seksi.id === "member"
            ? "Cari nama, username, atau email\u2026"
            : `Cari ${seksi.judul.toLowerCase()}\u2026`}
          filterLabel="Semua status"
          countLabel="data"
          countText={seksi.id === "member" ? memberCountText : undefined}
          onSearchChange={seksi.id === "member" ? onSearchMember : undefined}
          loading={items === null && !error}
          loadingText={seksi.id === "member" ? "Memuat member\u2026" : undefined}
          emptyText={error ? "Data belum termuat." : "Belum ada data."}
          belowList={seksi.id === "member" ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {memberHasMore ? (
                <button type="button" disabled={memberLoading}
                  className="aks-btn-secondary aks-btn-sm disabled:opacity-60"
                  onClick={() => void loadMember(memberQueryRef.current, baris.length, true)}>
                  {memberLoading ? "Memuat…" : `Muat ${MEMBER_PAGE} Berikutnya`}
                </button>
              ) : null}
              <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Pencarian nama/username/email mencari ke server.
                {memberHasMore
                  ? " Filter status dan urutan berlaku untuk yang sudah termuat."
                  : ""}
              </p>
            </div>
          ) : undefined}
          items={baris.map((b, idx) => ({
            id: b.id,
            label: b.title,
            search: `${b.category} ${b.detail} ${b.peranAkspen ?? ""} ${b.status}`,
            filter: b.status,
            order: idx,
            detail: (seksi.id === "member" ? [
              ["Nama", b.title],
              ["Username", b.category],
              ["Email", b.email ?? ""],
              ["Peran", b.detail],
              ...(b.peranAkspen === "admin"
                ? [["Izin bidang", b.permissions
                    ? (AKSPEN_ADMIN_BIDANG.filter((bid) => bidangChecked(b.permissions ?? [], bid)).map((bid) => bid.label).join(", ") || "Belum ada izin")
                    : "Hanya Super User yang bisa melihat"] as [string, string]]
                : b.peranAkspen === "admin_utama"
                  ? [["Izin bidang", "Semua bidang (Admin Utama)"] as [string, string]]
                  : []),
              ["Bergabung", b.created_at ? new Date(b.created_at).toLocaleDateString("id-ID") : ""],
              ["Status", b.status],
            ] : seksi.id === "arsip" ? [
              [seksi.kolom[0], b.title],
              [seksi.kolom[1], b.category],
              [seksi.kolom[2], b.detail],
              ["Lampiran", b.image_url ?? ""],
              ["Link dokumen", b.link_url ?? ""],
              [seksi.kolom[3], b.created_at ? new Date(b.created_at).toLocaleDateString("id-ID") : ""],
              [seksi.kolom[4], b.status],
            ] : seksi.id === "pengumuman" ? [
              [seksi.kolom[0], b.title],
              [seksi.kolom[1], b.category],
              [seksi.kolom[2], b.detail],
              ["Gambar", b.image_url ?? ""],
              ["Link tujuan", b.link_url ?? ""],
              [seksi.kolom[3], b.created_at ? new Date(b.created_at).toLocaleDateString("id-ID") : ""],
              [seksi.kolom[4], b.status],
            ] : [
              [seksi.kolom[0], b.title],
              [seksi.kolom[1], b.category],
              [seksi.kolom[2], b.detail],
              [seksi.kolom[3], b.created_at ? new Date(b.created_at).toLocaleDateString("id-ID") : ""],
              [seksi.kolom[4], b.status],
            ]) as [string, string][],
            actions: seksi.id === "member" ? (
              <>
                {bolehKelolaMember || bolehUbahPeran ? (
                  <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => { setAkunError(""); const awal = { id: b.id, nama: b.full_name ?? b.title, peran: b.peranAkspen ?? "member", permissions: [...(b.permissions ?? [])] }; setEditAkun(awal); setAkunAwal(JSON.stringify(awal)); }}>Edit</button>
                ) : null}
                {bolehBanned ? (
                  <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={() => void bannedAkun(b)}>{b.suspended ? "Buka Banned" : "Banned"}</button>
                ) : null}
                {bolehKelolaMember ? (
                  <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={() => void hapusAkun(b)}>Hapus</button>
                ) : null}
              </>
            ) : (
              <>
                {seksi.id === "pengajuan" && b.status === "Menunggu" ? (
                  <>
                    <button type="button" className="aks-btn-ghost aks-btn-sm font-bold text-success dark:text-success-bright"
                      onClick={() => void ubahStatusPengajuan(b, "Disetujui")}>Setujui</button>
                    <button type="button" className="aks-btn-ghost aks-btn-sm font-bold text-danger"
                      onClick={() => void ubahStatusPengajuan(b, "Ditolak")}>Tolak</button>
                  </>
                ) : null}
                {seksi.id === "pengajuan" && b.status !== "Menunggu" ? (
                  <button type="button" className="aks-btn-ghost aks-btn-sm"
                    onClick={() => void ubahStatusPengajuan(b, "Menunggu")}>Kembalikan ke Menunggu</button>
                ) : null}
                <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => bukaForm({ ...b })}>Edit</button>
                <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={() => void hapus(b)}>Hapus</button>
              </>
            ),
          }))}
        />
      </div>
      <AdminSheet open={form !== null} title={form?.id ? `Edit ${seksi.judul}` : `Tambah ${seksi.judul}`}
        dirty={form !== null && formAwal !== null && JSON.stringify(form) !== formAwal}
        closeDisabled={busy || unggah}
        onClose={() => setForm(null)}>
        {form ? <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block"><span className="aks-label">Judul / Nama</span><input className="aks-input" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="block"><span className="aks-label">{seksi.kolom[1]}</span><input className="aks-input" maxLength={120} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></label>
          <label className="block"><span className="aks-label">{seksi.kolom[2]}</span><textarea className="aks-input resize-y" rows={3} maxLength={2000} value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></label>
          {seksi.id === "pengumuman" || seksi.id === "arsip" ? (<>
            <div>
              <span className="aks-label">{seksi.id === "arsip" ? "Lampiran gambar (opsional)" : "Gambar popup (opsional)"}</span>
              {form.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={akspenImageUrl(form.image_url)} alt="Pratinjau gambar pengumuman" className="mt-1.5 max-h-44 w-full rounded-[16px] object-cover ring-1 ring-ink/10 dark:ring-white/10" />
              ) : null}
              <input className="aks-input mt-1.5" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="URL gambar https://… atau unggah di bawah" maxLength={1000} value={form.image_url ?? ""} onChange={(e) => setForm({ ...form, image_url: e.target.value })} />
              <div className="mt-2 flex flex-wrap gap-2">
                <label className={`aks-btn-secondary aks-btn-sm cursor-pointer ${unggah ? "pointer-events-none opacity-60" : ""}`}>
                  {unggah ? "Mengunggah…" : "Unggah Gambar"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={unggah}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      setUnggah(true); setFormError("");
                      try {
                        const url = await adminUploadAkspenMaterialImage(file);
                        setForm((prev) => prev ? { ...prev, image_url: url } : prev);
                      } catch (err) { setFormError(imageStorageErrorMessage(err) ?? "Gambar gagal diunggah. Coba lagi sebentar."); }
                      finally { setUnggah(false); }
                    }} />
                </label>
                {form.image_url ? <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={() => setForm({ ...form, image_url: "" })}>Hapus Gambar</button> : null}
              </div>
            </div>
            <label className="block"><span className="aks-label">{seksi.id === "arsip" ? "Link dokumen (opsional)" : "Link tujuan (opsional)"}</span>
              <input className="aks-input" type="text" inputMode="url" placeholder="https://… atau /materi" maxLength={1000} value={form.link_url ?? ""} onChange={(e) => setForm({ ...form, link_url: e.target.value })} />
              <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">{seksi.id === "arsip" ? "Link dokumen arsip (Drive, PDF, dll) untuk rujukan admin." : "Klik popup (selain tombol silang) membuka link ini. Cocok buat donasi, promosi, atau media sosial."}</span>
            </label>
          </>) : null}
          <div><span className="aks-label">Status</span>
            <AdminSelect ariaLabel="Status" className="mt-1.5" value={form.status} onChange={(v) => setForm({ ...form, status: v })}
              options={[...new Set([form.status, ...(STATUS_BANK[seksi.id] ?? [])])].filter(Boolean).map((st) => ({ value: st, label: st }))} /></div>
          {seksi.id === "pengumuman" ? (
            <div>
              <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => setPreviewPengumuman(true)}>
                Pratinjau Popup
              </button>
              <span className="ml-2 text-[12px] text-ink/55 dark:text-white/55">
                {form.status === "Terbit" ? "Status Terbit: popup tampil tiap Beranda dibuka." : "Status Draf: popup belum tampil ke member."}
              </span>
            </div>
          ) : null}
          {formError ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">{formError}</p> : null}
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy || !form.title.trim()} className="aks-btn-primary">{busy ? "Menyimpan…" : "Simpan"}</button><button type="button" className="aks-btn-ghost" onClick={() => setForm(null)}>Batal</button></div>
        </form> : null}
      </AdminSheet>
      {previewPengumuman && form ? (
        <ModalShell label="Pratinjau popup pengumuman" layer="confirm" closeOnBack
          onClose={() => setPreviewPengumuman(false)} panelClassName="max-w-sm !p-0 overflow-hidden">
          <div className="relative w-full">
            <button type="button" aria-label="Tutup pratinjau" onClick={() => setPreviewPengumuman(false)}
              className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-ink/35 text-lg font-bold text-white backdrop-blur">×</button>
            {form.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={akspenImageUrl(form.image_url)} alt="" className="max-h-[70dvh] w-full object-cover" />
            ) : (
              <div className="p-6 pt-14 text-center">
                <p className="font-reader text-[22px] font-bold text-ink dark:text-white">{form.title || "Judul pengumuman"}</p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink/70 dark:text-white/70">{form.detail || "Isi pengumuman…"}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-[12px] font-medium text-ink/60 dark:text-white/60">Jangan tampilkan lagi hari ini</span>
              <span className="truncate text-[12px] font-bold text-ice-deep dark:text-ice-bright">
                {form.link_url ? `Klik membuka: ${form.link_url}` : "Tanpa link tujuan"}
              </span>
            </div>
          </div>
        </ModalShell>
      ) : null}
      <AdminSheet open={editAkun !== null} title="Edit Akun"
        dirty={editAkun !== null && akunAwal !== null && JSON.stringify(editAkun) !== akunAwal}
        closeDisabled={busy}
        onClose={() => setEditAkun(null)}>
        {editAkun ? <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void simpanAkun(); }}>
          <label className="block"><span className="aks-label">Nama lengkap</span>
            <input className="aks-input" required maxLength={120} value={editAkun.nama}
              onChange={(e) => setEditAkun({ ...editAkun, nama: e.target.value })} /></label>
          <div><span className="aks-label">Peran</span>
            <AdminSelect ariaLabel="Peran akun" className="mt-1.5" value={editAkun.peran}
              disabled={!bolehUbahPeran || editAkun.peran === "super_admin"}
              onChange={(v) => setEditAkun({ ...editAkun, peran: v })}
              options={[
                ...AKSPEN_EDITABLE_ROLES.map((r) => ({ value: r.id, label: r.label })),
                ...(editAkun.peran === "super_admin"
                  ? [{ value: "super_admin", label: "Super User" }]
                  : []),
              ]} />
            <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">
              {editAkun.peran === "super_admin"
                ? "Peran Super User tidak diubah dari sini."
                : !bolehUbahPeran
                  ? "Peran hanya bisa diubah Super User."
                  : "Admin = akses panel sesuai izin yang diberikan. Admin Utama = akses admin penuh."}
            </span></div>
          {bolehUbahPeran && editAkun.peran === "admin" ? (
            <fieldset className="min-w-0">
              <legend className="aks-label">Izin Bidang Admin</legend>
              <p className="mt-1 text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Admin biasa hanya bisa membuka bidang yang dicentang. Pilih preset, lalu sesuaikan centangnya.
              </p>
              <div className="mt-2">
                <AdminSelect ariaLabel="Preset izin admin" value={matchAdminPreset(editAkun.permissions) ?? "kustom"}
                  onChange={(v) => {
                    const preset = AKSPEN_ADMIN_PRESETS.find((x) => x.id === v);
                    if (preset) setEditAkun({ ...editAkun, permissions: permissionsForBidang(preset.bidang) });
                  }}
                  options={[
                    ...AKSPEN_ADMIN_PRESETS.map((x) => ({ value: x.id, label: `Preset: ${x.label}` })),
                    ...(matchAdminPreset(editAkun.permissions) ? [] : [{ value: "kustom", label: "Preset: Kustom" }]),
                  ]} />
              </div>
              <div className="mt-2 max-h-[320px] space-y-1 overflow-y-auto overscroll-contain rounded-[16px] bg-ink/[0.03] p-2 dark:bg-white/[0.04]">
                {AKSPEN_ADMIN_BIDANG.map((bid) => {
                  const terkunci = bid.keys.length === 0;
                  return (
                    <label key={bid.id} className={`flex min-h-[48px] items-start gap-2.5 rounded-[12px] px-2.5 py-2 ${terkunci ? "opacity-55" : "cursor-pointer hover:bg-ink/[0.04] dark:hover:bg-white/[0.05]"}`}>
                      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0"
                        disabled={terkunci}
                        checked={bidangChecked(editAkun.permissions, bid)}
                        onChange={(e) => setEditAkun({ ...editAkun, permissions: toggleBidang(editAkun.permissions, bid, e.target.checked) })} />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-ink dark:text-white">{bid.label}</span>
                        <span className="block text-[12px] leading-5 text-ink/55 dark:text-white/55">{bid.keterangan}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : bolehUbahPeran && editAkun.peran === "admin_utama" ? (
            <p className="rounded-[14px] bg-ice-soft/60 px-3.5 py-2.5 text-[13px] leading-5 text-ink/70 dark:bg-white/[0.06] dark:text-white/70">
              Admin Utama otomatis semua bidang kecuali Konfigurasi AI. Buat izin terbatas, ubah peran jadi Admin lalu centang bidangnya.
            </p>
          ) : null}
          {akunError ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">{akunError}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !editAkun.nama.trim()} className="aks-btn-primary">{busy ? "Menyimpan\u2026" : "Simpan Akun"}</button>
            <button type="button" className="aks-btn-ghost" onClick={() => setEditAkun(null)}>Batal</button>
          </div>
        </form> : null}
      </AdminSheet>
    </section>
  );
}

type PanelId =
  | "ringkasan"
  | "materi"
  | "antrean-praktik"
  | "antrean-analisis"
  | "novel"
  | "jalur-badge"
  | "kamus"
  | "tools"
  | "ai"
  | "beranda"
  | "tentang-kami"
  | "email"
  | "member"
  | "pengajuan"
  | "pengumuman"
  | "arsip";

const NAV: { id: PanelId; label: string; icon: string }[] = [
  { id: "ringkasan", label: "Ringkasan", icon: "M4 5h16M4 12h16M4 19h10" },
  { id: "materi", label: "Materi", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h6" },
  { id: "antrean-praktik", label: "Antrean Praktik", icon: "M5 4h14v16H5zM9 9l2 2 4-4M9 15h6" },
  { id: "antrean-analisis", label: "Antrean Analisis", icon: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h4" },
  { id: "novel", label: "Moderasi Novel", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14ZM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" },
  { id: "jalur-badge", label: "Jalur Badge", icon: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 14 6.5 21l5.5-3 5.5 3-2-7" },
  { id: "kamus", label: "Kelola Kamus", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" },
  { id: "tools", label: "Atur Tools", icon: "M14.7 6.3a4 4 0 0 0-5.4 5L3 17.6V21h3.4l6.3-6.3a4 4 0 0 0 5-5.4l-2.8 2.8-2.1-.7-.7-2.1z" },
  { id: "ai", label: "Konfigurasi AI", icon: "M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" },
  { id: "beranda", label: "Beranda", icon: "M4 11l8-7 8 7M6 9v11h12V9" },
  { id: "tentang-kami", label: "Tentang Kami", icon: "M12 21s-7-4.6-9.3-9A5.4 5.4 0 0 1 12 6.2 5.4 5.4 0 0 1 21.3 12C19 16.4 12 21 12 21z" },
  { id: "email", label: "Email", icon: "M4 6h16v12H4zM4 7l8 6 8-6" },
  { id: "member", label: "Member", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" },
  { id: "pengajuan", label: "Pengajuan", icon: "M5 5h14v11H9l-4 4z" },
  { id: "pengumuman", label: "Pengumuman", icon: "M4 10v4h3l9 5V5l-9 5H4zM18 9a4 4 0 0 1 0 6" },
  { id: "arsip", label: "Arsip", icon: "M4 6h16v4H4zM6 10v9h12v-9M10 14h4" },
];

function NavIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
      <path d={d} />
    </svg>
  );
}

function panelFromHash(nav: typeof NAV = NAV): PanelId {
  if (typeof window === "undefined") return nav[0]?.id ?? "ringkasan";
  const raw = window.location.hash.replace("#", "").replace(/^bank-/, "");
  if (raw === "section-beranda" && nav.some((n) => n.id === "beranda")) {
    return "beranda";
  }
  return nav.some((n) => n.id === raw) ? (raw as PanelId) : (nav[0]?.id ?? "ringkasan");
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
        className="relative mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pb-2 pr-0.5"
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
          </button>
        ))}
      </nav>
      <p className="pointer-events-none mt-3 shrink-0 border-t border-ink/[0.07] px-3.5 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/[0.07] dark:text-white/50">
        Semua section dinamis dari server.
      </p>
    </div>
  );
}

export function AdminBankData() {
  // Section sensitif (Email/Bank/Ringkasan/Studio Materi/Ujian/
  // Badge) hanya tampil bila izin user panel memang
  // ada: Super User + Admin Utama semua, Admin biasa sesuai set
  // kustomnya (lib/akspenAdminPermissions). Selama izin belum
  // terbaca nav tampil semua tapi isi section sensitif menunggu,
  // supaya tidak memicu 403 sekilas; bila data izin gagal
  // dimuat, semua tampil dan backend menjawab 403 rapi.
  const [izin, setIzin] = useState<AdminPermissions>(undefined);
  const [izinSiap, setIzinSiap] = useState(false);
  const [peranSaya, setPeranSaya] = useState<string | null>(null);
  const nav = izinSiap
    ? NAV.filter((n) => canAccessAdminPanel(izin, peranSaya, n.id))
    : NAV;
  const [panel, setPanel] = useState<PanelId>("ringkasan");
  const [sidebarBuka, setSidebarBuka] = useState(false);
  const tombolMenuRef = useRef<HTMLButtonElement>(null);
  const tombolTutupRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPanel(panelFromHash());
    const onHash = () => setPanel(panelFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let hidup = true;
    Promise.allSettled([fetchMe(), fetchMateriAccess()]).then(
      ([me, akses]) => {
        if (!hidup) return;
        if (me.status === "fulfilled") {
          setPeranSaya(me.value.role);
          setIzin(
            resolveAdminPermissions({
              role: me.value.role,
              permissions: me.value.permissions,
              permissionsCustom: me.value.permissionsCustom,
              canWriteMaterials:
                akses.status === "fulfilled"
                  ? akses.value.can_write_materials
                  : undefined,
            }),
          );
        }
        // fetchMe gagal: izin tetap undefined (semua tampil,
        // 403 backend ditangani rapi per section).
        setIzinSiap(true);
      },
    );
    return () => {
      hidup = false;
    };
  }, []);

  // Panel aktif ternyata tidak boleh untuk izin ini (mis. hash
  // #email dari Admin biasa tanpa email_manage): pindah ke
  // section pertama yang boleh.
  useEffect(() => {
    if (!izinSiap) return;
    if (!nav.some((n) => n.id === panel)) {
      const tujuan = nav[0]?.id ?? "beranda";
      setPanel(tujuan);
      window.history.replaceState(null, "", `#${tujuan}`);
    }
    // nav diturunkan dari izin/peranSaya; panel ikut dicek ulang
    // setiap izin siap/berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [izinSiap, izin, peranSaya, panel]);

  const tutupSidebar = useCallback(() => {
    setSidebarBuka(false);
    // Konten inert selama drawer terbuka: fokus balik setelah
    // inert lepas di render berikutnya.
    requestAnimationFrame(() =>
      tombolMenuRef.current?.focus({ preventScroll: true }),
    );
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

  // Resize ke desktop saat drawer terbuka: drawer hilang
  // (lg:hidden), konten jangan tertinggal inert/terkunci.
  useEffect(() => {
    if (!sidebarBuka) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) setSidebarBuka(false);
    };
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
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
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      tombolMenuRef.current?.focus({ preventScroll: true });
    });
  };

  const seksiAktif = SEKSI.find((s) => s.id === panel);
  const navAktif = nav.find((n) => n.id === panel) ?? NAV.find((n) => n.id === panel);
  const chipAktif = panel === "ringkasan" ? `${nav.length} section` : "Dinamis";

  return (
    <div data-drawer-open={sidebarBuka} className="aks-admin-shell relative isolate w-full py-5 sm:py-8">
      {/* Tint navy datar di belakang kaca: bahan blur pill/kartu,
          supaya permukaan tembus pandang terbaca melayang dan
          mode gelap tidak hitam datar. Tanpa gradasi. */}
      <span aria-hidden="true" className="pointer-events-none absolute -left-16 top-16 -z-10 h-72 w-72 rounded-full bg-ice-soft opacity-70 blur-3xl dark:bg-ice/15 dark:opacity-60" />
      <span aria-hidden="true" className="pointer-events-none absolute right-0 top-[30rem] -z-10 h-80 w-80 rounded-full bg-ice-soft/80 opacity-60 blur-3xl dark:bg-navy/50 dark:opacity-70" />

      {/* HP: chrome floating pill nempel di bawah header AppShell */}
      <div inert={sidebarBuka} className="aks-admin-content aks-admin-glass aks-panel-in mb-5 flex items-center gap-2 rounded-full p-1.5 lg:hidden">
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
        <Chip>{chipAktif}</Chip>
      </div>

      {/* HP: drawer selalu ter-mount supaya animasi tutupnya
          jalan juga; tertutup = inert + visibility hidden. */}
      <div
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

      <div inert={sidebarBuka} className="aks-admin-content lg:grid lg:grid-cols-[256px_minmax(0,1fr)] lg:items-start lg:gap-6">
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
            <header className="mb-5 flex scroll-mt-28 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="aks-kicker">AKSPEN RUSA · Panel Admin</p>
                <h1 className="aks-section-title mt-1.5 text-[30px] sm:text-[36px]">
                  {navAktif?.label}
                </h1>
                <span aria-hidden="true" className="mt-2.5 block h-[3px] w-14 rounded-full bg-ice" />
              </div>
              <span className="hidden lg:inline-flex">
                <Chip>{chipAktif}</Chip>
              </span>
            </header>

            {!izinSiap ? (
              <p className="text-sm text-ink/55 dark:text-white/55">
                Memuat panel…
              </p>
            ) : null}
            {izinSiap && panel === "ringkasan" ? <AdminRingkasan pilih={(id) => pilih(id as PanelId)} boleh={(id) => canAccessAdminPanel(izin, peranSaya, id)} /> : null}

            {izinSiap && panel === "materi" ? (
              <>
                <AdminAkspenMateri />
                <AdminMateriList coverOnly={!hasAnyAdminPermission(izin, ["can_write_materials"])} />
              </>
            ) : null}
            {izinSiap && panel === "antrean-praktik" ? (
              <AdminAntreanPraktik />
            ) : null}
            {izinSiap && panel === "antrean-analisis" ? (
              <AdminAntreanAnalisis />
            ) : null}
            {izinSiap && panel === "novel" ? <AdminNovelModeration /> : null}
            {izinSiap && panel === "jalur-badge" ? <AdminJalurBadge /> : null}
            {izinSiap && panel === "kamus" ? <AdminKamus /> : null}
            {izinSiap && panel === "tools" ? <AdminToolsConfig /> : null}
            {izinSiap && panel === "ai" ? (
              <div className="space-y-5">
                <AdminAiConfig />
                {/* Penyimpanan Gambar (R2) ikut panel khusus Super
                    User ini; backend endpoint-nya super_admin. */}
                <AdminR2Config />
                {/* Masuk dengan Google (OAuth) juga khusus Super
                    User; Secret write-only di backend. */}
                <AdminGoogleConfig />
                {/* Token bot Rinara-MD: Super User lihat/salin/
                    ganti/generate; backend super_admin. */}
                <AdminBotToken />
              </div>
            ) : null}
            {izinSiap && panel === "beranda" ? <AdminBeranda /> : null}
            {izinSiap && panel === "tentang-kami" ? <AdminTentangKami /> : null}
            {izinSiap && panel === "email" ? <AdminEmail /> : null}

            {izinSiap && seksiAktif ? (
              <div>
                <SeksiTabel
                  seksi={seksiAktif}
                  bolehUbahPeran={peranSaya === "super_admin"}
                  izin={izin}
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
