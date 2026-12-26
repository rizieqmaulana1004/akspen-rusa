"use client";

// Panel admin Analisis Admin AKSPEN RUSA: antrean permintaan
// analisis member (bab/dialog/narasi) yang dinilai admin
// manusia. Baris label+aksi pola AdminList (scroll kotak,
// search/filter status/sort seragam), klik baris membuka
// popup detail (AdminSheet: kaca 70% blur, dirty-check):
// teks member + konteks karya + catatan + hasil AI bila ada,
// form rubrik skor per aspek (aspek bawaan per jenis dari
// lib/akspenAnalysisAdmin), kekuatan/masalah/saran, komentar
// per bagian (kutipan+komentar), Simpan Draf (status
// dinilai), Terbitkan Hasil (selesai + publish), Tolak
// (ditolak, alasan masuk saran supaya dibaca member).
// Section hanya dirender untuk izin analysis_manage
// (gate di AdminBankData + lib/akspenAdminPermissions);
// API-nya juga dijaga izin yang sama di server.

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminList } from "@/components/AdminList";
import { AiAnalysisCard } from "@/components/AiResultCard";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ANALYSIS_KIND_LABEL,
  ANALYSIS_STATUS_LABEL,
  adminGetAnalysisRequest,
  adminListAnalysisRequests,
  adminPatchAnalysisRequest,
  type AdminAnalysisRequest,
  type AnalysisSectionComment,
} from "@/lib/akspenAnalysisAdmin";

const CARD = "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";

type FormNilai = {
  scores: string[];
  strengths: string;
  problems: string;
  suggestions: string;
  sectionComments: AnalysisSectionComment[];
  rejectReason: string;
};

function formDari(item: AdminAnalysisRequest): FormNilai {
  return {
    scores: item.rubric.map((r) => (r.score === null ? "" : String(r.score))),
    strengths: item.strengths,
    problems: item.problems,
    suggestions: item.suggestions,
    sectionComments: item.sectionComments.map((c) => ({ ...c })),
    rejectReason: "",
  };
}

