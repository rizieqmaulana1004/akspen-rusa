"use client";

// Panel admin ujian AKSPEN RUSA: Antrean Praktik (nilai kiriman
// member per rubrik, lulus/gagal) dan Jalur Badge (CRUD jalur:
// materi syarat + materi praktik akhir). Hanya dirender untuk
// admin berizin materi (gate di AdminBankData); API-nya sendiri
// juga dijaga izin yang sama di server.
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  adminListAkspenMaterials,
  adminListAkspenMaterialTypes,
  materiTypeLabel,
  type AkspenMaterial,
  type AkspenMaterialType,
} from "@/lib/akspen";
import {
  adminCreateBadgePath,
  adminDeleteBadgePath,
  adminListBadgePaths,
  adminListPracticeSubmissions,
  adminPatchBadgePath,
  adminReviewPracticeSubmission,
  formatTanggal,
  type AdminBadgePath,
  type AdminPracticeSubmission,
  type BadgePathInput,
} from "@/lib/akspenUjian";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";
import { AdminList } from "@/components/AdminList";

const CARD =
  "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";

function Kepala({
  id,
  judul,
  keterangan,
}: {
  id: string;
  judul: string;
  keterangan: string;
}) {
  return (
    <div>
      <h2
        id={id}
        className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
      >
        {judul}
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        {keterangan}
      </p>
    </div>
  );
}

