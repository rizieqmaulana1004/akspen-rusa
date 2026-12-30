"use client";

// Wizard Novel AI premium (/novel-ai): tema -> genre -> judul
// -> outline (tulis sendiri / dibuatkan AI lalu bisa diedit)
// -> jumlah kata -> bab jadi. Satu aksi utama per langkah.
// Login gate pola Nara (useAuth + Masuk/Daftar ?next=).
// Request outline/bab lewat lib/akspenNovelAi (timeout khusus
// 300 detik); selama menunggu tampil popup solid berisi status
// + penghitung waktu, karena bab bisa menit-an.

import Link from "@/components/LocaleLink";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useGenreOptions } from "@/lib/useGenreOptions";
import {
  NOVEL_AI_CHAPTER_OPTIONS,
  NOVEL_AI_WORD_OPTIONS,
  novelAiErrorMessage,
  requestNovelAiBab,
  requestNovelAiOutline,
  type NovelAiWordCount,
} from "@/lib/akspenNovelAi";
import { LogoMark } from "@/components/Logo";

const STEP_LABELS = ["Tema", "Genre", "Judul", "Outline", "Bab & Kata"];
const TEMA_EXAMPLES = [
  "Penjaga mercusuar yang menerima surat dari masa depan",
  "Dua rival lomba masak yang terjebak di kota kecil",
  "Santri yang diam-diam jadi detektif di pesantrennya",
];
const WORD_HINTS: Record<NovelAiWordCount, string> = {
  1000: "Bab ringkas, enak buat pembuka",
  2000: "Bab standar, seimbang",
  3000: "Bab panjang, paling dalam",
};

