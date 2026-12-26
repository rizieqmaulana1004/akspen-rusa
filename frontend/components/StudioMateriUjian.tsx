"use client";

// Panel ujian per materi di Studio Materi: Tes Pemahaman dan
// Praktik. Daftar soal/rubrik cuma label nama + Edit/Hapus;
// nulisnya di popup card dengan form yang gede lega (Rizieq
// 2026-12-26: nulis di tempat kecil susah). Jawaban benar dan
// jumlah pilihan pakai dropdown.
import { useEffect, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import { AdminSelect } from "@/components/AdminUi";
import {
  adminGetMateriPractice,
  adminGetMateriQuiz,
  adminPutMateriPractice,
  adminPutMateriQuiz,
  type AdminQuiz,
  type AdminQuizQuestion,
  type MateriPractice,
} from "@/lib/akspenUjian";

const PANEL =
  "rounded-[24px] border border-ink/10 bg-white/70 p-5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70";
const ROW =
  "flex min-h-[52px] items-center gap-2 rounded-2xl border border-ink/10 bg-white/55 px-4 py-2 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]";
// Form nulis gede lega: teks besar, area tinggi.
const AREA =
  "aks-input min-h-[180px] w-full resize-y text-base leading-7";
const AREA_KECIL =
  "aks-input min-h-[72px] w-full resize-y text-base leading-7";

function PanelHead({ judul, keterangan }: { judul: string; keterangan: string }) {
  return (
    <div>
      <h2 className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">{judul}</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-10 rounded-full bg-ice" />
      <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">{keterangan}</p>
    </div>
  );
}

function Pesan({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 text-sm font-semibold text-success dark:text-success-bright">{notice}</p> : null}
    </>
  );
}

function PopupHead({ judul, onClose }: { judul: string; onClose: () => void }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="font-reader text-[20px] font-bold text-ink dark:text-white">{judul}</h3>
      <button type="button" aria-label="Tutup" onClick={onClose}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-lg text-ink/60 dark:bg-white/[0.07] dark:text-white/60">×</button>
    </div>
  );
}

const soalBaru = (): AdminQuizQuestion => ({ question: "", options: ["", "", "", ""], correct_index: 0 });