function tanggal(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusLabel(status: string): string {
  return ANALYSIS_STATUS_LABEL[status] ?? status;
}

function kindLabel(kind: string): string {
  return ANALYSIS_KIND_LABEL[kind] ?? kind;
}

export function AdminAntreanAnalisis() {
  const confirm = useConfirm();
  const [items, setItems] = useState<AdminAnalysisRequest[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);

  // Popup detail + form nilai (state di section supaya
  // dirty-check AdminList/AdminSheet bisa membacanya).
  const [detail, setDetail] = useState<AdminAnalysisRequest | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [form, setForm] = useState<FormNilai | null>(null);
  const [formAwal, setFormAwal] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [formNotice, setFormNotice] = useState("");
  const [busy, setBusy] = useState<"" | "draf" | "terbit" | "tolak">("");
  const detailSeqRef = useRef(0);

  const reload = useCallback(async () => {
    try {
      const { items: loaded, failedStatuses } =
        await adminListAnalysisRequests();
      if (failedStatuses.length === 4) {
        // Semua status gagal: bukan antrean kosong.
        setLoadFailed(true);
        setItems((prev) => prev ?? []);
        setError(
          "Antrean analisis belum bisa dimuat. Section ini hanya untuk admin berizin Analisis Admin; coba Muat Ulang.",
        );
        return;
      }
      setItems(loaded);
      setLoadFailed(false);
      setLastLoadedAt(new Date());
      setError(
        failedStatuses.length > 0
          ? `Sebagian antrean belum termuat (status ${failedStatuses.map(statusLabel).join(", ")}). Coba Muat Ulang.`
          : "",
      );
    } catch {
      setLoadFailed(true);
      setItems((prev) => prev ?? []);
      setError("Antrean analisis belum bisa dimuat. Coba Muat Ulang.");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const bukaDetail = useCallback((item: AdminAnalysisRequest) => {
    const seq = ++detailSeqRef.current;
    setDetail(item);
    const awal = formDari(item);
    setForm(awal);
    setFormAwal(JSON.stringify(awal));
    setFormError("");
    setFormNotice("");
    setDetailError("");
    setDetailLoading(true);
    // Daftar bisa saja tidak membawa teks lengkap: ambil
    // detailnya. Form dikunci selama memuat supaya editan
    // tidak tertimpa hasil detail.
    adminGetAnalysisRequest(item.id)
      .then((fresh) => {
        if (seq !== detailSeqRef.current) return;
        setDetail(fresh);
        const freshForm = formDari(fresh);
        setForm(freshForm);
        setFormAwal(JSON.stringify(freshForm));
      })
      .catch(() => {
        if (seq !== detailSeqRef.current) return;
        setDetailError(
          "Detail lengkap belum bisa dimuat; yang tampil data dari daftar. Penilaian tetap bisa disimpan.",
        );
      })
      .finally(() => {
        if (seq === detailSeqRef.current) setDetailLoading(false);
      });
  }, []);

  const dirty =
    form !== null && formAwal !== null && JSON.stringify(form) !== formAwal;

  const totalMaks = detail
    ? detail.rubric.reduce((sum, r) => sum + r.max, 0)
    : 0;
  const totalSkor = (form?.scores ?? []).reduce(
    (sum, s) => sum + (Number(s) || 0),
    0,
  );

  const validasiSkor = (wajibLengkap: boolean): string => {
    if (!detail || !form) return "Data permintaan belum siap.";
    for (let i = 0; i < detail.rubric.length; i += 1) {
      const raw = (form.scores[i] ?? "").trim();
      if (!raw) {
        if (wajibLengkap)
          return `Skor "${detail.rubric[i].aspect}" belum diisi.`;
        continue;
      }
      const score = Number(raw);
      if (Number.isNaN(score) || score < 0 || score > detail.rubric[i].max) {
        return `Skor "${detail.rubric[i].aspect}" harus 0 sampai ${detail.rubric[i].max}.`;
      }
    }
    return "";
  };

  const simpan = async (
    aksi: "draf" | "terbit" | "tolak",
    closeDetail: () => void,
  ) => {
    if (!detail || !form || busy) return;
    setFormError("");
    setFormNotice("");

    let suggestions = form.suggestions;
    if (aksi === "tolak") {
      const alasan = form.rejectReason.trim();
      if (!alasan) {
        setFormError(
          "Isi alasan penolakan dulu; alasan itu masuk ke saran dan dibaca member.",
        );
        return;
      }
      const barisAlasan = `Alasan penolakan: ${alasan}`;
      suggestions = suggestions.includes(barisAlasan)
        ? suggestions
        : [barisAlasan, suggestions.trim()].filter(Boolean).join("\n");
    }
    const skorError = validasiSkor(aksi === "terbit");
    if (skorError) {
      setFormError(skorError);
      return;
    }
    if (
      aksi === "terbit" &&
      !form.strengths.trim() &&
      !form.problems.trim() &&
      !suggestions.trim()
    ) {
      setFormError(
        "Isi minimal satu dari kekuatan, masalah, atau saran sebelum menerbitkan hasil.",
      );
      return;
    }

    const nama = detail.memberName || detail.memberUsername || "member";
    if (aksi === "terbit") {
      const ok = await confirm(
        `Terbitkan hasil analisis untuk ${nama} dengan total skor ${totalSkor} dari ${totalMaks}? Hasilnya langsung bisa dibaca member.`,
        { title: "Terbitkan Hasil?", confirmLabel: "Terbitkan" },
      );
      if (!ok) return;
    } else if (aksi === "tolak") {
      const ok = await confirm(
        `Tolak permintaan analisis ${nama}? Alasan penolakan masuk ke saran dan dibaca member.`,
        { title: "Tolak Permintaan?", destructive: true, confirmLabel: "Tolak" },
      );
      if (!ok) return;
    } else if (detail.status === "selesai") {
      const ok = await confirm(
        "Permintaan ini sudah selesai dan hasilnya terbit. Simpan sebagai draf akan menariknya kembali ke status Dinilai dan menyembunyikan hasil dari member. Lanjut?",
        { title: "Tarik ke Draf?", confirmLabel: "Simpan Draf" },
      );
      if (!ok) return;
    }

    setBusy(aksi);
    try {
      const status =
        aksi === "draf" ? "dinilai" : aksi === "terbit" ? "selesai" : "ditolak";
      const saved = await adminPatchAnalysisRequest(detail.id, {
        status,
        rubric: detail.rubric.map((r, i) => ({
          aspect: r.aspect,
          score:
            (form.scores[i] ?? "").trim() === ""
              ? null
              : Number(form.scores[i]),
          max: r.max,
        })),
        strengths: form.strengths,
        problems: form.problems,
        suggestions,
        sectionComments: form.sectionComments,
        publish: aksi !== "draf",
      });
      const updated: AdminAnalysisRequest = saved ?? {
        ...detail,
        status,
        published: aksi !== "draf",
        strengths: form.strengths,
        problems: form.problems,
        suggestions,
        sectionComments: form.sectionComments,
        rubric: detail.rubric.map((r, i) => ({
          ...r,
          score:
            (form.scores[i] ?? "").trim() === ""
              ? null
              : Number(form.scores[i]),
        })),
      };
      setItems((prev) =>
        (prev ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      setDetail(updated);
      const freshForm = formDari(updated);
      setForm(freshForm);
      setFormAwal(JSON.stringify(freshForm));
      if (aksi === "draf") {
        setFormNotice("Draf penilaian tersimpan. Lanjut kapan saja dari antrean.");
      } else {
        setNotice(
          aksi === "terbit"
            ? `Hasil analisis ${nama} diterbitkan (skor ${totalSkor}/${totalMaks}).`
            : `Permintaan analisis ${nama} ditolak; alasan sudah masuk saran.`,
        );
        closeDetail();
      }
    } catch {
      setFormError("Penilaian gagal disimpan. Coba lagi sebentar lagi.");
    } finally {
      setBusy("");
    }
  };

  const menunggu = (items ?? []).filter((i) => i.status === "menunggu").length;

  const isiDetail = (closeDetail: () => void) => {
    if (!detail || !form) {
      return <p className="text-sm text-ink/55 dark:text-white/55">Memuat detail…</p>;
    }
    const terkunci = detailLoading || busy !== "";
    return (
      <div>
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ink/60 dark:text-white/60">
          <span className="rounded-full bg-ice-soft px-3 py-1 font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {kindLabel(detail.kind)}
          </span>
          <span className="rounded-full bg-ink/[0.06] px-3 py-1 dark:bg-white/[0.08]">
            {statusLabel(detail.status)}
          </span>
          <span>
            {[
              detail.memberName || "Member",
              detail.memberUsername ? `@${detail.memberUsername}` : "",
              tanggal(detail.createdAt),
              detail.wordCount !== null ? `${detail.wordCount} kata` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>

        {detail.workTitle ? (
          <h3 className="mt-3 font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
            {detail.workTitle}
          </h3>
        ) : null}
        {detail.workContext ? (
          <div className="mt-3">
            <p className="aks-label">Konteks Karya</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-ink/80 dark:text-white/80">
              {detail.workContext}
            </p>
          </div>
        ) : null}
        {detail.memberNote ? (
          <div className="mt-3 rounded-[16px] bg-ice-soft/60 px-4 py-3 dark:bg-ice/10">
            <p className="aks-label">Catatan Member</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-ink/85 dark:text-white/85">
              {detail.memberNote}
            </p>
          </div>
        ) : null}

        <div className="mt-4">
          <p className="aks-label">Teks Member</p>
          {detail.text ? (
            <p className="mt-1.5 max-h-80 overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-[16px] bg-ink/[0.03] p-4 font-reader text-[15px] leading-7 text-ink/90 dark:bg-white/[0.04] dark:text-white/90">
              {detail.text}
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-ink/55 dark:text-white/55">
              {detailLoading
                ? "Memuat teks…"
                : "Teks tidak ikut terkirim dari server."}
            </p>
          )}
        </div>

        {detail.aiResult ? (
          <div className="mt-4">
            <p className="aks-label">Hasil AI (Rujukan)</p>
            <div className="mt-1.5">
              <AiAnalysisCard reply={detail.aiResult} />
            </div>
          </div>
        ) : null}

        {detailError ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
            {detailError}
          </p>
        ) : null}

        <fieldset disabled={terkunci} className="mt-5 min-w-0">
          <legend className="aks-label">
            {`Rubrik ${kindLabel(detail.kind)} · total ${totalSkor} / ${totalMaks}`}
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {detail.rubric.map((r, i) => (
              <label
                key={`${r.aspect}-${i}`}
                className="flex flex-wrap items-center gap-2"
              >
                <span className="min-w-0 flex-1 break-words text-sm font-semibold text-ink/80 dark:text-white/80">
                  {`${r.aspect} `}
                  <span className="font-medium tabular-nums text-ink/50 dark:text-white/50">
                    {`(maks ${r.max})`}
                  </span>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={r.max}
                  aria-label={`Skor ${r.aspect}`}
                  className="aks-input mt-0 w-24 shrink-0 tabular-nums"
                  value={form.scores[i] ?? ""}
                  placeholder="0"
                  onChange={(e) =>
                    setForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            scores: prev.scores.map((s, j) =>
                              j === i ? e.target.value : s,
                            ),
                          }
                        : prev,
                    )
                  }
                />
              </label>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {(
              [
                ["strengths", "Kekuatan", "Yang sudah kuat dari teks ini…"],
                ["problems", "Masalah", "Masalah utama yang perlu dibenahi…"],
                ["suggestions", "Saran", "Langkah revisi konkret untuk member…"],
              ] as const
            ).map(([key, label, placeholder]) => (
              <label key={key} className="block">
                <span className="aks-label">{`${label} (satu poin per baris)`}</span>
                <textarea
                  rows={3}
                  className="aks-input resize-y"
                  value={form[key]}
                  placeholder={placeholder}
                  onChange={(e) =>
                    setForm((prev) =>
                      prev ? { ...prev, [key]: e.target.value } : prev,
                    )
                  }
                />
              </label>
            ))}
          </div>

          <div className="mt-5">
            <p className="aks-label">Komentar Per Bagian</p>
            <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Kutip potongan teksnya, lalu komentarnya. Member membaca
              pasangan kutipan dan komentar ini di hasil analisis.
            </p>
            <div className="mt-2 space-y-3">
              {form.sectionComments.map((comment, i) => (
                <div
                  key={i}
                  className="rounded-[16px] border border-ink/10 p-3 dark:border-white/10"
                >
                  <label className="block">
                    <span className="aks-label">{`Kutipan ${i + 1}`}</span>
                    <textarea
                      rows={2}
                      className="aks-input resize-y font-reader"
                      value={comment.quote}
                      placeholder="Salin potongan teks dari tulisan member…"
                      onChange={(e) =>
                        setForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                sectionComments: prev.sectionComments.map(
                                  (c, j) =>
                                    j === i ? { ...c, quote: e.target.value } : c,
                                ),
                              }
                            : prev,
                        )
                      }
                    />
                  </label>
                  <label className="mt-2 block">
                    <span className="aks-label">{`Komentar ${i + 1}`}</span>
                    <textarea
                      rows={2}
                      className="aks-input resize-y"
                      value={comment.comment}
                      placeholder="Komentar untuk kutipan di atas…"
                      onChange={(e) =>
                        setForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                sectionComments: prev.sectionComments.map(
                                  (c, j) =>
                                    j === i
                                      ? { ...c, comment: e.target.value }
                                      : c,
                                ),
                              }
                            : prev,
                        )
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="aks-btn-ghost aks-btn-sm mt-2 text-danger"
                    onClick={() =>
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              sectionComments: prev.sectionComments.filter(
                                (_, j) => j !== i,
                              ),
                            }
                          : prev,
                      )
                    }
                  >
                    Hapus Komentar Ini
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="aks-btn-secondary aks-btn-sm mt-3"
              onClick={() =>
                setForm((prev) =>
                  prev
                    ? {
                        ...prev,
                        sectionComments: [
                          ...prev.sectionComments,
                          { quote: "", comment: "" },
                        ],
                      }
                    : prev,
                )
              }
            >
              Tambah Komentar Bagian
            </button>
          </div>

          <label className="mt-5 block">
            <span className="aks-label">Alasan Penolakan (bila ditolak)</span>
            <textarea
              rows={2}
              className="aks-input resize-y"
              value={form.rejectReason}
              placeholder="Mis. teks di luar jenis analisis yang dipilih; kirim ulang sebagai Analisis Dialog…"
              onChange={(e) =>
                setForm((prev) =>
                  prev ? { ...prev, rejectReason: e.target.value } : prev,
                )
              }
            />
            <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">
              Tombol Tolak memasukkan alasan ini ke kolom Saran, jadi member
              tetap membacanya.
            </span>
          </label>
        </fieldset>

        {formError ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
            {formError}
          </p>
        ) : null}
        {formNotice ? (
          <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">
            {formNotice}
          </p>
        ) : null}
        {detailLoading ? (
          <p role="status" className="mt-4 text-sm text-ink/55 dark:text-white/55">
            Memuat detail lengkap…
          </p>
        ) : null}

        <div className="sticky bottom-0 z-10 -mx-1 mt-5 flex flex-wrap gap-2.5 border-t border-ink/10 bg-white/70 px-1 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70">
          <button
            type="button"
            disabled={terkunci}
            onClick={() => void simpan("terbit", closeDetail)}
            className="aks-btn-primary shadow-lift disabled:opacity-60"
          >
            {busy === "terbit"
              ? "Menerbitkan…"
              : detail.status === "selesai"
                ? "Terbitkan Ulang"
                : "Terbitkan Hasil"}
          </button>
          <button
            type="button"
            disabled={terkunci}
            onClick={() => void simpan("draf", closeDetail)}
            className="aks-btn-secondary disabled:opacity-60"
          >
            {busy === "draf" ? "Menyimpan…" : "Simpan Draf"}
          </button>
          <button
            type="button"
            disabled={terkunci}
            onClick={() => void simpan("tolak", closeDetail)}
            className="aks-btn-danger disabled:opacity-60"
          >
            {busy === "tolak" ? "Menolak…" : "Tolak"}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section aria-labelledby="bank-antrean-analisis" className={CARD}>
      <div>
        <h2
          id="bank-antrean-analisis"
          className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
        >
          Antrean Analisis
        </h2>
        <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
        <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
          Nilai permintaan Analisis Bab, Dialog, dan Narasi dari member per
          rubrik, lalu terbitkan hasilnya atau tolak dengan alasan.
        </p>
      </div>

      {error ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[16px] bg-danger-soft px-4 py-3 ring-1 ring-inset ring-danger/25 dark:bg-danger/15 dark:ring-danger/30">
          <p role="alert" className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">
            {error}
          </p>
          <button
            type="button"
            className="aks-btn-secondary aks-btn-sm shrink-0"
            onClick={() => void reload()}
          >
            Muat Ulang
          </button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">
          {notice}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-ice-soft/80 px-3 text-[12px] font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/20 backdrop-blur dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
          {items === null
            ? loadFailed
              ? "Antrean belum termuat"
              : "Memuat antrean…"
            : `${menunggu} menunggu · ${items.length} permintaan`}
        </span>
        {lastLoadedAt ? (
          <span className="text-[12px] text-ink/50 dark:text-white/50" role="status">
            {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
          </span>
        ) : null}
        <button
          type="button"
          className="aks-btn-ghost aks-btn-sm"
          onClick={() => void reload()}
        >
          Muat Ulang
        </button>
      </div>

      <div className="mt-5">
        <AdminList
          labelHeader="Permintaan Analisis"
          searchPlaceholder="Cari member / judul karya / jenis…"
          filterLabel="Semua status"
          countLabel="permintaan"
          countText={
            loadFailed && (items ?? []).length === 0
              ? "Jumlah permintaan belum diketahui"
              : undefined
          }
          loading={items === null && !loadFailed}
          loadingText="Memuat antrean analisis…"
          emptyText={
            loadFailed
              ? "Antrean belum termuat. Coba Muat Ulang di atas."
              : "Belum ada permintaan analisis dari member."
          }
          defaultSort="urutan"
          detailDirty={dirty}
          detailCloseDisabled={busy !== ""}
          onOpenDetail={(id) => {
            const item = (items ?? []).find((i) => i.id === id);
            if (item) bukaDetail(item);
          }}
          items={(items ?? []).map((item, idx) => ({
            id: item.id,
            label:
              item.workTitle ||
              item.memberName ||
              item.memberUsername ||
              "Permintaan analisis",
            sublabel: [
              item.memberName || item.memberUsername,
              kindLabel(item.kind),
              statusLabel(item.status),
              tanggal(item.createdAt),
            ]
              .filter(Boolean)
              .join(" · "),
            search: `${item.memberName} ${item.memberUsername} ${item.memberEmail} ${item.workTitle} ${kindLabel(item.kind)} ${item.kind}`,
            filter: statusLabel(item.status),
            order: idx,
            detailTitle: `${kindLabel(item.kind)} — ${item.memberName || item.memberUsername || "Member"}`,
            detailNode: (closeDetail: () => void) =>
              detail?.id === item.id ? (
                isiDetail(closeDetail)
              ) : (
                <p className="text-sm text-ink/55 dark:text-white/55">
                  Memuat detail…
                </p>
              ),
            actions: (openDetail: () => void) => (
              <button
                type="button"
                className="aks-btn-ghost aks-btn-sm"
                onClick={openDetail}
              >
                {item.status === "menunggu" || item.status === "dinilai"
                  ? "Nilai"
                  : "Lihat"}
              </button>
            ),
          }))}
        />
      </div>
    </section>
  );
}
