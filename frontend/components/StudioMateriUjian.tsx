"use client";

// Panel ujian per materi di Studio Materi: Tes Pemahaman (nilai
// lulus + soal pilihan ganda) dan Praktik (toggle, soal, rubrik,
// batas kata). Disimpan terpisah dari isi artikel lewat API
// admin ujian; hanya untuk materi yang sudah tersimpan (punya id).
import { useEffect, useState } from "react";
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

function PanelHead({
  judul,
  keterangan,
}: {
  judul: string;
  keterangan: string;
}) {
  return (
    <div>
      <h2 className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
        {judul}
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-10 rounded-full bg-ice" />
      <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
        {keterangan}
      </p>
    </div>
  );
}

function Pesan({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-3 text-sm font-semibold text-success dark:text-success-bright">
          {notice}
        </p>
      ) : null}
    </>
  );
}

const soalBaru = (): AdminQuizQuestion => ({
  question: "",
  options: ["", ""],
  correct_index: 0,
});

function PanelTes({ materialId }: { materialId: string }) {
  const [quiz, setQuiz] = useState<AdminQuiz | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    adminGetMateriQuiz(materialId)
      .then((q) => {
        if (alive) setQuiz(q);
      })
      .catch(() => {
        if (alive) {
          setQuiz({ pass_score: 70, questions: [] });
          setError("Tes yang tersimpan belum bisa dimuat. Hati-hati menimpa.");
        }
      });
    return () => {
      alive = false;
    };
  }, [materialId]);

  if (!quiz) {
    return (
      <section aria-label="Tes Pemahaman" className={PANEL}>
        <PanelHead judul="Tes Pemahaman" keterangan="Memuat tes…" />
      </section>
    );
  }

  const setSoal = (i: number, patch: Partial<AdminQuizQuestion>) =>
    setQuiz({
      ...quiz,
      questions: quiz.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)),
    });

  const simpan = async () => {
    const questions = quiz.questions.map((q) => ({
      question: q.question.trim(),
      options: q.options.map((o) => o.trim()),
      correct_index: q.correct_index,
    }));
    if (quiz.pass_score < 0 || quiz.pass_score > 100) {
      setError("Nilai lulus harus 0 sampai 100.");
      return;
    }
    for (const [i, q] of questions.entries()) {
      if (!q.question) {
        setError(`Soal ${i + 1} belum ada pertanyaannya.`);
        return;
      }
      if (q.options.length < 2 || q.options.some((o) => !o)) {
        setError(`Soal ${i + 1} butuh minimal 2 pilihan dan semuanya terisi.`);
        return;
      }
      if (q.correct_index < 0 || q.correct_index >= q.options.length) {
        setError(`Soal ${i + 1} belum ditandai jawaban benarnya.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminPutMateriQuiz(materialId, {
        pass_score: quiz.pass_score,
        questions,
      });
      setNotice(
        questions.length === 0
          ? "Tes dikosongkan. Materi ini tidak punya Tes Pemahaman."
          : `Tes tersimpan (${questions.length} soal).`,
      );
    } catch {
      setError("Tes gagal disimpan. Coba lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="studio-tes" className={PANEL}>
      <div id="studio-tes">
        <PanelHead
          judul="Tes Pemahaman"
          keterangan="Soal pilihan ganda di akhir artikel. Tandai jawaban benar tiap soal. Kosongkan semua soal lalu simpan untuk menghapus tes."
        />
      </div>

      <label className="mt-4 block max-w-[220px]">
        <span className="aks-label">Nilai lulus (0–100)</span>
        <input
          type="number"
          min={0}
          max={100}
          className="aks-input tabular-nums"
          value={quiz.pass_score}
          onChange={(e) =>
            setQuiz({ ...quiz, pass_score: Number(e.target.value) || 0 })
          }
        />
      </label>

      <div className="mt-5 space-y-4">
        {quiz.questions.map((q, i) => (
          <fieldset
            key={i}
            className="rounded-[18px] border border-ink/10 bg-white/55 p-4 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]"
          >
            <div className="flex items-center justify-between gap-2">
              <legend className="float-left text-sm font-bold text-ink dark:text-white">
                {`Soal ${i + 1}`}
              </legend>
              <button
                type="button"
                onClick={() =>
                  setQuiz({
                    ...quiz,
                    questions: quiz.questions.filter((_, j) => j !== i),
                  })
                }
                className="text-[13px] font-bold text-danger"
              >
                Hapus soal
              </button>
            </div>
            <label className="mt-2 block clear-both">
              <span className="aks-label">Pertanyaan</span>
              <textarea
                rows={2}
                className="aks-input resize-y [field-sizing:content]"
                value={q.question}
                onChange={(e) => setSoal(i, { question: e.target.value })}
                placeholder="Tulis pertanyaannya…"
              />
            </label>
            <p className="aks-label mt-3">Pilihan jawaban (tandai yang benar)</p>
            <div className="mt-1.5 space-y-2">
              {q.options.map((option, oi) => (
                <div key={oi} className="flex items-center gap-2">
                  <label
                    className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[13px] font-bold ring-1 ring-inset transition ${
                      q.correct_index === oi
                        ? "bg-ice-calm text-white ring-ice-calm"
                        : "bg-ink/[0.05] text-ink/55 ring-ink/10 hover:bg-ice-soft dark:bg-white/[0.07] dark:text-white/55 dark:ring-white/10"
                    }`}
                    title="Tandai jawaban benar"
                  >
                    <input
                      type="radio"
                      name={`benar-${materialId}-${i}`}
                      className="sr-only"
                      checked={q.correct_index === oi}
                      onChange={() => setSoal(i, { correct_index: oi })}
                    />
                    {String.fromCharCode(65 + oi)}
                  </label>
                  <input
                    aria-label={`Pilihan ${String.fromCharCode(65 + oi)} soal ${i + 1}`}
                    className="aks-input mt-0 flex-1"
                    value={option}
                    onChange={(e) =>
                      setSoal(i, {
                        options: q.options.map((o, j) =>
                          j === oi ? e.target.value : o,
                        ),
                      })
                    }
                    placeholder={`Pilihan ${String.fromCharCode(65 + oi)}`}
                  />
                  <button
                    type="button"
                    aria-label={`Hapus pilihan ${String.fromCharCode(65 + oi)} soal ${i + 1}`}
                    disabled={q.options.length <= 2}
                    onClick={() =>
                      setSoal(i, {
                        options: q.options.filter((_, j) => j !== oi),
                        correct_index:
                          q.correct_index > oi
                            ? q.correct_index - 1
                            : Math.min(q.correct_index, q.options.length - 2),
                      })
                    }
                    className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-base text-ink/50 transition hover:bg-danger-soft hover:text-danger disabled:opacity-35 dark:text-white/50"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSoal(i, { options: [...q.options, ""] })}
              className="aks-btn-ghost aks-btn-sm mt-2"
            >
              + Tambah pilihan
            </button>
          </fieldset>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() =>
            setQuiz({ ...quiz, questions: [...quiz.questions, soalBaru()] })
          }
          className="aks-btn-secondary"
        >
          + Tambah Soal
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void simpan()}
          className="aks-btn-primary shadow-lift"
        >
          {busy ? "Menyimpan…" : "Simpan Tes"}
        </button>
      </div>
      <Pesan error={error} notice={notice} />
    </section>
  );
}