function Pesan({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      {error ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">
          {notice}
        </p>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Antrean Praktik
// ---------------------------------------------------------------------------

function KartuAntrean({
  submission,
  onReviewed,
}: {
  submission: AdminPracticeSubmission;
  onReviewed: (id: string, passed: boolean) => void;
}) {
  const confirm = useConfirm();
  const draftKey = `akspen-antrean-draf:${submission.id}`;
  const [scores, setScores] = useState<string[]>(
    submission.rubric.map(() => ""),
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);
  const draftLoadedRef = useRef(false);
  // Skor/catatan draf tersimpan lokal: tutup sheet/reload tidak
  // menghapus penilaian yang belum dikirim.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { scores?: string[]; note?: string };
        if (Array.isArray(parsed.scores)) {
          setScores(submission.rubric.map((_, i) => parsed.scores?.[i] ?? ""));
        }
        if (typeof parsed.note === "string") setNote(parsed.note);
        if (parsed.note || parsed.scores?.some((x) => x !== "")) setDraftRestored(true);
      }
    } catch {
      // Draf lokal best-effort.
    }
    draftLoadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  useEffect(() => {
    if (!draftLoadedRef.current) return;
    try {
      if (note.trim() || scores.some((x) => x !== "")) {
        window.localStorage.setItem(draftKey, JSON.stringify({ scores, note }));
      } else {
        window.localStorage.removeItem(draftKey);
      }
    } catch {
      // Abaikan.
    }
  }, [draftKey, scores, note]);

  const totalMaks = submission.rubric.reduce((sum, r) => sum + r.max, 0);
  const total = scores.reduce((sum, s) => sum + (Number(s) || 0), 0);

  const nilai = async (passed: boolean) => {
    const parsed = scores.map((s) => Number(s));
    if (
      submission.rubric.length > 0 &&
      parsed.some(
        (s, i) =>
          scores[i].trim() === "" ||
          Number.isNaN(s) ||
          s < 0 ||
          s > submission.rubric[i].max,
      )
    ) {
      setError("Isi semua skor rubrik, 0 sampai skor maksnya.");
      return;
    }
    if (!passed && !note.trim()) {
      setError("Catatan wajib diisi bila belum lulus, supaya member tahu yang perlu diperbaiki.");
      return;
    }
    const ok = await confirm(
      passed
        ? `Nyatakan praktik ${submission.user.display_name || submission.user.username} lulus dengan total skor ${total} dari ${totalMaks}?`
        : `Nyatakan praktik ${submission.user.display_name || submission.user.username} belum lulus? Member bisa kirim ulang dan akan membaca catatanmu.`,
      {
        title: passed ? "Nyatakan Lulus?" : "Nyatakan Belum Lulus?",
        destructive: !passed,
        confirmLabel: passed ? "Ya, Lulus" : "Ya, Belum Lulus",
      },
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await adminReviewPracticeSubmission(submission.id, {
        scores: parsed,
        note: note.trim(),
        passed,
      });
      try { window.localStorage.removeItem(draftKey); } catch { /* abaikan */ }
      onReviewed(submission.id, passed);
    } catch {
      setError("Penilaian gagal disimpan. Coba lagi sebentar lagi.");
      setBusy(false);
    }
  };

  return (
    <article className="rounded-[20px] border border-ink/10 bg-white/55 p-4 backdrop-blur dark:border-white/10 dark:bg-white/[0.04] sm:p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-bold text-ink dark:text-white">
          {submission.user.display_name || submission.user.username}
        </h3>
        {submission.user.username ? (
          <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {`@${submission.user.username}`}
          </span>
        ) : null}
        <span className="ml-auto text-[13px] font-semibold tabular-nums text-ink/55 dark:text-white/55">
          {[formatTanggal(submission.created_at), `${submission.word_count} kata`]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <p className="mt-1 text-sm font-semibold text-ice-deep dark:text-ice-bright">
        {submission.material.title}
      </p>

      <p className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-[16px] bg-ink/[0.03] p-4 font-reader text-[15px] leading-7 text-ink/90 dark:bg-white/[0.04] dark:text-white/90">
        {submission.body}
      </p>

      {submission.rubric.length > 0 ? (
        <div className="mt-4">
          <p className="aks-label">
            {`Skor per rubrik · total ${total} / ${totalMaks}`}
          </p>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {submission.rubric.map((r, i) => (
              <label key={`${r.label}-${i}`} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 break-words text-sm font-semibold text-ink/80 dark:text-white/80">
                  {`${r.label} `}
                  <span className="font-medium tabular-nums text-ink/50 dark:text-white/50">
                    {`(maks ${r.max})`}
                  </span>
                </span>
                <input
                  type="number"
                  min={0}
                  max={r.max}
                  aria-label={`Skor ${r.label}`}
                  className="aks-input mt-0 w-24 shrink-0 tabular-nums"
                  value={scores[i]}
                  onChange={(e) =>
                    setScores((prev) =>
                      prev.map((s, j) => (j === i ? e.target.value : s)),
                    )
                  }
                  placeholder="0"
                />
              </label>
            ))}
          </div>
        </div>
      ) : null}

      {draftRestored ? (
        <p role="status" className="mt-3 inline-flex rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
          Draf skor/catatan sebelumnya dipulihkan dari perangkat ini.
        </p>
      ) : null}
      <label className="mt-4 block">
        <span className="aks-label">Catatan untuk member (wajib bila belum lulus)</span>
        <textarea
          rows={2}
          className="aks-input resize-y"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Kasih tahu yang sudah bagus dan yang perlu diperbaiki…"
        />
      </label>

      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void nilai(true)}
          className="aks-btn-primary shadow-lift"
        >
          {busy ? "Menyimpan…" : "Lulus"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void nilai(false)}
          className="aks-btn-danger"
        >
          Belum Lulus
        </button>
      </div>
    </article>
  );
}

export function AdminAntreanPraktik() {
  const [submissions, setSubmissions] = useState<
    AdminPracticeSubmission[] | null
  >(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Gagal muat bukan antrean kosong.
  const [loadFailed, setLoadFailed] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);

  const reload = useCallback(async () => {
    try {
      setSubmissions(await adminListPracticeSubmissions());
      setLastLoadedAt(new Date());
      setError("");
      setLoadFailed(false);
    } catch {
      setError("Antrean praktik belum bisa dimuat.");
      setLoadFailed(true);
      setSubmissions((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <section aria-labelledby="bank-antrean-praktik" className={CARD}>
      <Kepala
        id="bank-antrean-praktik"
        judul="Antrean Praktik"
        keterangan="Nilai kiriman praktik member per rubrik, lalu putuskan lulus atau belum."
      />
      <Pesan error={error} notice={notice} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {lastLoadedAt ? (
          <span className="text-[12px] text-ink/50 dark:text-white/50" role="status">
            {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
          </span>
        ) : null}
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void reload()}>Muat Ulang</button>
      </div>
      <div className="mt-5">
        <AdminList
          labelHeader="Nama Member"
          searchPlaceholder="Cari member / materi\u2026"
          filterLabel="Semua materi"
          countLabel="kiriman"
          countText={loadFailed && (submissions ?? []).length === 0
            ? "Jumlah kiriman belum diketahui"
            : undefined}
          loading={!submissions}
          loadingText="Memuat antrean\u2026"
          emptyText={loadFailed
            ? "Antrean belum termuat. Coba Muat Ulang di atas."
            : "Antrean kosong. Semua praktik sudah dinilai."}
          defaultSort="urutan"
          items={(submissions ?? []).map((sub, idx) => ({
            id: sub.id,
            label: sub.user.display_name || sub.user.username || "Member",
            search: `${sub.user.username ?? ""} ${sub.material.title}`,
            filter: sub.material.title,
            order: idx,
            detailTitle: `Praktik ${sub.material.title}`,
            detailNode: (
              <KartuAntrean
                submission={sub}
                onReviewed={(id, passed) => {
                  setSubmissions((prev) => (prev ?? []).filter((x) => x.id !== id));
                  setNotice(passed ? "Praktik dinyatakan lulus." : "Praktik dinyatakan belum lulus. Member bisa kirim ulang.");
                }}
              />
            ),
            actions: (openDetail: () => void) => (
              <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={openDetail}>Nilai</button>
            ),
          }))}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Jalur Badge
// ---------------------------------------------------------------------------

type PathDraft = {
  id?: string;
  name: string;
  slug: string;
  description: string;
  type_id: string;
  classification: string;
  tier: string;
  is_active: boolean;
  sort_order: number;
  material_ids: string[];
  final_material_id: string;
};

const draftKosong = (): PathDraft => ({
  name: "",
  slug: "",
  description: "",
  type_id: "",
  classification: "",
  tier: "",
  is_active: true,
  sort_order: 0,
  material_ids: [],
  final_material_id: "",
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function AdminJalurBadge() {
  const confirm = useConfirm();
  const [paths, setPaths] = useState<AdminBadgePath[] | null>(null);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [draft, setDraft] = useState<PathDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [draftAwal, setDraftAwal] = useState<string | null>(null);
  const [materiQuery, setMateriQuery] = useState("");
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);

  const reload = useCallback(async () => {
    try {
      const [p, m, t] = await Promise.all([
        adminListBadgePaths(),
        adminListAkspenMaterials(),
        adminListAkspenMaterialTypes(),
      ]);
      setPaths(p);
      setMaterials(m);
      setTypes(t);
      setError("");
      setLoadFailed(false);
      setLastLoadedAt(new Date());
    } catch {
      setError("Jalur badge belum bisa dimuat.");
      setLoadFailed(true);
      setPaths((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const edit = (p: AdminBadgePath) => {
    const awal: PathDraft = {
      id: p.id,
      name: p.name,
      slug: p.slug,
      description: p.description,
      type_id:
        p.type_id ||
        types.find((t) => t.name === p.type_name)?.id ||
        "",
      classification: p.classification,
      tier: p.tier,
      is_active: p.is_active,
      sort_order: p.sort_order,
      material_ids: p.material_ids,
      final_material_id: p.final_material_id,
    };
    setDraft(awal);
    setDraftAwal(JSON.stringify(awal));
    setMateriQuery("");
    setError("");
    setNotice("");
  };

  const simpan = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      setError("Nama jalur wajib diisi.");
      return;
    }
    if (draft.material_ids.length === 0) {
      setError("Pilih minimal satu materi syarat.");
      return;
    }
    const input: BadgePathInput = {
      name: draft.name.trim(),
      slug: draft.slug.trim() || slugify(draft.name),
      description: draft.description.trim(),
      type_id: draft.type_id || null,
      classification: draft.classification.trim(),
      tier: draft.tier.trim(),
      is_active: draft.is_active,
      sort_order: draft.sort_order,
      material_ids: draft.material_ids,
      final_material_id: draft.final_material_id || null,
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (draft.id) await adminPatchBadgePath(draft.id, input);
      else await adminCreateBadgePath(input);
      setDraft(null);
      setNotice(`Jalur "${input.name}" tersimpan.`);
      await reload();
    } catch {
      setError("Jalur gagal disimpan. Cek slug-nya, mungkin sudah dipakai jalur lain.");
    } finally {
      setBusy(false);
    }
  };

  const hapus = async (p: AdminBadgePath) => {
    if (!await confirm(`Hapus jalur "${p.name}"? Badge yang sudah didapat member ikut hilang.`, { title: "Hapus Jalur?", destructive: true, confirmLabel: "Hapus" })) return;
    setBusy(true);
    setError("");
    try {
      await adminDeleteBadgePath(p.id);
      if (draft?.id === p.id) setDraft(null);
      setNotice(`Jalur "${p.name}" dihapus.`);
      await reload();
    } catch {
      setError("Jalur gagal dihapus. Coba lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  const materiTerpilih = materials.filter((m) =>
    draft?.material_ids.includes(m.id),
  );

  return (
    <section aria-labelledby="bank-jalur-badge" className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
        <Kepala
          id="bank-jalur-badge"
          judul="Jalur Badge"
          keterangan="Member menyelesaikan materi syarat dan praktik akhir untuk dapat badge."
        />
        </div>
        {!draft ? (
          <button
            type="button"
            disabled={!paths || loadFailed}
            title={!paths || loadFailed ? "Tunggu jalur badge termuat dulu" : undefined}
            className="aks-btn-primary shrink-0 shadow-lift disabled:opacity-60"
            onClick={() => {
              const awal = draftKosong();
              setDraft(awal);
              setDraftAwal(JSON.stringify(awal));
              setMateriQuery("");
              setError("");
              setNotice("");
            }}
          >
            + Jalur Baru
          </button>
        ) : null}
      </div>
      <Pesan error={error} notice={notice} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {lastLoadedAt ? (
          <span className="text-[12px] text-ink/50 dark:text-white/50" role="status">
            {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
          </span>
        ) : null}
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void reload()}>Muat Ulang</button>
      </div>

      <div className="mt-5">
        <AdminList
          labelHeader="Nama Jalur"
          searchPlaceholder="Cari jalur badge\u2026"
          filterLabel="Semua tipe"
          countLabel="jalur"
          countText={loadFailed && (paths ?? []).length === 0
            ? "Jumlah jalur belum diketahui"
            : undefined}
          loading={!paths}
          loadingText="Memuat jalur badge\u2026"
          emptyText={loadFailed
            ? "Jalur badge belum termuat. Coba Muat Ulang di atas."
            : "Belum ada jalur badge. Klik Jalur Baru buat bikin yang pertama."}
          defaultSort="urutan"
          items={(paths ?? []).map((path) => ({
            id: path.id,
            label: path.name,
            search: `${path.description} ${path.classification} ${path.tier} ${path.type_name ?? ""}`,
            filter: path.type_name || undefined,
            order: path.sort_order,
            detail: [
              ["Nama jalur", path.name],
              ["Slug", path.slug],
              ["Deskripsi", path.description],
              ["Tipe materi", path.type_name ?? ""],
              ["Klasifikasi", path.classification],
              ["Tier", path.tier],
              ["Status", path.is_active ? "Aktif" : "Nonaktif"],
              ["Materi syarat", `${path.material_ids.length} materi`],
              ["Urutan tampil", String(path.sort_order)],
            ] as [string, string][],
            actions: (
              <>
                <button type="button" disabled={busy} onClick={() => edit(path)} className="aks-btn-ghost aks-btn-sm">Edit</button>
                <button type="button" disabled={busy} onClick={() => void hapus(path)} className="aks-btn-ghost aks-btn-sm text-danger">Hapus</button>
              </>
            ),
          }))}
        />
      </div>

      {draft ? (
        <AdminSheet open title={draft.id ? `Edit Jalur: ${draft.name}` : "Jalur Baru"}
          dirty={draftAwal !== null && JSON.stringify(draft) !== draftAwal}
          closeDisabled={busy}
          onClose={() => setDraft(null)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void simpan();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="aks-label">Nama jalur</span>
              <input
                className="aks-input"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Contoh: Fondasi Dialog"
              />
            </label>
            <label className="block">
              <span className="aks-label">Slug (kosongkan = otomatis)</span>
              <input
                className="aks-input"
                value={draft.slug}
                onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                placeholder={slugify(draft.name) || "fondasi-dialog"}
              />
            </label>
            <div>
              <span className="aks-label">Tipe materi</span>
              <AdminSelect ariaLabel="Tipe materi" className="mt-1.5" value={draft.type_id}
                onChange={(v) => setDraft({ ...draft, type_id: v })}
                options={[
                  { value: "", label: "Tanpa Tipe" },
                  ...types.map((t) => ({ value: t.id, label: t.name })),
                ]} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {([
                ["Klasifikasi", "classification", "Contoh: Dialog"],
                ["Tier", "tier", "Contoh: Dasar"],
              ] as const).map(([label, key, placeholder]) => {
                const existing = [...new Set((paths ?? []).map((x) => x[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
                const isCustom = draft[key] !== "" && !existing.includes(draft[key]);
                return (
                  <div key={key}>
                    <span className="aks-label">{label}</span>
                    <AdminSelect ariaLabel={label} className="mt-1.5"
                      value={isCustom ? "__lain" : draft[key]}
                      onChange={(v) => setDraft({ ...draft, [key]: v === "__lain" ? draft[key] || " " : v })}
                      options={[
                        { value: "", label: `Tanpa ${label}` },
                        ...existing.map((v) => ({ value: v, label: v })),
                        { value: "__lain", label: "Lainnya (isi sendiri)" },
                      ]} />
                    {isCustom || draft[key] === " " ? (
                      <input
                        className="aks-input"
                        aria-label={`${label} isi sendiri`}
                        value={draft[key].trim() === "" && draft[key] !== "" ? "" : draft[key]}
                        autoFocus={draft[key] === " "}
                        onChange={(e) => setDraft({ ...draft, [key]: e.target.value || " " })}
                        placeholder={placeholder}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="aks-label">Deskripsi</span>
            <textarea
              rows={2}
              className="aks-input resize-y"
              value={draft.description}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
              placeholder="Jalur ini buat siapa dan belajar apa…"
            />
          </label>

          <div>
            <p className="aks-label">
              {`Materi syarat (${draft.material_ids.length} dipilih)`}
            </p>
            {materials.length >= 500 ? (
              <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Daftar dibatasi 500 materi pertama; materi syarat di luar itu tetap tersimpan tapi tidak tampil di sini.
              </p>
            ) : null}
            {materials.length === 0 ? (
              <p className="mt-2 text-sm text-ink/60 dark:text-white/60">
                Belum ada materi. Bikin materinya dulu di Studio Materi.
              </p>
            ) : (
              <>
              <input
                type="search"
                value={materiQuery}
                onChange={(e) => setMateriQuery(e.target.value)}
                placeholder="Cari materi syarat…"
                aria-label="Cari materi syarat"
                className="aks-input mt-1.5 min-h-[44px] rounded-full"
              />
              <div className="mt-1.5 max-h-64 space-y-1 overflow-auto overscroll-contain rounded-[16px] border border-ink/10 bg-white/70 p-2 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04]">
                {materials
                  .filter((m) => `${m.title} ${materiTypeLabel(m)}`.toLowerCase().includes(materiQuery.trim().toLowerCase()))
                  .map((m) => {
                  const dipilih = draft.material_ids.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                        dipilih
                          ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                          : "text-ink/80 hover:bg-ink/[0.04] dark:text-white/80 dark:hover:bg-white/[0.05]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={dipilih}
                        onChange={(e) => {
                          const ids = e.target.checked
                            ? [...draft.material_ids, m.id]
                            : draft.material_ids.filter((id) => id !== m.id);
                          setDraft({
                            ...draft,
                            material_ids: ids,
                            final_material_id: ids.includes(
                              draft.final_material_id,
                            )
                              ? draft.final_material_id
                              : "",
                          });
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{m.title}</span>
                      <span className="shrink-0 text-[12px] font-bold text-ink/50 dark:text-white/50">
                        {materiTypeLabel(m)}
                      </span>
                    </label>
                  );
                  })}
                {materials.filter((m) => `${m.title} ${materiTypeLabel(m)}`.toLowerCase().includes(materiQuery.trim().toLowerCase())).length === 0 ? (
                  <p className="px-3 py-3 text-sm text-ink/55 dark:text-white/55">Tidak ada materi yang cocok.</p>
                ) : null}
              </div>
              </>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className="aks-label">Materi praktik akhir</span>
              <AdminSelect ariaLabel="Materi praktik akhir" className="mt-1.5" value={draft.final_material_id}
                disabled={materiTerpilih.length === 0}
                onChange={(v) => setDraft({ ...draft, final_material_id: v })}
                options={[
                  { value: "", label: "Tanpa praktik akhir" },
                  ...materiTerpilih.map((m) => ({ value: m.id, label: m.title })),
                ]} />
              <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Syarat terakhir badge; aktifkan praktiknya di Studio Materi.
              </span>
            </div>
            <div className="grid grid-cols-2 items-end gap-3">
              <label className="block">
                <span className="aks-label">Urutan tampil</span>
                <input
                  type="number"
                  className="aks-input tabular-nums"
                  value={draft.sort_order || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sort_order: Number(e.target.value) || 0,
                    })
                  }
                  placeholder="0"
                />
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  onChange={(e) =>
                    setDraft({ ...draft, is_active: e.target.checked })
                  }
                />
                Aktif
              </label>
            </div>
          </div>

          {error ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">{error}</p> : null}
          <div className="flex flex-wrap gap-2.5">
            <button type="submit" disabled={busy} className="aks-btn-primary shadow-lift">
              {busy ? "Menyimpan…" : "Simpan Jalur"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
              className="aks-btn-secondary"
            >
              Batal
            </button>
          </div>
        </form>
        </AdminSheet>
      ) : null}
    </section>
  );
}
