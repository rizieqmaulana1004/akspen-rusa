"use client";

// Ujian materi: Tes Pemahaman (satu soal satu layar, progres di
// atas kartu) tampil sebagai popup modal dari tombol di bar bawah
// reader. Di popup hasil, tombol berikutnya "Lanjut Materi
// Berikutnya" ke /materi, atau "Ujian Praktik" bila materinya
// punya praktik yang sudah terbuka (tes lulus): praktik (editor
// mini) juga popup modal, bukan inline; di akhir artikel hanya
// kartu pintu masuknya setelah lulus. Modal tes tidak bisa
// ditutup (tanpa tombol X,
// klik backdrop/Escape/back tidak menutup) sebelum semua soal
// selesai dan hasil tampil; setelah hasil baru boleh ditutup.
// Reader yang pegang state buka/tutup + kecepatan baca, komponen
// ini yang pegang data quiz/praktik dan melapor ada-tidaknya quiz
// lewat onHasQuizChange. Tamu diajak masuk dulu.
import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModalShell } from "@/components/ModalShell";
import { useConfirm } from "@/components/ConfirmDialog";
import { useAuth } from "@/lib/auth";
import { TamuCta } from "@/components/TamuCta";
import {
  countWords,
  fetchMateriPractice,
  fetchMateriQuiz,
  formatTanggal,
  practiceStatusLabel,
  scoreRows,
  submitMateriPractice,
  submitMateriQuiz,
  type MateriPractice,
  type MateriQuiz,
  type MyQuiz,
  type PracticeSubmission,
  type QuizSubmitResult,
} from "@/lib/akspenUjian";

const CARD =
  "rounded-[24px] border border-ink/10 bg-white/70 p-5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70 sm:p-7";

function StatusChip({ status }: { status: string }) {
  const cls =
    status === "passed"
      ? "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30"
      : status === "failed"
        ? "bg-danger-soft text-danger ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30"
        : "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ring-1 ring-inset ${cls}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {practiceStatusLabel(status)}
    </span>
  );
}

type QuizPhase = "intro" | "jalan" | "hasil";

/** Label pemahaman dari nilai tes (0-100). */
function pemahamanLabel(score: number): string {
  if (score >= 90) return "Sangat Paham";
  if (score >= 80) return "Paham";
  if (score >= 70) return "Cukup Paham";
  if (score >= 50) return "Kurang Paham";
  return "Belum Paham";
}

function HasilStat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="rounded-[18px] border border-ink/10 bg-white/55 px-4 py-3.5 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink/50 dark:text-white/50">
        {label}
      </p>
      <p className="mt-1 break-words font-reader text-[21px] font-bold leading-tight tabular-nums text-ink dark:text-white sm:text-[24px]">
        {value}
        {unit ? (
          <span className="ml-1 font-sans text-[12px] font-semibold text-ink/50 dark:text-white/50">
            {unit}
          </span>
        ) : null}
      </p>
    </div>
  );
}