function PanelPraktik({ materialId }: { materialId: string }) {
  const [practice, setPractice] = useState<MateriPractice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    adminGetMateriPractice(materialId)
      .then((p) => {
        if (alive) setPractice(p);
      })
      .catch(() => {
        if (alive) {
          setPractice({
            enabled: false,
            prompt: "",
            rubric: [],
            min_words: 0,
            max_words: 0,
          });
          setError("Praktik yang tersimpan belum bisa dimuat. Hati-hati menimpa.");
        }
      });
    return () => {
      alive = false;
    };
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
    const rubric = practice.rubric.map((r) => ({
      label: r.label.trim(),
      max: r.max,
    }));
    if (practice.enabled) {
      if (!practice.prompt.trim()) {
        setError("Soal praktik wajib diisi kalau praktik diaktifkan.");
        return;
      }
      if (rubric.length === 0 || rubric.some((r) => !r.label || r.max <= 0)) {
        setError("Rubrik butuh minimal satu baris, label terisi, skor maks di atas 0.");
        return;
      }
    }
    if (
      practice.min_words < 0 ||
      practice.max_words < 0 ||
      (practice.max_words > 0 && practice.min_words > practice.max_words)
    ) {
      setError("Batas kata tidak masuk akal: minimum tidak boleh lewat maksimum.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminPutMateriPractice(materialId, {
        ...practice,
        prompt: practice.prompt.trim(),
        rubric,
      });
      setNotice(
        practice.enabled
          ? "Praktik tersimpan dan aktif."
          : "Praktik tersimpan (nonaktif).",
      );
    } catch {
      setError("Praktik gagal disimpan. Coba lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="studio-praktik" className={PANEL}>
      <div id="studio-praktik">
        <PanelHead
          judul="Praktik"
          keterangan="Tugas menulis yang terbuka setelah Tes Pemahaman lulus, dinilai admin pakai rubrik di bawah."
        />
      </div>

      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
        <input
          type="checkbox"
          checked={practice.enabled}
          onChange={(e) => setPractice({ ...practice, enabled: e.target.checked })}
        />
        Aktifkan praktik untuk materi ini
      </label>

      <label className="mt-4 block">
        <span className="aks-label">Soal praktik</span>
        <textarea
          rows={3}
          className="aks-input resize-y [field-sizing:content]"
          value={practice.prompt}
          onChange={(e) => setPractice({ ...practice, prompt: e.target.value })}
          placeholder="Contoh: Tulis adegan pendek dengan POV ruangan…"
        />
      </label>

      <div className="mt-4">
        <p className="aks-label">
          {`Rubrik penilaian${totalMaks > 0 ? ` · total maks ${totalMaks}` : ""}`}
        </p>
        <div className="mt-1.5 space-y-2">
          {practice.rubric.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                aria-label={`Label rubrik ${i + 1}`}
                className="aks-input mt-0 flex-1"
                value={r.label}
                onChange={(e) =>
                  setPractice({
                    ...practice,
                    rubric: practice.rubric.map((x, j) =>
                      j === i ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
                placeholder="Contoh: Ketepatan POV"
              />
              <input
                aria-label={`Skor maks rubrik ${i + 1}`}
                type="number"
                min={1}
                className="aks-input mt-0 w-24 shrink-0 tabular-nums"
                value={r.max || ""}
                onChange={(e) =>
                  setPractice({
                    ...practice,
                    rubric: practice.rubric.map((x, j) =>
                      j === i ? { ...x, max: Number(e.target.value) || 0 } : x,
                    ),
                  })
                }
                placeholder="Maks"
              />
              <button
                type="button"
                aria-label={`Hapus rubrik ${i + 1}`}
                onClick={() =>
                  setPractice({
                    ...practice,
                    rubric: practice.rubric.filter((_, j) => j !== i),
                  })
                }
                className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-base text-ink/50 transition hover:bg-danger-soft hover:text-danger dark:text-white/50"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            setPractice({
              ...practice,
              rubric: [...practice.rubric, { label: "", max: 10 }],
            })
          }
          className="aks-btn-ghost aks-btn-sm mt-2"
        >
          + Tambah rubrik
        </button>
      </div>

      <div className="mt-4 grid max-w-md grid-cols-2 gap-3">
        <label className="block">
          <span className="aks-label">Min. kata</span>
          <input
            type="number"
            min={0}
            className="aks-input tabular-nums"
            value={practice.min_words || ""}
            onChange={(e) =>
              setPractice({
                ...practice,
                min_words: Number(e.target.value) || 0,
              })
            }
            placeholder="0"
          />
        </label>
        <label className="block">
          <span className="aks-label">Maks. kata (0 = bebas)</span>
          <input
            type="number"
            min={0}
            className="aks-input tabular-nums"
            value={practice.max_words || ""}
            onChange={(e) =>
              setPractice({
                ...practice,
                max_words: Number(e.target.value) || 0,
              })
            }
            placeholder="0"
          />
        </label>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void simpan()}
        className="aks-btn-primary mt-5 shadow-lift"
      >
        {busy ? "Menyimpan…" : "Simpan Praktik"}
      </button>
      <Pesan error={error} notice={notice} />
    </section>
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