function PopupSoal({
  awal, judul, onClose, onSimpan,
}: {
  awal: AdminQuizQuestion;
  judul: string;
  onClose: () => void;
  onSimpan: (q: AdminQuizQuestion) => void;
}) {
  const [draft, setDraft] = useState<AdminQuizQuestion>({
    question: awal.question,
    options: [...awal.options],
    correct_index: awal.correct_index,
  });
  const [error, setError] = useState("");

  const setJumlah = (n: number) => {
    const options = Array.from({ length: n }, (_, i) => draft.options[i] ?? "");
    setDraft({ ...draft, options, correct_index: Math.min(draft.correct_index, n - 1) });
  };

  const simpan = () => {
    const question = draft.question.trim();
    const options = draft.options.map((o) => o.trim());
    if (!question) { setError("Pertanyaannya belum ditulis."); return; }
    if (question.length > 1000) { setError("Pertanyaan maksimal 1000 karakter."); return; }
    if (options.some((o) => !o)) { setError("Semua pilihan jawaban wajib terisi."); return; }
    if (options.some((o) => o.length > 300)) { setError("Pilihan jawaban maksimal 300 karakter."); return; }
    const seen = new Set<string>();
    for (const o of options) {
      const key = o.toLowerCase();
      if (seen.has(key)) { setError("Pilihan jawaban tidak boleh sama persis."); return; }
      seen.add(key);
    }
    onSimpan({ question, options, correct_index: draft.correct_index });
  };

  return (
    <ModalShell label={judul} onClose={onClose} frosted closeOnBack panelClassName="max-w-xl">
      <PopupHead judul={judul} onClose={onClose} />
      <label className="block">
        <span className="aks-label">Pertanyaan</span>
        <textarea autoFocus rows={6} className={AREA} value={draft.question}
          onChange={(e) => setDraft({ ...draft, question: e.target.value })}
          placeholder="Tulis pertanyaannya di sini, lega…" />
      </label>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <span className="aks-label">Jumlah pilihan</span>
          <AdminSelect ariaLabel="Jumlah pilihan" className="mt-1.5" value={String(draft.options.length)}
            onChange={(v) => setJumlah(Number(v))}
            options={[2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} pilihan` }))} />
        </div>
        <div>
          <span className="aks-label">Jawaban benar</span>
          <AdminSelect ariaLabel="Jawaban benar" className="mt-1.5" value={String(draft.correct_index)}
            onChange={(v) => setDraft({ ...draft, correct_index: Number(v) })}
            options={draft.options.map((_, i) => ({
              value: String(i),
              label: `Pilihan ${String.fromCharCode(65 + i)}`,
            }))} />
        </div>
      </div>

      <p className="aks-label mt-5">Pilihan jawaban</p>
      <div className="mt-1.5 space-y-3">
        {draft.options.map((option, oi) => (
          <label key={oi} className="block">
            <span className="aks-label">
              {`Pilihan ${String.fromCharCode(65 + oi)}${draft.correct_index === oi ? " · jawaban benar" : ""}`}
            </span>
            <textarea rows={2} className={AREA_KECIL} value={option}
              onChange={(e) => setDraft({
                ...draft,
                options: draft.options.map((o, j) => (j === oi ? e.target.value : o)),
              })}
              placeholder={`Tulis pilihan ${String.fromCharCode(65 + oi)}…`} />
          </label>
        ))}
      </div>

      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" onClick={simpan} className="aks-btn-primary shadow-lift">Simpan Soal</button>
        <button type="button" onClick={onClose} className="aks-btn-secondary">Batal</button>
      </div>
    </ModalShell>
  );
}

function PanelTes({ materialId }: { materialId: string }) {
  const confirm = useConfirm();
  const [quiz, setQuiz] = useState<AdminQuiz | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Gagal muat: form tidak dibuka sama sekali (bukan tes kosong
  // yang bisa disimpan menimpa tes asli). Muat ulang dulu.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // index soal yang lagi diedit; -1 = soal baru; null = popup tutup
  const [editIdx, setEditIdx] = useState<number | null>(null);
  // Snapshot tersimpan: perubahan daftar/nilai belum berlaku
  // sampai Simpan Tes — ditandai jelas, bukan diam-diam.
  const [savedQuiz, setSavedQuiz] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoadError(false);
    adminGetMateriQuiz(materialId)
      .then((q) => { if (alive) { setQuiz(q); setSavedQuiz(JSON.stringify(q)); } })
      .catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [materialId, reloadKey]);

  if (!quiz) {
    return (
      <section aria-label="Tes Pemahaman" className={PANEL}>
        <PanelHead judul="Tes Pemahaman"
          keterangan={loadError
            ? "Tes yang tersimpan belum bisa dimuat. Form tidak dibuka supaya tes asli tidak tertimpa."
            : "Memuat tes…"} />
        {loadError ? (
          <button type="button" className="aks-btn-secondary mt-4"
            onClick={() => setReloadKey((k) => k + 1)}>Muat Ulang Tes</button>
        ) : null}
      </section>
    );
  }

  const simpan = async () => {
    if (quiz.pass_score < 1 || quiz.pass_score > 100) {
      setError("Nilai lulus harus 1 sampai 100.");
      return;
    }
    if (quiz.questions.length > 50) {
      setError("Tes maksimal 50 soal.");
      return;
    }
    if (quiz.questions.length === 0 &&
        !await confirm("Simpan tes kosong? Tes Pemahaman materi ini akan dihapus.", { title: "Hapus Tes?", destructive: true, confirmLabel: "Hapus Tes" }))
      return;
    setBusy(true); setError(""); setNotice("");
    try {
      await adminPutMateriQuiz(materialId, quiz);
      setSavedQuiz(JSON.stringify(quiz));
      setNotice(quiz.questions.length === 0
        ? "Tes dikosongkan. Materi ini tidak punya Tes Pemahaman."
        : `Tes tersimpan (${quiz.questions.length} soal).`);
    } catch {
      setError("Tes gagal disimpan. Coba lagi sebentar lagi.");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="studio-tes" className={PANEL}>
      <div id="studio-tes">
        <PanelHead judul="Tes Pemahaman"
          keterangan="Satu alur: atur soal di daftar ini, lalu klik Simpan Tes supaya berlaku. Perubahan belum tersimpan ditandai di bawah. Kosongkan semua soal lalu simpan untuk menghapus tes." />
      </div>

      <label className="mt-4 block max-w-[220px]">
        <span className="aks-label">Nilai lulus (1–100)</span>
        <input type="number" min={1} max={100} step={1} className="aks-input tabular-nums"
          aria-invalid={quiz.pass_score < 1 || quiz.pass_score > 100}
          aria-describedby="nilai-lulus-hint"
          value={quiz.pass_score || ""}
          placeholder="70"
          onChange={(e) => setQuiz({ ...quiz, pass_score: Number(e.target.value) || 0 })} />
        <span id="nilai-lulus-hint" role={quiz.pass_score < 1 || quiz.pass_score > 100 ? "alert" : undefined}
          className={`mt-1 block text-[12px] font-semibold leading-5 ${quiz.pass_score < 1 || quiz.pass_score > 100 ? "text-danger dark:text-danger-bright" : "text-ink/55 dark:text-white/55"}`}>
          {quiz.pass_score < 1 || quiz.pass_score > 100
            ? "Nilai lulus harus 1 sampai 100."
            : `Member lulus bila nilainya ${quiz.pass_score} atau lebih.`}
        </span>
      </label>
      {savedQuiz !== null && savedQuiz !== JSON.stringify(quiz) ? (
        <p role="status" className="mt-3 inline-flex rounded-full bg-warning-soft px-3 py-1.5 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
          Ada perubahan belum tersimpan — klik Simpan Tes supaya berlaku.
        </p>
      ) : null}

      <div className="mt-5 max-h-[420px] space-y-2 overflow-y-auto overscroll-contain pr-1">
        {quiz.questions.length === 0 ? (
          <p className="text-sm text-ink/55 dark:text-white/55">Belum ada soal.</p>
        ) : quiz.questions.map((q, i) => (
          <div key={i} className={ROW}>
            <button type="button" onClick={() => setEditIdx(i)}
              className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-bold text-ink dark:text-white">{`Soal ${i + 1}`}</span>
              <span className="block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">
                {q.question.trim() || "(pertanyaan kosong)"}
              </span>
            </button>
            <button type="button" disabled={i === 0} aria-label={`Naikkan soal ${i + 1}`}
              onClick={() => {
                const questions = [...quiz.questions];
                [questions[i - 1], questions[i]] = [questions[i], questions[i - 1]];
                setQuiz({ ...quiz, questions });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 disabled:opacity-40">{"↑"}</button>
            <button type="button" disabled={i === quiz.questions.length - 1} aria-label={`Turunkan soal ${i + 1}`}
              onClick={() => {
                const questions = [...quiz.questions];
                [questions[i + 1], questions[i]] = [questions[i], questions[i + 1]];
                setQuiz({ ...quiz, questions });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 disabled:opacity-40">{"↓"}</button>
            <button type="button" onClick={() => setEditIdx(i)} className="aks-btn-ghost aks-btn-sm shrink-0">Edit</button>
            <button type="button"
              onClick={async () => {
                const ok = await confirm(
                  `Soal ${i + 1} akan dihapus dari daftar. Perubahan baru berlaku setelah Simpan Tes.`,
                  { title: "Hapus Soal?", destructive: true, confirmLabel: "Hapus Soal" },
                );
                if (ok) setQuiz({ ...quiz, questions: quiz.questions.filter((_, j) => j !== i) });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 font-bold text-danger">Hapus</button>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" disabled={quiz.questions.length >= 50}
          title={quiz.questions.length >= 50 ? "Tes maksimal 50 soal" : undefined}
          onClick={() => setEditIdx(-1)} className="aks-btn-secondary disabled:opacity-60">+ Tambah Soal</button>
        <button type="button" disabled={busy} onClick={() => void simpan()} className="aks-btn-primary shadow-lift">
          {busy ? "Menyimpan…" : "Simpan Tes"}
        </button>
      </div>
      <Pesan error={error} notice={notice} />

      {editIdx !== null ? (
        <PopupSoal
          judul={editIdx === -1 ? "Soal Baru" : `Edit Soal ${editIdx + 1}`}
          awal={editIdx === -1 ? soalBaru() : quiz.questions[editIdx]}
          onClose={() => setEditIdx(null)}
          onSimpan={(q) => {
            setQuiz({
              ...quiz,
              questions: editIdx === -1
                ? [...quiz.questions, q]
                : quiz.questions.map((x, j) => (j === editIdx ? q : x)),
            });
            setEditIdx(null);
            setNotice("Soal masuk daftar. Klik Simpan Tes supaya berlaku untuk member.");
          }}
        />
      ) : null}
    </section>
  );
}

function PanelPraktik({ materialId }: { materialId: string }) {
  const confirm = useConfirm();
  const [practice, setPractice] = useState<MateriPractice | null>(null);
  const [savedPractice, setSavedPractice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Sama seperti PanelTes: gagal muat = form tidak dibuka,
  // bukan praktik kosong yang bisa menimpa yang asli.
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editSoal, setEditSoal] = useState(false);
  const [editRubrik, setEditRubrik] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    setLoadError(false);
    adminGetMateriPractice(materialId)
      .then((p) => { if (alive) { setPractice(p); setSavedPractice(JSON.stringify(p)); } })
      .catch(() => { if (alive) setLoadError(true); });
    return () => { alive = false; };
  }, [materialId, reloadKey]);

  if (!practice) {
    return (
      <section aria-label="Praktik" className={PANEL}>
        <PanelHead judul="Praktik"
          keterangan={loadError
            ? "Praktik yang tersimpan belum bisa dimuat. Form tidak dibuka supaya praktik asli tidak tertimpa."
            : "Memuat praktik…"} />
        {loadError ? (
          <button type="button" className="aks-btn-secondary mt-4"
            onClick={() => setReloadKey((k) => k + 1)}>Muat Ulang Praktik</button>
        ) : null}
      </section>
    );
  }

  const totalMaks = practice.rubric.reduce((sum, r) => sum + (r.max || 0), 0);

  const simpan = async () => {
    const rubric = practice.rubric.map((r) => ({ label: r.label.trim(), max: r.max }));
    if (practice.enabled) {
      if (!practice.prompt.trim()) { setError("Soal praktik wajib diisi kalau praktik diaktifkan."); return; }
      if (rubric.length === 0 || rubric.some((r) => !r.label || r.max <= 0)) {
        setError("Rubrik butuh minimal satu baris, label terisi, skor maks di atas 0.");
        return;
      }
      if (practice.max_words < 1) {
        setError("Praktik aktif butuh maks. kata di atas 0 (atur di Edit Soal Praktik).");
        return;
      }
    }
    if (rubric.length > 10) { setError("Rubrik maksimal 10 baris."); return; }
    const seenLabel = new Set<string>();
    for (const r of rubric) {
      if (!r.label) continue;
      const key = r.label.toLowerCase();
      if (seenLabel.has(key)) { setError("Label rubrik tidak boleh sama persis."); return; }
      seenLabel.add(key);
    }
    if (practice.min_words < 0 || practice.max_words < 0 ||
        (practice.max_words > 0 && practice.min_words > practice.max_words)) {
      setError("Batas kata tidak masuk akal: minimum tidak boleh lewat maksimum.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await adminPutMateriPractice(materialId, { ...practice, prompt: practice.prompt.trim(), rubric });
      setSavedPractice(JSON.stringify({ ...practice, prompt: practice.prompt.trim(), rubric }));
      setNotice(practice.enabled ? "Praktik tersimpan dan aktif." : "Praktik tersimpan (nonaktif).");
    } catch {
      setError("Praktik gagal disimpan. Coba lagi sebentar lagi.");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="studio-praktik" className={PANEL}>
      <div id="studio-praktik">
        <PanelHead judul="Praktik"
          keterangan="Tugas menulis yang terbuka setelah Tes Pemahaman lulus, dinilai admin pakai rubrik. Satu alur: atur di sini, lalu klik Simpan Praktik supaya berlaku." />
      </div>

      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
        <input type="checkbox" checked={practice.enabled}
          onChange={(e) => setPractice({ ...practice, enabled: e.target.checked })} />
        Aktifkan praktik untuk materi ini
      </label>

      {savedPractice !== null && savedPractice !== JSON.stringify(practice) ? (
        <p role="status" className="mt-3 inline-flex rounded-full bg-warning-soft px-3 py-1.5 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
          Ada perubahan belum tersimpan — klik Simpan Praktik supaya berlaku.
        </p>
      ) : null}
      <div className="mt-4 space-y-2">
        <div className={ROW}>
          <button type="button" onClick={() => setEditSoal(true)}
            className="min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-bold text-ink dark:text-white">Soal Praktik</span>
            <span className="block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">
              {practice.prompt.trim() || "(soal belum ditulis)"}
            </span>
          </button>
          <button type="button" onClick={() => setEditSoal(true)} className="aks-btn-ghost aks-btn-sm shrink-0">Edit</button>
        </div>
      </div>

      <p className="aks-label mt-5">
        {`Rubrik penilaian${totalMaks > 0 ? ` · total maks ${totalMaks}` : ""}`}
      </p>
      <div className="mt-1.5 max-h-[320px] space-y-2 overflow-y-auto overscroll-contain pr-1">
        {practice.rubric.length === 0 ? (
          <p className="text-sm text-ink/55 dark:text-white/55">Belum ada rubrik.</p>
        ) : practice.rubric.map((r, i) => (
          <div key={i} className={ROW}>
            <button type="button" onClick={() => setEditRubrik(i)}
              className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-bold text-ink dark:text-white">{r.label || `Rubrik ${i + 1}`}</span>
              <span className="block truncate text-[12px] font-medium tabular-nums text-ink/55 dark:text-white/55">{`Skor maks ${r.max}`}</span>
            </button>
            <button type="button" disabled={i === 0} aria-label={`Naikkan rubrik ${i + 1}`}
              onClick={() => {
                const rubric = [...practice.rubric];
                [rubric[i - 1], rubric[i]] = [rubric[i], rubric[i - 1]];
                setPractice({ ...practice, rubric });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 disabled:opacity-40">{"↑"}</button>
            <button type="button" disabled={i === practice.rubric.length - 1} aria-label={`Turunkan rubrik ${i + 1}`}
              onClick={() => {
                const rubric = [...practice.rubric];
                [rubric[i + 1], rubric[i]] = [rubric[i], rubric[i + 1]];
                setPractice({ ...practice, rubric });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 disabled:opacity-40">{"↓"}</button>
            <button type="button" onClick={() => setEditRubrik(i)} className="aks-btn-ghost aks-btn-sm shrink-0">Edit</button>
            <button type="button"
              onClick={async () => {
                const ok = await confirm(
                  `Rubrik "${r.label || `Rubrik ${i + 1}`}" akan dihapus dari daftar. Perubahan baru berlaku setelah Simpan Praktik.`,
                  { title: "Hapus Rubrik?", destructive: true, confirmLabel: "Hapus Rubrik" },
                );
                if (ok) setPractice({ ...practice, rubric: practice.rubric.filter((_, j) => j !== i) });
              }}
              className="aks-btn-ghost aks-btn-sm shrink-0 font-bold text-danger">Hapus</button>
          </div>
        ))}
      </div>
      <button type="button" disabled={practice.rubric.length >= 10}
        title={practice.rubric.length >= 10 ? "Rubrik maksimal 10 baris" : undefined}
        onClick={() => {
          setPractice({ ...practice, rubric: [...practice.rubric, { label: "", max: 10 }] });
          setEditRubrik(practice.rubric.length);
        }}
        className="aks-btn-ghost aks-btn-sm mt-2 disabled:opacity-60">+ Tambah rubrik</button>

      <div>
        <button type="button" disabled={busy} onClick={() => void simpan()}
          className="aks-btn-primary mt-5 shadow-lift">
          {busy ? "Menyimpan…" : "Simpan Praktik"}
        </button>
      </div>
      <Pesan error={error} notice={notice} />

      {editSoal ? (
        <PopupSoalPraktik practice={practice} onClose={() => setEditSoal(false)}
          onSimpan={(patch) => { setPractice({ ...practice, ...patch }); setEditSoal(false); }} />
      ) : null}
      {editRubrik !== null && practice.rubric[editRubrik] ? (
        <PopupRubrik awal={practice.rubric[editRubrik]} judul={`Edit Rubrik ${editRubrik + 1}`}
          onClose={() => setEditRubrik(null)}
          onSimpan={(r) => {
            setPractice({ ...practice, rubric: practice.rubric.map((x, j) => (j === editRubrik ? r : x)) });
            setEditRubrik(null);
          }} />
      ) : null}
    </section>
  );
}

function PopupSoalPraktik({
  practice, onClose, onSimpan,
}: {
  practice: MateriPractice;
  onClose: () => void;
  onSimpan: (patch: Pick<MateriPractice, "prompt" | "min_words" | "max_words">) => void;
}) {
  const [prompt, setPrompt] = useState(practice.prompt);
  const [minWords, setMinWords] = useState(practice.min_words);
  const [maxWords, setMaxWords] = useState(practice.max_words);
  return (
    <ModalShell label="Edit Soal Praktik" onClose={onClose} frosted closeOnBack panelClassName="max-w-xl">
      <PopupHead judul="Soal Praktik" onClose={onClose} />
      <label className="block">
        <span className="aks-label">Soal praktik</span>
        <textarea autoFocus rows={8} className={AREA} value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Contoh: Tulis adegan pendek dengan POV ruangan…" />
      </label>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="block">
          <span className="aks-label">Min. kata</span>
          <input type="number" min={0} className="aks-input tabular-nums" value={minWords || ""}
            onChange={(e) => setMinWords(Number(e.target.value) || 0)} placeholder="0" />
        </label>
        <label className="block">
          <span className="aks-label">Maks. kata (0 = bebas)</span>
          <input type="number" min={0} className="aks-input tabular-nums" value={maxWords || ""}
            onChange={(e) => setMaxWords(Number(e.target.value) || 0)} placeholder="0" />
        </label>
      </div>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" className="aks-btn-primary shadow-lift"
          onClick={() => onSimpan({ prompt, min_words: minWords, max_words: maxWords })}>
          Simpan Soal
        </button>
        <button type="button" onClick={onClose} className="aks-btn-secondary">Batal</button>
      </div>
    </ModalShell>
  );
}

function PopupRubrik({
  awal, judul, onClose, onSimpan,
}: {
  awal: { label: string; max: number };
  judul: string;
  onClose: () => void;
  onSimpan: (r: { label: string; max: number }) => void;
}) {
  const [label, setLabel] = useState(awal.label);
  const [max, setMax] = useState(awal.max || 10);
  const [error, setError] = useState("");
  const preset = [5, 10, 20, 25, 50, 100];
  // Mode "Lainnya" state sendiri: dulu value dropdown diturunkan
  // dari preset.includes(max), jadi memilih Lainnya saat max
  // preset (mis. 10) tidak pernah membuka input isi sendiri.
  const [lain, setLain] = useState(!preset.includes(awal.max || 10));
  return (
    <ModalShell label={judul} onClose={onClose} frosted closeOnBack panelClassName="max-w-xl">
      <PopupHead judul={judul} onClose={onClose} />
      <label className="block">
        <span className="aks-label">Label rubrik</span>
        <textarea autoFocus rows={3} className={AREA_KECIL} value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Contoh: Ketepatan POV" />
      </label>
      <div className="mt-4">
        <span className="aks-label">Skor maks</span>
        <AdminSelect ariaLabel="Skor maks" className="mt-1.5"
          value={lain ? "lain" : String(max)}
          onChange={(v) => {
            if (v === "lain") setLain(true);
            else { setLain(false); setMax(Number(v)); }
          }}
          options={[...preset.map((n) => ({ value: String(n), label: String(n) })),
            { value: "lain", label: "Lainnya (isi sendiri)" }]} />
        {lain ? (
          <input type="number" min={1} autoFocus className="aks-input mt-2 tabular-nums" value={max || ""}
            aria-label="Skor maks isi sendiri"
            onChange={(e) => setMax(Number(e.target.value) || 0)} placeholder="Skor maks" />
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" className="aks-btn-primary shadow-lift"
          onClick={() => {
            if (!label.trim()) { setError("Label rubrik belum ditulis."); return; }
            if (label.trim().length > 80) { setError("Label rubrik maksimal 80 karakter."); return; }
            if (max <= 0 || max > 1000) { setError("Skor maks harus 1 sampai 1000."); return; }
            onSimpan({ label: label.trim(), max });
          }}>Simpan Rubrik</button>
        <button type="button" onClick={onClose} className="aks-btn-secondary">Batal</button>
      </div>
    </ModalShell>
  );
}

export function StudioMateriUjian({ materialId }: { materialId: string }) {
  return (
    <div className="mt-12 space-y-5 pb-4 text-left">
      <PanelTes key={`tes-${materialId}`} materialId={materialId} />
      <PanelPraktik key={`praktik-${materialId}`} materialId={materialId} />
    </div>
  );
}