function TesPemahaman({
  slug,
  quiz,
  sessionId,
  onRetry,
  my,
  loggedIn,
  readingWordsPerMinute,
  hasPractice,
  onResult,
  onClose,
}: {
  slug: string;
  quiz: MateriQuiz;
  sessionId: string;
  onRetry: () => Promise<void>;
  my: MyQuiz | null;
  loggedIn: boolean;
  /** Kecepatan baca materi (kata/menit), dihitung reader saat
   *  tombol Tes Pemahaman pertama diklik. Null bila tak terhitung. */
  readingWordsPerMinute: number | null;
  /** Ada ujian praktik yang sudah terbuka (tes lulus): tombol
   *  berikutnya di hasil jadi "Ujian Praktik", bukan lanjut. */
  hasPractice: boolean;
  onResult: (result: QuizSubmitResult) => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<QuizPhase>("intro");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Kirim gagal (server/sesi bermasalah): popup harus punya
  // jalan keluar, bukan terkunci selamanya di soal terakhir.
  const [submitFailed, setSubmitFailed] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const questionRef = useRef<HTMLParagraphElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const total = quiz.questions.length;
  const current = quiz.questions[index];
  const answered = answers.filter((a) => a !== null).length;
  // Popup terkunci sampai hasil tampil: ModalShell menolak
  // backdrop/Escape/back selama closeDisabled, dan tidak ada
  // tombol X sama sekali. Ulangi Tes mengunci lagi. Pengecualian:
  // submit gagal membuka kunci supaya bisa keluar (jawaban
  // belum tersimpan, bisa kirim ulang atau keluar).
  const canClose = phase !== "jalan" || submitFailed;

  // Tiap ganti fase/soal, panel modal balik ke atas dan fokus
  // tetap di dalam dialog (tombol yang diklik unmount).
  useEffect(() => {
    // Fokus saja, tanpa scrollIntoView: scroll paksa bikin
    // popup HP loncat/ilang-ilangan pas dipencet.
    cardRef.current?.focus({ preventScroll: true });
  }, [phase]);
  // Fokus soal: tiap soal baru, fokus ke teks soal supaya
  // keyboard/screen-reader mulai dari pertanyaan, bukan tombol.
  useEffect(() => {
    if (phase === "jalan") questionRef.current?.focus({ preventScroll: true });
  }, [phase, index]);

  const mulai = async () => {
    // Ulang tes = sesi baru, urutan pilihan diacak lagi server.
    // Sesi baru gagal dimuat: tetap di layar ini, jangan jalan
    // dengan sesi lama yang jawabannya bakal ditolak server.
    try {
      if (result) await onRetry();
    } catch {
      setError("Sesi tes baru belum bisa dimuat. Coba lagi sebentar lagi.");
      return;
    }
    setAnswers(Array.from({ length: total }, () => null));
    setIndex(0);
    setResult(null);
    setError("");
    setSubmitFailed(false);
    setPhase("jalan");
  };

  const kirim = async () => {
    if (busy || answers.some((a) => a === null)) return;
    setBusy(true);
    setError("");
    try {
      const r = await submitMateriQuiz(slug, answers as number[], sessionId);
      setResult(r);
      setSubmitFailed(false);
      setPhase("hasil");
      onResult(r);
    } catch {
      setSubmitFailed(true);
      setError("Jawaban belum terkirim. Coba kirim lagi, atau keluar dulu — jawabanmu belum tersimpan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      label="Tes Pemahaman"
      onClose={onClose}
      closeDisabled={!canClose}
      closeOnBack
      frosted
      panelClassName="max-w-lg"
    >
    <section
      ref={cardRef}
      aria-labelledby="tes-pemahaman"
      tabIndex={-1}
      className="outline-none"
    >
      {canClose ? <button type="button" aria-label="Tutup" onClick={onClose} className="float-right -mr-2 -mt-2 flex h-11 w-11 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/5 dark:text-white/60 dark:hover:bg-white/5">✕</button> : null}
      <p className="aks-kicker">Ujian Materi</p>
      <h2
        id="tes-pemahaman"
        className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white"
      >
        Tes Pemahaman
      </h2>
      <span aria-hidden="true" className="mt-2.5 block h-[3px] w-12 rounded-full bg-ice" />

      {phase === "intro" ? (
        <div >
          <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
            {`${total} soal pilihan ganda. Nilai lulus ${quiz.pass_score}. Kerjakan santai, bisa diulang kalau belum lulus.`}
          </p>
          <p className="mt-2 text-[13px] font-semibold leading-5 text-ink/50 dark:text-white/50">
            Begitu tes dimulai, popup terkunci sampai semua soal
            selesai dan hasilmu keluar.
          </p>
          {my && my.attempts > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                {`Sudah ${my.attempts} kali mencoba · terbaik ${my.best_score}`}
              </span>
              {my.passed ? <StatusChip status="passed" /> : null}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mt-4 text-sm font-semibold text-danger">{error}</p>
          ) : null}
          {loggedIn ? (
            <div className="mt-5 flex gap-2.5">
              <button type="button" onClick={onClose} className="aks-btn-secondary">
                Tutup
              </button>
              <button type="button" onClick={mulai} className="aks-btn-primary flex-1 shadow-lift sm:flex-none">
                {my?.passed ? "Ulangi Tes" : "Mulai Tes"}
              </button>
            </div>
          ) : (
            <div className="mt-5">
              <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
                Masuk atau daftar dulu buat ikut tes dan menyimpan
                nilaimu. Sesudahnya kamu kembali ke materi ini.
              </p>
              <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Pratinjau: soal pilihan ganda satu per satu, nilai
                langsung keluar, dan praktik terbuka setelah lulus.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link
                  href={`/login?next=/materi/${slug}/baca`}
                  className="aks-btn-primary min-w-[120px] shadow-lift"
                >
                  Masuk
                </Link>
                <Link
                  href={`/register?next=/materi/${slug}/baca`}
                  className="aks-btn-secondary min-w-[120px]"
                >
                  Daftar
                </Link>
              </div>
              <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Daftar memakai Kode Akses dari admin grup WhatsApp
                AKSPEN RUSA.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {phase === "jalan" && current ? (
        <div>
          <div
            className="mt-5 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
            role="progressbar"
            aria-valuenow={answered}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-label={`${answered} dari ${total} soal terjawab`}
          >
            <div
              className="h-full rounded-full bg-ice transition-[width] duration-500 ease-out"
              style={{ width: `${total > 0 ? (answered / total) * 100 : 0}%` }}
            />
          </div>
          <p className="mt-2 text-[13px] font-bold tabular-nums text-ink/55 dark:text-white/55" role="status">
            {`Soal ${index + 1} dari ${total} · ${answered} dari ${total} terjawab`}
          </p>

          <div key={index} >
            <p ref={questionRef} tabIndex={-1} className="mt-4 whitespace-pre-line break-words font-reader text-[19px] font-bold leading-snug text-ink outline-none dark:text-white">
              {current.question}
            </p>
            <div
              className="mt-4 space-y-2.5"
              role="radiogroup"
              aria-label="Pilihan jawaban"
              onKeyDown={(e) => {
                const keys = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"];
                if (!keys.includes(e.key)) return;
                e.preventDefault();
                const count = current.options.length;
                const aktif = answers[index] ?? 0;
                const next =
                  e.key === "Home" ? 0
                  : e.key === "End" ? count - 1
                  : e.key === "ArrowDown" || e.key === "ArrowRight"
                    ? (aktif + 1) % count
                    : (aktif - 1 + count) % count;
                setAnswers((prev) => prev.map((a, j) => (j === index ? next : a)));
                optionRefs.current[next]?.focus({ preventScroll: true });
              }}
            >
              {current.options.map((option, i) => {
                const dipilih = answers[index] === i;
                return (
                  <button
                    key={i}
                    ref={(el) => { optionRefs.current[i] = el; }}
                    type="button"
                    role="radio"
                    aria-checked={dipilih}
                    tabIndex={dipilih || (answers[index] === null && i === 0) ? 0 : -1}
                    onClick={() =>
                      setAnswers((prev) =>
                        prev.map((a, j) => (j === index ? i : a)),
                      )
                    }
                    className={`flex min-h-[56px] w-full items-center gap-3 rounded-[18px] border px-4 py-3 text-left text-[15px] font-semibold leading-6 transition active:scale-[0.99] ${
                      dipilih
                        ? "border-ice-calm bg-ice-soft text-ice-deep ring-2 ring-ice/30 dark:border-ice dark:bg-ice/15 dark:text-ice-bright"
                        : "border-ink/10 bg-white/60 text-ink/85 backdrop-blur hover:border-ice/50 hover:bg-ice-soft/50 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/85 dark:hover:bg-white/[0.09]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${
                        dipilih
                          ? "bg-ice-calm text-white"
                          : "bg-ink/[0.06] text-ink/55 dark:bg-white/[0.08] dark:text-white/55"
                      }`}
                    >
                      {String.fromCharCode(65 + i)}
                    </span>
                    <span className="min-w-0 break-words">{option}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error ? (
            <p role="alert" className="mt-4 text-sm font-semibold text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={index === 0 || busy}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className="aks-btn-secondary"
            >
              ← Kembali
            </button>
            {submitFailed ? (
              <button type="button" disabled={busy} onClick={onClose} className="aks-btn-secondary">
                Keluar
              </button>
            ) : null}
            {index < total - 1 ? (
              <button
                type="button"
                disabled={answers[index] === null}
                onClick={() => setIndex((i) => i + 1)}
                className="aks-btn-primary flex-1 shadow-lift"
              >
                Lanjut →
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || answers.some((a) => a === null)}
                onClick={() => void kirim()}
                className="aks-btn-primary flex-1 shadow-lift"
              >
                {busy ? "Mengirim…" : "Selesai, Kirim Jawaban"}
              </button>
            )}
          </div>
          {index === total - 1 && answers.some((a) => a === null) ? (
            <p className="mt-3 text-center text-[13px] font-semibold text-warning dark:text-warning-bright">
              Masih ada soal yang belum dijawab. Balik dulu pakai tombol Kembali.
            </p>
          ) : null}
        </div>
      ) : null}

      {phase === "hasil" && result ? (
        <div className="text-center">
          <p
            className={`mt-4 font-reader text-[56px] font-bold leading-none tabular-nums ${
              result.passed
                ? "text-success dark:text-success-bright"
                : "text-ink dark:text-white"
            }`}
          >
            {result.score_percent}
          </p>
          <p className="mt-2 text-sm font-semibold tabular-nums text-ink/60 dark:text-white/60">
            {`Nilai kamu ${result.score_percent} · nilai lulus ${result.pass_score} · ${result.passed ? "Lulus" : "Belum lulus"}`}
          </p>
          <p className="mt-3 font-reader text-[20px] font-bold text-ink dark:text-white">
            {result.passed
              ? "Selamat, kamu lulus tes ini."
              : "Belum lulus. Baca lagi materinya, lalu coba lagi."}
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2.5 text-left">
            <HasilStat
              label="Nilai"
              value={`${result.score_percent}`}
              unit="/ 100"
            />
            <HasilStat
              label="Kecepatan Baca"
              value={
                readingWordsPerMinute !== null
                  ? `${readingWordsPerMinute}`
                  : "—"
              }
              unit="kata/menit"
            />
            <HasilStat
              label="Pemahaman"
              value={pemahamanLabel(result.score_percent)}
            />
            <HasilStat
              label="Total Soal"
              value={`${result.total}`}
              unit="soal"
            />
          </div>
          {result.new_badges.length > 0 ? (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {result.new_badges.map((b) => (
                <span
                  key={b.slug || b.name}
                  className="inline-flex items-center gap-1.5 rounded-full bg-ice-soft px-3.5 py-1.5 text-[13px] font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/20 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <circle cx="12" cy="9" r="6" />
                    <path d="m8.5 14-2 7 5.5-3 5.5 3-2-7" />
                  </svg>
                  {`Badge baru: ${b.name}`}
                </span>
              ))}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mt-4 text-sm font-semibold text-danger">{error}</p>
          ) : null}
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            {hasPractice ? (
              <Link href="/praktik" className="aks-btn-primary col-span-2 shadow-lift">
                Ujian Praktik
              </Link>
            ) : (
              <Link href="/materi" className="aks-btn-primary col-span-2 shadow-lift">
                Lanjut Materi Berikutnya
              </Link>
            )}
            <button type="button" onClick={onClose} className="aks-btn-secondary px-3">
              Tutup
            </button>
            <button type="button" onClick={mulai} className="aks-btn-secondary px-3">
              Ulangi Tes
            </button>
            <Link href="/misi" className="aks-btn-secondary col-span-2">
              Lihat Jalur Badge
            </Link>
          </div>
        </div>
      ) : null}
    </section>
    </ModalShell>
  );
}

function Praktik({
  slug,
  practice,
  submissions,
  body,
  onBodyChange,
  onSubmitted,
  onClose,
}: {
  slug: string;
  practice: MateriPractice;
  submissions: PracticeSubmission[];
  /** Draf tulisan dipegang parent: tutup-buka popup praktik
   *  tidak menghapus tulisan yang belum terkirim. */
  body: string;
  onBodyChange: (body: string) => void;
  onSubmitted: () => void;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const words = countWords(body);
  const terlaluSedikit = practice.min_words > 0 && words < practice.min_words;
  const terlaluBanyak = practice.max_words > 0 && words > practice.max_words;
  const sorted = [...submissions].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const terakhir = sorted[0];
  const menunggu = terakhir?.status === "pending";
  const sudahLulus = terakhir?.status === "passed";
  const bisaKirim = !menunggu && !sudahLulus;

  const kirim = async () => {
    const ok = await confirm(
      `Kirim praktik ${words} kata ini untuk dinilai admin? Setelah terkirim, tulisan tidak bisa diubah sampai ada hasil penilaian.`,
      { title: "Kirim Praktik?", confirmLabel: "Kirim Praktik" },
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await submitMateriPractice(slug, body.trim());
      onBodyChange("");
      setNotice("Praktik terkirim. Tunggu dinilai admin ya.");
      onSubmitted();
    } catch {
      setError("Praktik belum terkirim. Coba lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      label="Ujian Praktik"
      onClose={onClose}
      closeOnBack
      frosted
      panelClassName="max-w-2xl"
    >
    <section aria-labelledby="praktik-materi">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="aks-kicker">Ujian Materi</p>
          <h2
            id="praktik-materi"
            className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white"
          >
            Ujian Praktik
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup ujian praktik"
          title="Tutup"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/[0.06] hover:text-ink dark:text-white/60 dark:hover:bg-white/[0.08] dark:hover:text-white"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <span aria-hidden="true" className="mt-2.5 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-7 text-ink/80 dark:text-white/80">
        {practice.prompt}
      </p>

      {practice.rubric.length > 0 ? (
        <div className="mt-4">
          <p className="aks-label">Dinilai dari</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {practice.rubric.map((r, i) => (
              <li
                key={`${r.label}-${i}`}
                className="rounded-full bg-ink/[0.05] px-3 py-1.5 text-[13px] font-semibold tabular-nums text-ink/75 ring-1 ring-inset ring-ink/10 dark:bg-white/[0.07] dark:text-white/75 dark:ring-white/10"
              >
                {`${r.label} · maks ${r.max}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {sorted.length > 0 ? (
        <div className="mt-6 space-y-3">
          <p className="aks-label">Kirimanmu</p>
          {sorted.map((s) => {
            const rows = scoreRows(practice.rubric, s.scores);
            return (
              <article
                key={s.id}
                className="rounded-[18px] border border-ink/10 bg-white/55 p-4 backdrop-blur dark:border-white/10 dark:bg-white/[0.04]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip status={s.status} />
                  <span className="text-[13px] font-semibold tabular-nums text-ink/55 dark:text-white/55">
                    {[formatTanggal(s.created_at), `${s.word_count} kata`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {s.total_score !== null ? (
                    <span className="ml-auto text-sm font-bold tabular-nums text-ink dark:text-white">
                      {`Skor ${s.total_score}${s.max_score !== null ? ` / ${s.max_score}` : ""}`}
                    </span>
                  ) : null}
                </div>
                {rows.length > 0 ? (
                  <ul className="mt-3 space-y-1 text-[13px] font-medium tabular-nums text-ink/70 dark:text-white/70">
                    {rows.map((r, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span className="min-w-0 break-words">{`${r.label} `}</span>
                        <span className="shrink-0 font-bold">
                          {`${r.score}${r.max > 0 ? ` / ${r.max}` : ""}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {s.note ? (
                  <p className="mt-3 rounded-[14px] bg-ice-soft/70 px-3.5 py-2.5 text-sm leading-6 text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
                    <span className="font-bold">Catatan admin: </span>
                    {s.note}
                  </p>
                ) : null}
                <details className="mt-3">
                  <summary className="cursor-pointer text-[13px] font-bold text-ice-deep dark:text-ice-bright">
                    Lihat tulisanmu
                  </summary>
                  <p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-[14px] bg-ink/[0.03] p-3.5 font-reader text-[15px] leading-7 text-ink/85 dark:bg-white/[0.04] dark:text-white/85">
                    {s.body}
                  </p>
                </details>
              </article>
            );
          })}
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger">
          {error}
        </p>
      ) : null}

      {sudahLulus ? (
        <p className="mt-5 rounded-[18px] bg-success-soft px-4 py-3 text-sm font-semibold leading-6 text-success dark:bg-success/15 dark:text-success-bright">
          Praktik materi ini sudah lulus. Kerja bagus.
        </p>
      ) : menunggu ? (
        <p className="mt-5 rounded-[18px] bg-warning-soft px-4 py-3 text-sm font-semibold leading-6 text-warning dark:bg-warning/15 dark:text-warning-bright">
          Kiriman terakhirmu lagi dinilai admin. Nanti hasilnya muncul di sini.
        </p>
      ) : null}

      {bisaKirim ? (
        <div className="mt-6">
          <label htmlFor="praktik-tulisan" className="aks-label">
            {terakhir ? "Kirim ulang tulisanmu" : "Tulis praktikmu di sini"}
          </label>
          <textarea
            id="praktik-tulisan"
            value={body}
            onChange={(e) => onBodyChange(e.target.value)}
            rows={10}
            placeholder="Tulis di sini…"
            className="aks-input resize-y font-reader text-[16px] leading-7"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p
              aria-live="polite"
              className={`text-[13px] font-bold tabular-nums ${
                terlaluSedikit || terlaluBanyak
                  ? "text-warning dark:text-warning-bright"
                  : "text-ink/55 dark:text-white/55"
              }`}
            >
              {`${words} kata`}
              {practice.min_words > 0 || practice.max_words > 0
                ? ` · batas ${practice.min_words > 0 ? practice.min_words : 0}${practice.max_words > 0 ? `–${practice.max_words}` : "+"} kata`
                : ""}
              {terlaluSedikit
                ? ` · kurang ${practice.min_words - words} kata lagi`
                : terlaluBanyak
                  ? ` · lebih ${words - practice.max_words} kata`
                  : ""}
            </p>
            <button
              type="button"
              disabled={busy || words === 0 || terlaluSedikit || terlaluBanyak}
              onClick={() => void kirim()}
              className="aks-btn-primary shadow-lift"
            >
              {busy ? "Mengirim…" : "Kirim Praktik"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-[13px] font-medium text-ink/50 dark:text-white/50">
          {bisaKirim && body.trim()
            ? "Draf tersimpan otomatis di perangkat ini. Menutup popup atau halaman tidak menghapus tulisanmu."
            : ""}
        </p>
        <button type="button" onClick={onClose} className="aks-btn-secondary">
          Tutup
        </button>
      </div>
    </section>
    </ModalShell>
  );
}

export function MateriUjian({
  slug,
  quizOpen,
  readingWordsPerMinute,
  onHasQuizChange,
  onCloseQuiz,
}: {
  slug: string;
  /** Popup tes dibuka reader lewat tombol bar bawah. */
  quizOpen: boolean;
  /** Kecepatan baca dari reader, tampil di hasil tes. */
  readingWordsPerMinute: number | null;
  /** Lapor ke reader: materi ini punya quiz atau tidak, buat
   *  menentukan tombol bar bawah (Tes Pemahaman vs Selesai). */
  onHasQuizChange: (hasQuiz: boolean) => void;
  onCloseQuiz: () => void;
}) {
  const { user, loading: authLoading } = useAuth();
  const loggedIn = Boolean(user);
  const [quiz, setQuiz] = useState<MateriQuiz | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [my, setMy] = useState<MyQuiz | null>(null);
  const [practice, setPractice] = useState<MateriPractice | null>(null);
  const [submissions, setSubmissions] = useState<PracticeSubmission[]>([]);
  const [quizPassed, setQuizPassed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Tes/praktik gagal dimuat bukan berarti tidak ada tes:
  // member harus tahu + bisa muat ulang, bukan diam-diam hilang.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [practiceBody, setPracticeBody] = useState("");
  // Draf praktik autosave lokal per materi+akun: reload/tutup
  // halaman tidak menghapus tulisan yang belum terkirim.
  const draftKey = user ? `akspen-praktik-draf:${user.id}:${slug}` : null;
  const draftLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!draftKey || draftLoadedRef.current === draftKey) return;
    draftLoadedRef.current = draftKey;
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved) setPracticeBody(saved);
    } catch {
      // localStorage tidak tersedia: draf tetap di memori sesi.
    }
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || draftLoadedRef.current !== draftKey) return;
    try {
      if (practiceBody.trim()) window.localStorage.setItem(draftKey, practiceBody);
      else window.localStorage.removeItem(draftKey);
    } catch {
      // Abaikan: autosave lokal bersifat best-effort.
    }
  }, [draftKey, practiceBody]);

  const loadPractice = useCallback(async () => {
    try {
      const data = await fetchMateriPractice(slug, loggedIn);
      setPractice(data.practice);
      setSubmissions(data.my_submissions);
      if (data.quiz_passed) setQuizPassed(true);
    } catch {
      // Praktik belum tersedia / endpoint belum ada: diam saja,
      // artikel tetap jadi yang utama.
    }
  }, [slug, loggedIn]);

  useEffect(() => {
    if (authLoading) return;
    let alive = true;
    setLoaded(false);
    setLoadFailed(false);
    Promise.allSettled([
      fetchMateriQuiz(slug, loggedIn),
      fetchMateriPractice(slug, loggedIn),
    ]).then(([q, p]) => {
      if (!alive) return;
      if (q.status === "fulfilled") {
        setQuiz(q.value.quiz);
        setSessionId(q.value.sessionId);
        setMy(q.value.my);
        if (q.value.my?.passed) setQuizPassed(true);
      }
      if (p.status === "fulfilled") {
        setPractice(p.value.practice);
        setSubmissions(p.value.my_submissions);
        if (p.value.quiz_passed) setQuizPassed(true);
      }
      if (q.status === "rejected" || p.status === "rejected")
        setLoadFailed(true);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [slug, loggedIn, authLoading, reloadKey]);

  const adaTes = loaded && Boolean(quiz && quiz.questions.length > 0);
  useEffect(() => {
    onHasQuizChange(adaTes);
  }, [adaTes, onHasQuizChange]);

  const adaPraktik = Boolean(
    loggedIn && practice?.enabled && quizPassed,
  );
  // Dari Misi (Praktik akhir): ?praktik=1 langsung membuka popup
  // praktik begitu datanya siap dan tesnya memang sudah lulus.
  useEffect(() => {
    if (!adaPraktik) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("praktik") === "1") setPracticeOpen(true);
  }, [adaPraktik]);

  if (!loaded) return null;

  // Hasil baru langsung tercermin di intro berikutnya (percobaan,
  // terbaik, lulus) tanpa nunggu refetch; lulus membuka Praktik.
  const handleQuizResult = (result: QuizSubmitResult) => {
    setMy((prev) => ({
      attempts: (prev?.attempts ?? 0) + 1,
      best_score: Math.max(prev?.best_score ?? 0, result.score_percent),
      passed: (prev?.passed ?? false) || result.passed,
    }));
    if (result.passed) {
      setQuizPassed(true);
      void loadPractice();
    }
  };

  const kirimanTerakhir = [...submissions].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];

  return (
    <>
      {adaTes && quiz && quizOpen ? (
        <TesPemahaman
          sessionId={sessionId}
          onRetry={async () => {
            const fresh = await fetchMateriQuiz(slug, loggedIn);
            setQuiz(fresh.quiz);
            setSessionId(fresh.sessionId);
          }}
          slug={slug}
          quiz={quiz}
          my={my}
          loggedIn={loggedIn}
          readingWordsPerMinute={readingWordsPerMinute}
          hasPractice={adaPraktik}
          onResult={handleQuizResult}
          onClose={onCloseQuiz}
        />
      ) : null}
      {adaPraktik && practice && practiceOpen ? (
        <Praktik
          slug={slug}
          practice={practice}
          submissions={submissions}
          body={practiceBody}
          onBodyChange={setPracticeBody}
          onSubmitted={() => void loadPractice()}
          onClose={() => setPracticeOpen(false)}
        />
      ) : null}
      {adaTes && !loggedIn && !authLoading ? (
        // Tamu yang mendarat di #tes-praktik dari detail materi:
        // pintu Tes & Praktik tetap terlihat jelas di akhir
        // artikel, bukan hanya tombol bar bawah.
        <div className="mt-14">
          <TamuCta
            next={`/materi/${slug}/baca`}
            judul="Tes Pemahaman & Ujian Praktik"
            teks="Materi ini punya tes pemahaman, dan praktiknya terbuka setelah lulus. Masuk atau daftar dulu untuk ikut dan menyimpan nilaimu."
            pratinjau={[
              "Soal pilihan ganda satu per satu",
              "Nilai langsung keluar",
              "Praktik dinilai admin setelah lulus",
            ]}
          />
        </div>
      ) : null}
      {loadFailed && loggedIn ? (
        <div className="mt-14">
          <section aria-labelledby="ujian-gagal-muat" className={CARD}>
            <h2 id="ujian-gagal-muat" className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
              Ujian materi belum bisa dimuat
            </h2>
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              Tes Pemahaman dan Praktik materi ini belum termuat, bukan berarti tidak ada. Coba muat ulang.
            </p>
            <button type="button" className="aks-btn-secondary mt-4"
              onClick={() => setReloadKey((k) => k + 1)}>Muat Ulang Ujian</button>
          </section>
        </div>
      ) : null}
      {adaPraktik && practice ? (
        // Pintu masuk praktik di akhir artikel setelah lulus:
        // ujiannya sendiri popup modal, bukan inline, supaya
        // tetap bisa dibuka lagi tanpa mengulang tes.
        <div className="mt-14">
          <section aria-labelledby="praktik-pintu" className={CARD}>
            <p className="aks-kicker">Ujian Materi</p>
            <h2
              id="praktik-pintu"
              className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white"
            >
              Ujian Praktik
            </h2>
            <span aria-hidden="true" className="mt-2.5 block h-[3px] w-12 rounded-full bg-ice" />
            <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
              {kirimanTerakhir?.status === "passed"
                ? "Praktik materi ini sudah lulus. Buka lagi buat melihat hasil dan catatan admin."
                : kirimanTerakhir?.status === "pending"
                  ? "Kiriman praktikmu lagi dinilai admin. Buka popupnya buat melihat status."
                  : "Tes pemahaman sudah lulus. Lanjut ke ujian praktiknya lewat popup."}
            </p>
            {kirimanTerakhir ? (
              <div className="mt-4">
                <StatusChip status={kirimanTerakhir.status} />
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" onClick={() => setPracticeOpen(true)} className="aks-btn-primary w-full shadow-lift sm:w-auto">
                {kirimanTerakhir ? "Buka Lagi Praktik" : "Kerjakan Praktik"}
              </button>
              <Link href="/praktik" className="aks-btn-secondary w-full sm:w-auto">
                Semua Ujian Praktik
              </Link>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
