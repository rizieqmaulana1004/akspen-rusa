"use client";

// Panel ujian per materi di Studio Materi: Tes Pemahaman dan
// Praktik. Daftar soal/rubrik cuma label nama + Edit/Hapus;
// nulisnya di popup card dengan form yang gede lega (Rizieq
// 2026-12-26: nulis di tempat kecil susah). Jawaban benar dan
// jumlah pilihan pakai dropdown.
import { useEffect, useState } from "react";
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
  "rounded-[24px] border border-ink/10 bg-white/75 p-5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/80";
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
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-lg text-ink/60 dark:bg-white/[0.07] dark:text-white/60">×</button>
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
    if (options.some((o) => !o)) { setError("Semua pilihan jawaban wajib terisi."); return; }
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
  const [quiz, setQuiz] = useState<AdminQuiz | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // index soal yang lagi diedit; -1 = soal baru; null = popup tutup
  const [editIdx, setEditIdx] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    adminGetMateriQuiz(materialId)
      .then((q) => { if (alive) setQuiz(q); })
      .catch(() => {
        if (alive) {
          setQuiz({ pass_score: 70, questions: [] });
          setError("Tes yang tersimpan belum bisa dimuat. Hati-hati menimpa.");
        }
      });
    return () => { alive = false; };
  }, [materialId]);

  if (!quiz) {
    return (
      <section aria-label="Tes Pemahaman" className={PANEL}>
        <PanelHead judul="Tes Pemahaman" keterangan="Memuat tes…" />
      </section>
    );
  }

  const simpan = async () => {
    if (quiz.pass_score < 0 || quiz.pass_score > 100) {
      setError("Nilai lulus harus 0 sampai 100.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await adminPutMateriQuiz(materialId, quiz);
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
          keterangan="Soal pilihan ganda di akhir artikel. Klik Edit buat nulis soal di popup yang lega. Kosongkan semua soal lalu simpan untuk menghapus tes." />
      </div>

      <label className="mt-4 block max-w-[220px]">
        <span className="aks-label">Nilai lulus (0–100)</span>
        <input type="number" min={0} max={100} className="aks-input tabular-nums"
          value={quiz.pass_score}
          onChange={(e) => setQuiz({ ...quiz, pass_score: Number(e.target.value) || 0 })} />
      </label>

      <div className="mt-5 max-h-[420px] space-y-2 overflow-y-auto overscroll-contain pr-1">
        {quiz.questions.length === 0 ? (
          <p className="text-sm text-ink/55 dark:text-white/55">Belum ada soal.</p>
        ) : quiz.questions.map((q, i) => (
          <div key={i} className={ROW}>
            <button type="button" onClick={() => setEditIdx(i)}
              className="min-w-0 flex-1 truncate text-left text-sm font-bold text-ink dark:text-white">
              {`Soal ${i + 1}`}
            </button>
            <button type="button" onClick={() => setEditIdx(i)} className="aks-btn-ghost aks-btn-sm shrink-0">Edit</button>
            <button type="button"
              onClick={() => setQuiz({ ...quiz, questions: quiz.questions.filter((_, j) => j !== i) })}
              className="aks-btn-ghost aks-btn-sm shrink-0 font-bold text-danger">Hapus</button>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" onClick={() => setEditIdx(-1)} className="aks-btn-secondary">+ Tambah Soal</button>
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
            setNotice("Soal masuk daftar. Jangan lupa Simpan Tes.");
          }}
        />
      ) : null}
    </section>
  );
}

function PanelPraktik({ materialId }: { materialId: string }) {
  const [practice, setPractice] = useState<MateriPractice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editSoal, setEditSoal] = useState(false);
  const [editRubrik, setEditRubrik] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    adminGetMateriPractice(materialId)
      .then((p) => { if (alive) setPractice(p); })
      .catch(() => {
        if (alive) {
          setPractice({ enabled: false, prompt: "", rubric: [], min_words: 0, max_words: 0 });
          setError("Praktik yang tersimpan belum bisa dimuat. Hati-hati menimpa.");
        }
      });
    return () => { alive = false; };
  }, [materialId]);

  if (!practice) {
    return (
      <section aria-label="Praktik" className={PANEL}>
        <PanelHead judul="Praktik" keterangan="Memuat praktik…" />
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
    }
    if (practice.min_words < 0 || practice.max_words < 0 ||
        (practice.max_words > 0 && practice.min_words > practice.max_words)) {
      setError("Batas kata tidak masuk akal: minimum tidak boleh lewat maksimum.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await adminPutMateriPractice(materialId, { ...practice, prompt: practice.prompt.trim(), rubric });
      setNotice(practice.enabled ? "Praktik tersimpan dan aktif." : "Praktik tersimpan (nonaktif).");
    } catch {
      setError("Praktik gagal disimpan. Coba lagi sebentar lagi.");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="studio-praktik" className={PANEL}>
      <div id="studio-praktik">
        <PanelHead judul="Praktik"
          keterangan="Tugas menulis yang terbuka setelah Tes Pemahaman lulus, dinilai admin pakai rubrik." />
      </div>

      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
        <input type="checkbox" checked={practice.enabled}
          onChange={(e) => setPractice({ ...practice, enabled: e.target.checked })} />
        Aktifkan praktik untuk materi ini
      </label>

      <div className="mt-4 space-y-2">
        <div className={ROW}>
          <button type="button" onClick={() => setEditSoal(true)}
            className="min-w-0 flex-1 truncate text-left text-sm font-bold text-ink dark:text-white">
            Soal Praktik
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
              className="min-w-0 flex-1 truncate text-left text-sm font-bold text-ink dark:text-white">
              {r.label || `Rubrik ${i + 1}`}
            </button>
            <button type="button" onClick={() => setEditRubrik(i)} className="aks-btn-ghost aks-btn-sm shrink-0">Edit</button>
            <button type="button"
              onClick={() => setPractice({ ...practice, rubric: practice.rubric.filter((_, j) => j !== i) })}
              className="aks-btn-ghost aks-btn-sm shrink-0 font-bold text-danger">Hapus</button>
          </div>
        ))}
      </div>
      <button type="button"
        onClick={() => {
          setPractice({ ...practice, rubric: [...practice.rubric, { label: "", max: 10 }] });
          setEditRubrik(practice.rubric.length);
        }}
        className="aks-btn-ghost aks-btn-sm mt-2">+ Tambah rubrik</button>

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
          value={preset.includes(max) ? String(max) : "lain"}
          onChange={(v) => { if (v !== "lain") setMax(Number(v)); }}
          options={[...preset.map((n) => ({ value: String(n), label: String(n) })),
            { value: "lain", label: "Lainnya (isi sendiri)" }]} />
        {!preset.includes(max) || max === 0 ? (
          <input type="number" min={1} className="aks-input mt-2 tabular-nums" value={max || ""}
            onChange={(e) => setMax(Number(e.target.value) || 0)} placeholder="Skor maks" />
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}
      <div className="mt-5 flex flex-wrap gap-2.5">
        <button type="button" className="aks-btn-primary shadow-lift"
          onClick={() => {
            if (!label.trim()) { setError("Label rubrik belum ditulis."); return; }
            if (max <= 0) { setError("Skor maks harus di atas 0."); return; }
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
