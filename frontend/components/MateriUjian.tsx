"use client";

// Ujian di akhir artikel materi: Tes Pemahaman (satu soal satu
// layar, progres di atas kartu) lalu Praktik (editor mini) yang
// terbuka setelah tes lulus. Section hanya muncul bila materinya
// memang punya tes/praktik; tamu diajak masuk dulu.
import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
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
  "rounded-[24px] border border-ink/10 bg-white/75 p-5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/80 sm:p-7";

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

function TesPemahaman({
  slug,
  quiz,
  my,
  loggedIn,
  onPassed,
}: {
  slug: string;
  quiz: MateriQuiz;
  my: MyQuiz | null;
  loggedIn: boolean;
  onPassed: () => void;
}) {
  const [phase, setPhase] = useState<QuizPhase>("intro");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cardRef = useRef<HTMLElement>(null);

  const total = quiz.questions.length;
  const current = quiz.questions[index];
  const answered = answers.filter((a) => a !== null).length;

  const mulai = () => {
    setAnswers(Array.from({ length: total }, () => null));
    setIndex(0);
    setResult(null);
    setError("");
    setPhase("jalan");
  };

  const kirim = async () => {
    if (answers.some((a) => a === null)) return;
    setBusy(true);
    setError("");
    try {
      const r = await submitMateriQuiz(slug, answers as number[]);
      setResult(r);
      setPhase("hasil");
      if (r.passed) onPassed();
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch {
      setError("Jawaban belum terkirim. Coba kirim lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section ref={cardRef} aria-labelledby="tes-pemahaman" className={CARD}>
      <p className="aks-kicker">Ujian Materi</p>
      <h2
        id="tes-pemahaman"
        className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white"
      >
        Tes Pemahaman
      </h2>
      <span aria-hidden="true" className="mt-2.5 block h-[3px] w-12 rounded-full bg-ice" />

      {phase === "intro" ? (
        <div className="aks-panel-in">
          <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
            {`${total} soal pilihan ganda. Nilai lulus ${quiz.pass_score}. Kerjakan santai, bisa diulang kalau belum lulus.`}
          </p>
          {my && my.attempts > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                {`Sudah ${my.attempts} kali mencoba · terbaik ${my.best_score}`}
              </span>
              {my.passed ? <StatusChip status="passed" /> : null}
            </div>
          ) : null}
          {loggedIn ? (
            <button type="button" onClick={mulai} className="aks-btn-primary mt-5 shadow-lift">
              {my?.passed ? "Ulangi Tes" : "Mulai Tes"}
            </button>
          ) : (
            <div className="mt-5">
              <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
                Masuk dulu buat ikut tes dan menyimpan nilaimu.
              </p>
              <Link
                href={`/login?next=/materi/${slug}/baca`}
                className="aks-btn-primary mt-3 shadow-lift"
              >
                Masuk
              </Link>
            </div>
          )}
        </div>
      ) : null}

      {phase === "jalan" && current ? (
        <div>
          <div
            className="mt-5 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
            role="progressbar"
            aria-valuenow={index + 1}
            aria-valuemin={1}
            aria-valuemax={total}
            aria-label={`Soal ${index + 1} dari ${total}`}
          >
            <div
              className="h-full rounded-full bg-ice transition-[width] duration-500 ease-out"
              style={{ width: `${((index + 1) / total) * 100}%` }}
            />
          </div>
          <p className="mt-2 text-[13px] font-bold tabular-nums text-ink/55 dark:text-white/55">
            {`Soal ${index + 1} dari ${total} · ${answered} terjawab`}
          </p>

          <div key={index} className="aks-panel-in">
            <p className="mt-4 whitespace-pre-line font-reader text-[19px] font-bold leading-snug text-ink dark:text-white">
              {current.question}
            </p>
            <div className="mt-4 space-y-2.5" role="radiogroup" aria-label="Pilihan jawaban">
              {current.options.map((option, i) => {
                const dipilih = answers[index] === i;
                return (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={dipilih}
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

          <div className="mt-6 flex items-center gap-2.5">
            <button
              type="button"
              disabled={index === 0 || busy}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className="aks-btn-secondary"
            >
              ← Kembali
            </button>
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
        <div className="aks-panel-in text-center">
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
            {`${result.correct_count} dari ${result.total} soal benar · nilai lulus ${result.pass_score}`}
          </p>
          <p className="mt-3 font-reader text-[20px] font-bold text-ink dark:text-white">
            {result.passed
              ? "Selamat, kamu lulus tes ini."
              : "Belum lulus. Baca lagi materinya, lalu coba lagi."}
          </p>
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
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <button type="button" onClick={mulai} className="aks-btn-secondary">
              Ulangi Tes
            </button>
            <Link href="/misi" className="aks-btn-primary shadow-lift">
              Lihat Jalur Badge
            </Link>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Praktik({
  slug,
  practice,
  submissions,
  onSubmitted,
}: {
  slug: string;
  practice: MateriPractice;
  submissions: PracticeSubmission[];
  onSubmitted: () => void;
}) {
  const [body, setBody] = useState("");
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
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await submitMateriPractice(slug, body.trim());
      setBody("");
      setNotice("Praktik terkirim. Tunggu dinilai admin ya.");
      onSubmitted();
    } catch {
      setError("Praktik belum terkirim. Coba lagi sebentar lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="praktik-materi" className={CARD}>
      <p className="aks-kicker">Ujian Materi</p>
      <h2
        id="praktik-materi"
        className="mt-1.5 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white"
      >
        Praktik
      </h2>
      <span aria-hidden="true" className="mt-2.5 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-3 whitespace-pre-line text-[15px] leading-7 text-ink/80 dark:text-white/80">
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
                        <span className="min-w-0 break-words">{r.label}</span>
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
            onChange={(e) => setBody(e.target.value)}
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
    </section>
  );
}

export function MateriUjian({ slug }: { slug: string }) {
  const { user, loading: authLoading } = useAuth();
  const loggedIn = Boolean(user);
  const [quiz, setQuiz] = useState<MateriQuiz | null>(null);
  const [my, setMy] = useState<MyQuiz | null>(null);
  const [practice, setPractice] = useState<MateriPractice | null>(null);
  const [submissions, setSubmissions] = useState<PracticeSubmission[]>([]);
  const [quizPassed, setQuizPassed] = useState(false);
  const [loaded, setLoaded] = useState(false);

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
    Promise.allSettled([
      fetchMateriQuiz(slug, loggedIn),
      fetchMateriPractice(slug, loggedIn),
    ]).then(([q, p]) => {
      if (!alive) return;
      if (q.status === "fulfilled") {
        setQuiz(q.value.quiz);
        setMy(q.value.my);
        if (q.value.my?.passed) setQuizPassed(true);
      }
      if (p.status === "fulfilled") {
        setPractice(p.value.practice);
        setSubmissions(p.value.my_submissions);
        if (p.value.quiz_passed) setQuizPassed(true);
      }
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [slug, loggedIn, authLoading]);

  if (!loaded) return null;
  const adaTes = Boolean(quiz && quiz.questions.length > 0);
  const adaPraktik = Boolean(
    loggedIn && practice?.enabled && quizPassed,
  );
  if (!adaTes && !adaPraktik) return null;

  return (
    <div className="mt-14 space-y-5">
      {adaTes && quiz ? (
        <TesPemahaman
          slug={slug}
          quiz={quiz}
          my={my}
          loggedIn={loggedIn}
          onPassed={() => {
            setQuizPassed(true);
            void loadPractice();
          }}
        />
      ) : null}
      {adaPraktik && practice ? (
        <Praktik
          slug={slug}
          practice={practice}
          submissions={submissions}
          onSubmitted={() => void loadPractice()}
        />
      ) : null}
    </div>
  );
}