type OutlineMode = "sendiri" | "otomatis";
type BusyKind = "outline" | "bab" | null;

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} menit ${s} detik` : `${s} detik`;
}

function countWords(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return text.trim() ? words.length : 0;
}

/** Render bab rapi: paragraf serif, markdown mentah dibersihkan. */
function ChapterText({ text }: { text: string }) {
  const paragraphs = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split("\n")
        .map((line) =>
          line
            .replace(/^#{1,6}\s+/, "")
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/__([^_]+)__/g, "$1")
            .trim(),
        )
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean);
  return (
    <div className="font-reader text-[17px] leading-8 text-ink dark:text-white">
      {paragraphs.map((paragraph, i) => (
        <p key={i} className={i === 0 ? "" : "mt-4 indent-8"}>
          {paragraph}
        </p>
      ))}
    </div>
  );
}

export function NovelAiWizard() {
  const { user, loading: authLoading } = useAuth();
  const genreOptions = useGenreOptions(Boolean(user));

  const [step, setStep] = useState(1); // 1-5 wizard, 6 hasil
  const [tema, setTema] = useState("");
  const [genre, setGenre] = useState("");
  const [genreCustom, setGenreCustom] = useState("");
  const [judul, setJudul] = useState("");
  const [outlineMode, setOutlineMode] = useState<OutlineMode>("otomatis");
  const [outline, setOutline] = useState("");
  const [outlineFromAi, setOutlineFromAi] = useState(false);
  const [jumlahKata, setJumlahKata] = useState<NovelAiWordCount>(2000);
  const [jumlahBab, setJumlahBab] = useState<number>(5);
  const [babs, setBabs] = useState<string[]>([]);
  const [babKe, setBabKe] = useState(0);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef<BusyKind>(null);
  busyRef.current = busy;

  const genreFinal = genreCustom.trim() || genre;
  const outlineReady = outline.trim().length >= 20;

  // Penghitung waktu selama AI bekerja, biar member tahu
  // prosesnya hidup dan tidak menutup halaman di tengah jalan.
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  // Cegah tab tertutup tidak sengaja selagi bab dibuat.
  useEffect(() => {
    if (!busy) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [busy]);

  function goTo(next: number) {
    if (busyRef.current) return;
    setError("");
    setStep(next);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function buatOutline() {
    if (busy) return;
    setBusy("outline");
    setError("");
    try {
      const result = await requestNovelAiOutline({
        tema,
        genre: genreFinal,
        judul,
        chapters: jumlahBab,
      });
      setOutline(result.text);
      setOutlineFromAi(true);
      if (result.remaining !== null) setRemaining(result.remaining);
    } catch (err) {
      setError(novelAiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function buatBab() {
    if (busy) return;
    setBusy("bab");
    setError("");
    setCopied(false);
    // Berurutan satu-satu: tiap bab berikutnya menerima
    // judul+akhir bab-bab sebelumnya supaya konteks nyambung.
    // Gagal di tengah: bab yang sudah jadi tetap tersimpan,
    // tombol yang sama melanjutkan dari bab berikutnya.
    const done = [...babs];
    try {
      while (done.length < jumlahBab) {
        const n = done.length + 1;
        setBabKe(n);
        const previous = done
          .map((text, i) => `Bab ${i + 1} (akhir): …${text.slice(-1200)}`)
          .join("\n\n");
        const result = await requestNovelAiBab({
          tema,
          genre: genreFinal,
          judul,
          outline,
          jumlahKata,
          chapterNumber: n,
          chapters: jumlahBab,
          previous,
        });
        done.push(result.text);
        setBabs([...done]);
        if (result.remaining !== null) setRemaining(result.remaining);
      }
      setStep(6);
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      setBabs([...done]);
      setError(
        done.length > 0
          ? `${novelAiErrorMessage(err)} Bab 1–${done.length} sudah jadi dan tersimpan di halaman ini; ketuk Buat Bab lagi buat melanjutkan Bab ${done.length + 1}.`
          : novelAiErrorMessage(err),
      );
      if (done.length > 0) setStep(6);
    } finally {
      setBusy(null);
      setBabKe(0);
    }
  }

  async function salinBab() {
    const text = `${judul.trim()}\n\n${babs.map((b, i) => `Bab ${i + 1}\n\n${b.trim()}`).join("\n\n\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard API bisa ditolak (izin/browser lama): fallback
      // textarea sementara + execCommand.
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        setCopied(true);
      } catch {
        setError("Gagal menyalin otomatis. Blok teks babnya, lalu salin manual, ya.");
      } finally {
        document.body.removeChild(area);
      }
    }
  }

  function buatLagi() {
    setStep(1);
    setTema("");
    setGenre("");
    setGenreCustom("");
    setJudul("");
    setOutlineMode("otomatis");
    setOutline("");
    setOutlineFromAi(false);
    setJumlahKata(2000);
    setBabs([]);
    setError("");
    setCopied(false);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const header = (
    <header>
      <p className="aks-kicker">AKSPEN RUSA · Novel AI</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
        <h1 className="aks-section-title text-[32px] sm:text-[38px]">
          Buat Novel dengan AI
        </h1>
        <span className="rounded-full bg-ice-calm px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
          Premium AI
        </span>
      </div>
      <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Lima langkah: tema, genre, judul, outline, jumlah bab &amp;
        kata. AI menulis bab-babnya berurutan, konteksnya nyambung.
      </p>
      {remaining !== null ? (
        <p className="mt-2 text-[13px] font-semibold text-ice-deep dark:text-ice-bright">
          Sisa kuota AI hari ini: {remaining}
        </p>
      ) : null}
    </header>
  );

  if (authLoading) {
    return (
      <div ref={topRef} className="mx-auto w-full max-w-3xl pb-10 pt-6 sm:py-10">
        {header}
        <div className="aks-card aks-card-pad mt-6" role="status">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink/60 dark:text-white/60">
            <span aria-hidden="true" className="aks-spinner" />
            Memuat Novel AI…
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div ref={topRef} className="mx-auto w-full max-w-3xl pb-10 pt-6 sm:py-10">
        {header}
        <div className="aks-card aks-card-pad mx-auto mt-8 max-w-sm text-center">
          <LogoMark className="mx-auto h-16 w-16" />
          <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
            Masuk dulu buat memakai Novel AI premium dan menulis bab
            pertamamu bareng AI AKSPEN RUSA.
          </p>
          <span className="mt-5 flex flex-col gap-2">
            <Link href="/login?next=/novel-ai" className="aks-btn-primary w-full">
              Masuk
            </Link>
            <Link href="/register?next=/novel-ai" className="aks-btn-secondary w-full">
              Daftar
            </Link>
          </span>
        </div>
      </div>
    );
  }

  const busyMessage =
    busy === "outline"
      ? elapsed < 20
        ? "AI sedang menyusun outline dari tema, genre, dan judulmu…"
        : "Outline masih disusun. Bentar lagi, ya…"
      : elapsed < 30
        ? `AI sedang menulis Bab ${babKe || 1} dari ${jumlahBab}, nyambung dari bab sebelumnya…`
        : elapsed < 90
          ? "Bab panjang memang makan waktu. AI masih menulis, jangan tutup halaman ini…"
          : "Masih ditulis. Bab 2.000–3.000 kata bisa beberapa menit, tetap di halaman ini, ya…";

  return (
    <div ref={topRef} className="mx-auto w-full max-w-3xl scroll-mt-24 pb-10 pt-6 sm:py-10">
      {header}

      {/* Indikator langkah: langkah yang sudah dilewati bisa
          diketuk buat kembali, langkah depan terkunci. */}
      <ol aria-label="Langkah Novel AI" className="mt-6 flex gap-1.5 sm:gap-2">
        {STEP_LABELS.map((label, i) => {
          const n = i + 1;
          const active = step === n;
          const done = step > n;
          return (
            <li key={label} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!done || Boolean(busy)}
                onClick={() => goTo(n)}
                aria-current={active ? "step" : undefined}
                className={`flex min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center transition ${
                  active
                    ? "bg-ice-calm text-white"
                    : done
                      ? "bg-ice-soft text-ice-deep hover:bg-ice/20 dark:bg-ice/15 dark:text-ice-bright"
                      : "bg-ink/[0.04] text-ink/45 dark:bg-white/[0.05] dark:text-white/40"
                }`}
              >
                <span className="text-[11px] font-bold leading-none">
                  {done ? "✓" : n}
                </span>
                <span className="w-full truncate text-[11px] font-semibold leading-tight sm:text-xs">
                  {label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {error ? (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-semibold leading-6 text-danger dark:border-danger-bright/40 dark:bg-danger/10 dark:text-danger-bright"
        >
          {error}
        </div>
      ) : null}

      {step === 1 ? (
        <section aria-labelledby="novel-ai-tema" className="aks-card aks-card-pad mt-5">
          <h2 id="novel-ai-tema" className="text-base font-bold">
            1. Tema ceritamu apa?
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Satu-dua kalimat cukup: siapa tokohnya, apa masalahnya.
          </p>
          <label className="aks-label mt-4" htmlFor="novel-ai-tema-input">
            Tema
          </label>
          <textarea
            id="novel-ai-tema-input"
            className="aks-input"
            rows={3}
            maxLength={500}
            value={tema}
            onChange={(e) => setTema(e.target.value)}
            placeholder="Contoh: penjaga mercusuar yang menerima surat dari masa depan"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {TEMA_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setTema(example)}
                className="aks-pill text-left"
              >
                {example}
              </button>
            ))}
          </div>
          <div className="mt-6 flex justify-end">
            <button
              type="button"
              className="aks-btn-primary w-full sm:w-auto"
              disabled={tema.trim().length < 10}
              onClick={() => goTo(2)}
            >
              Lanjut ke Genre
            </button>
          </div>
          {tema.trim().length > 0 && tema.trim().length < 10 ? (
            <p className="mt-2 text-right text-[13px] font-medium text-ink/55 dark:text-white/55">
              Temanya kependekan, tambahkan sedikit lagi.
            </p>
          ) : null}
        </section>
      ) : null}

      {step === 2 ? (
        <section aria-labelledby="novel-ai-genre" className="aks-card aks-card-pad mt-5">
          <h2 id="novel-ai-genre" className="text-base font-bold">
            2. Pilih genre
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Genre menentukan rasa dan gaya bab yang ditulis AI.
          </p>
          <div role="radiogroup" aria-label="Genre" className="mt-4 flex flex-wrap gap-2">
            {genreOptions.map((option) => {
              const selected = !genreCustom.trim() && genre === option.labelId;
              return (
                <button
                  key={option.slug}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setGenre(option.labelId);
                    setGenreCustom("");
                  }}
                  className={`aks-pill ${selected ? "aks-pill-active" : ""}`}
                >
                  {option.labelId}
                </button>
              );
            })}
          </div>
          <label className="aks-label mt-5" htmlFor="novel-ai-genre-custom">
            Atau genre lain (opsional)
          </label>
          <input
            id="novel-ai-genre-custom"
            className="aks-input"
            maxLength={60}
            value={genreCustom}
            onChange={(e) => setGenreCustom(e.target.value)}
            placeholder="Contoh: Romansa Fantasi, Slice of Life, Misteri Sekolah"
          />
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <button type="button" className="aks-btn-secondary" onClick={() => goTo(1)}>
              Kembali
            </button>
            <button
              type="button"
              className="aks-btn-primary"
              disabled={!genreFinal}
              onClick={() => goTo(3)}
            >
              Lanjut ke Judul
            </button>
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section aria-labelledby="novel-ai-judul" className="aks-card aks-card-pad mt-5">
          <h2 id="novel-ai-judul" className="text-base font-bold">
            3. Judul novelmu
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Judul kerja juga boleh, nanti bisa diganti kapan saja.
          </p>
          <dl className="mt-4 grid gap-2 rounded-lg bg-ink/[0.03] px-4 py-3 text-sm dark:bg-white/[0.04]">
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Tema</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">{tema.trim()}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Genre</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">{genreFinal}</dd>
            </div>
          </dl>
          <label className="aks-label mt-4" htmlFor="novel-ai-judul-input">
            Judul
          </label>
          <input
            id="novel-ai-judul-input"
            className="aks-input"
            maxLength={120}
            value={judul}
            onChange={(e) => setJudul(e.target.value)}
            placeholder="Contoh: Surat dari Mercusuar"
          />
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <button type="button" className="aks-btn-secondary" onClick={() => goTo(2)}>
              Kembali
            </button>
            <button
              type="button"
              className="aks-btn-primary"
              disabled={judul.trim().length < 3}
              onClick={() => goTo(4)}
            >
              Lanjut ke Outline
            </button>
          </div>
        </section>
      ) : null}

      {step === 4 ? (
        <section aria-labelledby="novel-ai-outline" className="aks-card aks-card-pad mt-5">
          <h2 id="novel-ai-outline" className="text-base font-bold">
            4. Outline bab
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Tulis outline sendiri, atau biarkan AI menyusunnya dari
            tema, genre, dan judulmu.
          </p>
          <p className="mt-4 text-sm font-semibold">Mau berapa bab?</p>
          <div role="radiogroup" aria-label="Jumlah bab" className="mt-2 flex flex-wrap gap-2">
            {NOVEL_AI_CHAPTER_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={jumlahBab === option}
                onClick={() => setJumlahBab(option)}
                className={`aks-pill ${jumlahBab === option ? "aks-pill-active" : ""}`}
              >
                {option} bab
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Cara membuat outline" className="mt-4 grid gap-2 sm:grid-cols-2">
            {(
              [
                {
                  value: "otomatis",
                  title: "Buatkan Otomatis",
                  desc: "AI menyusun outline, kamu tinggal mengeditnya.",
                },
                {
                  value: "sendiri",
                  title: "Tulis Sendiri",
                  desc: "Kamu yang menentukan alur babnya.",
                },
              ] as { value: OutlineMode; title: string; desc: string }[]
            ).map((option) => {
              const selected = outlineMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setOutlineMode(option.value)}
                  className={`min-h-[44px] rounded-lg border px-4 py-3 text-left transition ${
                    selected
                      ? "border-ice-deep bg-ice-soft dark:border-ice-bright dark:bg-ice/15"
                      : "border-ink/15 bg-white hover:border-ink/35 dark:border-white/20 dark:bg-graphite-surface dark:hover:border-white/40"
                  }`}
                >
                  <span className="block text-sm font-bold">{option.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-ink/65 dark:text-white/65">
                    {option.desc}
                  </span>
                </button>
              );
            })}
          </div>

          {outlineMode === "otomatis" && !outlineFromAi ? (
            <button
              type="button"
              className="aks-btn-primary mt-5 w-full sm:w-auto"
              disabled={Boolean(busy)}
              onClick={buatOutline}
            >
              {busy === "outline" ? (
                <>
                  <span aria-hidden="true" className="aks-spinner" />
                  Menyusun Outline…
                </>
              ) : (
                "Buatkan Outline"
              )}
            </button>
          ) : null}

          {(outlineMode === "sendiri" || outlineFromAi) ? (
            <>
              <label className="aks-label mt-5" htmlFor="novel-ai-outline-input">
                {outlineFromAi ? "Outline dari AI (bisa diedit)" : "Outline kamu"}
              </label>
              <textarea
                id="novel-ai-outline-input"
                className="aks-input"
                rows={10}
                maxLength={6000}
                value={outline}
                onChange={(e) => setOutline(e.target.value)}
                placeholder={
                  "Contoh:\n- Pembuka: tokoh menerima surat misterius\n- Konflik: isi surat mengancam keluarganya\n- Penutup bab: ia memutuskan berangkat malam ini"
                }
              />
              <p className="mt-1.5 text-[13px] font-medium text-ink/55 dark:text-white/55">
                {countWords(outline).toLocaleString("id-ID")} kata
                {outlineReady ? "" : " · minimal sekitar 20 karakter biar AI punya pegangan"}
              </p>
              {outlineMode === "otomatis" && outlineFromAi ? (
                <button
                  type="button"
                  className="aks-btn-secondary mt-3"
                  disabled={Boolean(busy)}
                  onClick={buatOutline}
                >
                  {busy === "outline" ? (
                    <>
                      <span aria-hidden="true" className="aks-spinner" />
                      Menyusun Ulang…
                    </>
                  ) : (
                    "Buat Ulang Outline"
                  )}
                </button>
              ) : null}
            </>
          ) : null}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <button
              type="button"
              className="aks-btn-secondary"
              disabled={Boolean(busy)}
              onClick={() => goTo(3)}
            >
              Kembali
            </button>
            <button
              type="button"
              className="aks-btn-primary"
              disabled={!outlineReady || Boolean(busy)}
              onClick={() => goTo(5)}
            >
              Lanjut ke Bab & Kata
            </button>
          </div>
        </section>
      ) : null}

      {step === 5 ? (
        <section aria-labelledby="novel-ai-kata" className="aks-card aks-card-pad mt-5">
          <h2 id="novel-ai-kata" className="text-base font-bold">
            5. Mau berapa bab, berapa panjang tiap bab?
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Bab dibuat berurutan satu-satu, tiap bab nyambung dari
            akhir bab sebelumnya. Makin banyak bab, makin lama.
          </p>
          <div role="radiogroup" aria-label="Jumlah bab" className="mt-4 grid grid-cols-5 gap-2">
            {NOVEL_AI_CHAPTER_OPTIONS.map((option) => {
              const selected = jumlahBab === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setJumlahBab(option)}
                  className={`min-h-[44px] rounded-lg border px-2 py-3 text-center transition ${
                    selected
                      ? "border-ice-deep bg-ice-soft dark:border-ice-bright dark:bg-ice/15"
                      : "border-ink/15 bg-white hover:border-ink/35 dark:border-white/20 dark:bg-graphite-surface dark:hover:border-white/40"
                  }`}
                >
                  <span className="block text-lg font-extrabold leading-none">{option}</span>
                  <span className="mt-1 block text-[11px] font-semibold text-ink/60 dark:text-white/60">bab</span>
                </button>
              );
            })}
          </div>
          <div role="radiogroup" aria-label="Jumlah kata" className="mt-4 grid grid-cols-3 gap-2">
            {NOVEL_AI_WORD_OPTIONS.map((option) => {
              const selected = jumlahKata === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setJumlahKata(option)}
                  className={`min-h-[44px] rounded-lg border px-2 py-3 text-center transition ${
                    selected
                      ? "border-ice-deep bg-ice-soft dark:border-ice-bright dark:bg-ice/15"
                      : "border-ink/15 bg-white hover:border-ink/35 dark:border-white/20 dark:bg-graphite-surface dark:hover:border-white/40"
                  }`}
                >
                  <span className="block text-lg font-extrabold leading-none">
                    {option.toLocaleString("id-ID")}
                  </span>
                  <span className="mt-1 block text-[11px] font-semibold leading-tight text-ink/60 dark:text-white/60">
                    kata · {WORD_HINTS[option]}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="aks-label mt-5" htmlFor="novel-ai-kata-slider">
            Geser jumlah kata: {jumlahKata.toLocaleString("id-ID")} kata
          </label>
          <input
            id="novel-ai-kata-slider"
            type="range"
            min={1000}
            max={3000}
            step={1000}
            value={jumlahKata}
            onChange={(e) =>
              setJumlahKata(Number(e.target.value) as NovelAiWordCount)
            }
            className="mt-2 h-11 w-full accent-[#0a2a5e] dark:accent-[#a9c6f2]"
          />
          <dl className="mt-4 grid gap-2 rounded-lg bg-ink/[0.03] px-4 py-3 text-sm dark:bg-white/[0.04]">
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Judul</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">{judul.trim()}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Genre</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">{genreFinal}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Tema</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">{tema.trim()}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold">Outline</dt>
              <dd className="min-w-0 text-ink/70 dark:text-white/70">
                {countWords(outline).toLocaleString("id-ID")} kata, siap ditulis jadi bab
              </dd>
            </div>
          </dl>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <button
              type="button"
              className="aks-btn-secondary"
              disabled={Boolean(busy)}
              onClick={() => goTo(4)}
            >
              Kembali
            </button>
            <button
              type="button"
              className="aks-btn-primary"
              disabled={Boolean(busy)}
              onClick={buatBab}
            >
              {busy === "bab" ? (
                <>
                  <span aria-hidden="true" className="aks-spinner" />
                  Menulis Bab…
                </>
              ) : (
                `Buat ${jumlahBab} Bab × ${jumlahKata.toLocaleString("id-ID")} Kata`
              )}
            </button>
          </div>
        </section>
      ) : null}

      {step === 6 ? (
        <section aria-labelledby="novel-ai-hasil" className="mt-5">
          <div className="aks-card aks-card-pad">
            <p className="aks-kicker">
              {genreFinal} · {babs.length} dari {jumlahBab} bab · hasil{" "}
              {countWords(babs.join(" ")).toLocaleString("id-ID")} kata
            </p>
            <h2 id="novel-ai-hasil" className="aks-page-title mt-2">
              {judul.trim()}
            </h2>
            <span aria-hidden="true" className="mt-3 block h-[2px] w-14 rounded-full bg-ice" />
            {babs.map((text, i) => (
              <div key={i} className="mt-6">
                <h3 className="text-base font-bold">Bab {i + 1}</h3>
                <div className="mt-3">
                  <ChapterText text={text} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" className="aks-btn-primary flex-1" onClick={salinBab}>
              {copied ? "Tersalin ✓" : `Salin ${babs.length} Bab`}
            </button>
            {babs.length < jumlahBab ? (
              <button type="button" className="aks-btn-secondary flex-1" disabled={Boolean(busy)} onClick={buatBab}>
                Lanjutkan Bab {babs.length + 1}–{jumlahBab}
              </button>
            ) : null}
            <button type="button" className="aks-btn-secondary flex-1" onClick={buatLagi}>
              Buat Lagi
            </button>
          </div>
          <p className="mt-3 text-center text-[13px] font-medium text-ink/55 dark:text-white/55">
            Hasil AI adalah draf awal. Baca ulang dan edit dengan
            gayamu sendiri sebelum diterbitkan, ya.
          </p>
        </section>
      ) : null}

      {/* Popup status solid selama AI bekerja: bab bisa
          menit-an, member harus tahu prosesnya masih jalan. */}
      {busy ? (
        <div
          className="aks-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="status"
          aria-live="polite"
        >
          <div className="aks-modal-panel w-full max-w-sm rounded-lg bg-white p-6 text-center shadow-lift dark:bg-graphite-surface">
            <LogoMark className="mx-auto h-14 w-14" />
            <p className="mt-4 flex items-center justify-center gap-2 text-[15px] font-bold text-ink dark:text-white">
              <span aria-hidden="true" className="aks-spinner" />
              {busy === "outline" ? "Menyusun outline…" : `Menulis Bab ${babKe || 1}/${jumlahBab}…`}
            </p>
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              {busyMessage}
            </p>
            <p className="mt-3 text-[13px] font-bold tabular-nums text-ice-deep dark:text-ice-bright">
              Berjalan {formatElapsed(elapsed)}
            </p>
            <div
              aria-hidden="true"
              className="mx-auto mt-4 h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/10"
            >
              <div className="h-full w-1/3 animate-pulse rounded-full bg-ice-calm" />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
