"use client";

// Tools Belajar (/tools): Tanya AI (POST /api/v1/akspen-ai/chat,
// GET /api/v1/akspen-ai/history; 503 = belum aktif), cek KBBI/
// kata baku/sinonim + cek ejaan PUEBI/EYD (components/
// KbbiTools), plus tools ringan client-side — hitung kata/
// kalimat, cek kata berulang, prompt latihan acak. Teks di
// tools lokal tidak dikirim ke mana pun; hanya pesan Tanya AI
// yang pergi ke server. Cek KBBI memakai dataset lokal di
// server AKSPEN sendiri (tanpa API luar).

import Link from "@/components/LocaleLink";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  fetchAkspenAiHistory,
  sendAkspenAiChat,
  type AkspenAiMessage,
} from "@/lib/akspenAi";
import { ApiError } from "@/lib/api";
import { CleanAiText } from "@/components/AiResultCard";
import { LogoMark } from "@/components/Logo";
import { EjaanSection, KbbiSection } from "@/components/KbbiTools";
import { GlossarySection } from "@/components/GlossaryTools";
import {
  KamusBahasaSection,
  KosakataSastraSection,
  NamaTokohSection,
  TesaurusSection,
} from "@/components/ToolsExtra";
import { AnalisisBabSection, AnalisisDialogAiSection, AnalisisNarasiSection, PromptLatihanAi } from "@/components/AiAnalysisTools";
import { useAuth } from "@/lib/auth";
import {
  adjacentRepeats,
  randomPracticePrompt,
  repeatedWords,
  textStats,
  type PracticePrompt,
} from "@/lib/toolsBelajar";

function SectionTitle({ id, children, sub }: { id: string; children: string; sub?: string }) {
  return (
    <div>
      <h2 id={id} className="aks-section-title">{children}</h2>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      {sub ? (
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

type AiState =
  | { kind: "loading" }
  | { kind: "guest" }
  | { kind: "inactive" }
  | { kind: "error"; message: string }
  | { kind: "ready" };

function isInactive(err: unknown): boolean {
  return err instanceof ApiError && err.status === 503;
}

const SUGGESTIONS = [
  "Bedanya dialog tag dan dialog aksi apa?",
  "Kasih contoh POV ruangan yang kuat.",
  "Dialogku kaku, gimana benerinnya?",
  "Tokohku datar, mulai dari mana?",
];

function bubbleTime(createdAt: string | null): string {
  if (!createdAt) return "";
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
}

export function TanyaAi() {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<AiState>({ kind: "loading" });
  const [messages, setMessages] = useState<AkspenAiMessage[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setState({ kind: "guest" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    fetchAkspenAiHistory()
      .then((history) => {
        if (cancelled) return;
        setMessages(history.messages);
        setRemaining(history.remaining);
        setState({ kind: "ready" });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isInactive(err)) setState({ kind: "inactive" });
        else if (err instanceof ApiError && err.status === 401)
          setState({ kind: "guest" });
        else
          setState({
            kind: "error",
            message: "Riwayat Tanya AI belum bisa dimuat. Coba muat ulang halaman.",
          });
      });
    return () => {
      cancelled = true;
    };
    // user?.id saja: refresh profil akun yang sama tidak perlu
    // memuat ulang riwayat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id]);

  const scrollToBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useEffect(scrollToBottom, [messages, sending, state.kind]);

  // Keyboard HP membuka/menutup: jaga bubble terakhir tetap kelihatan.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => scrollToBottom();
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  async function onSend(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || sending) return;
    setSending(true);
    setSendError("");
    setDraft("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setMessages((prev) => [
      ...prev,
      { role: "user", content: message, createdAt: new Date().toISOString() },
    ]);
    try {
      const result = await sendAkspenAiChat(message);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: result.reply, createdAt: new Date().toISOString() },
      ]);
      if (result.remaining !== null) setRemaining(result.remaining);
    } catch (err) {
      // Pesan member tetap tampil; yang gagal cuma balasannya.
      if (isInactive(err)) {
        setState({ kind: "inactive" });
      } else if (err instanceof ApiError && err.status === 429) {
        setSendError(
          "Kuota Tanya AI hari ini sudah habis. Coba lagi besok, atau lanjut latihan pakai tools lain.",
        );
        setRemaining(0);
      } else {
        setSendError(
          err instanceof ApiError && err.message
            ? err.message
            : "Pesan gagal terkirim. Coba lagi sebentar.",
        );
      }
    } finally {
      setSending(false);
    }
  }

  const statusText =
    state.kind === "ready"
      ? sending
        ? "sedang mengetik…"
        : "online · pendamping belajar"
      : state.kind === "loading"
        ? "memuat…"
        : "pendamping belajar";

  return (
    <section
      id="tanya-ai"
      aria-labelledby="tanya-ai-title"
      className="flex h-dvh flex-col bg-[#e8eef6] dark:bg-[#0d151d]"
    >
      {/* Header chat ala WhatsApp: kembali, logo, nama, status. */}
      <header className="shrink-0 border-b border-ink/10 bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite/90">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-1 px-2 py-2 sm:px-4">
          <Link
            href="/tools"
            aria-label="Kembali ke Tools Belajar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink/75 transition hover:bg-ink/[0.05] dark:text-white/80 dark:hover:bg-white/[0.07]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </Link>
          <LogoMark className="h-10 w-10 shrink-0" />
          <div className="min-w-0 flex-1 leading-tight">
            <h1 id="tanya-ai-title" className="truncate text-[16px] font-bold text-ink dark:text-white">
              Tanya AI
            </h1>
            <p className="truncate text-[12px] font-medium text-ink/55 dark:text-white/55">
              {statusText}
            </p>
          </div>
          {remaining !== null && state.kind === "ready" ? (
            <span className="shrink-0 rounded-full bg-ice-soft px-2.5 py-1 text-[11px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {`Sisa ${remaining}`}
            </span>
          ) : null}
        </div>
      </header>

      {/* Area bubble: satu-satunya yang scroll. */}
      <div
        ref={listRef}
        aria-live="polite"
        aria-label="Percakapan Tanya AI"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-3 py-4 sm:px-4">
          {state.kind === "loading" ? (
            <p role="status" className="m-auto text-sm font-semibold text-ink/60 dark:text-white/60">
              Memuat Tanya AI…
            </p>
          ) : state.kind === "guest" ? (
            <div className="m-auto w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-lift dark:bg-graphite-surface">
              <LogoMark className="mx-auto h-16 w-16" />
              <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
                Masuk dulu buat tanya-tanya soal materi, dialog, POV, dan
                kebahasaan ke AI pendamping belajar AKSPEN RUSA.
              </p>
              <Link href="/login?next=/tools/tanya-ai" className="aks-btn-primary mt-5">
                Masuk
              </Link>
            </div>
          ) : state.kind === "inactive" ? (
            <div className="m-auto w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-lift dark:bg-graphite-surface" role="status">
              <p className="text-[15px] font-bold text-ink dark:text-white">
                Tanya AI belum aktif
              </p>
              <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
                Fitur ini sedang disiapkan admin. Sambil menunggu, materi
                dan tools latihan tetap bisa dipakai.
              </p>
              <Link href="/materi" className="aks-btn-secondary mt-5">
                Buka Materi
              </Link>
            </div>
          ) : state.kind === "error" ? (
            <p role="alert" className="m-auto max-w-sm text-center text-sm font-semibold text-danger">
              {state.message}
            </p>
          ) : messages.length === 0 && !sending ? (
            <div className="m-auto w-full max-w-md text-center">
              <LogoMark className="mx-auto h-20 w-20" />
              <p className="mt-3 text-[17px] font-bold text-ink dark:text-white">
                Halo, mau tanya apa?
              </p>
              <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-ink/60 dark:text-white/60">
                Tanya materi kepenulisan dan bahasa, atau ketuk contoh di bawah.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setDraft(s);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border border-ice/35 bg-white/85 px-3.5 py-2 text-[13px] font-semibold text-ice-deep shadow-sm transition hover:bg-white dark:border-ice/25 dark:bg-graphite-surface/90 dark:text-ice-bright"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-auto space-y-2">
              {messages.map((msg, i) => {
                const mine = msg.role === "user";
                const time = bubbleTime(msg.createdAt);
                return (
                  <div key={`${i}-${msg.createdAt ?? ""}`} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[85%] break-words px-3.5 py-2.5 text-[14.5px] leading-[1.55] shadow-sm sm:max-w-[72%] ${
                        mine
                          ? "rounded-2xl rounded-br-md bg-ice-calm text-white"
                          : "rounded-2xl rounded-bl-md bg-white text-ink/90 dark:bg-graphite-surface dark:text-white/90"
                      }`}
                    >
                      <span className="sr-only">{mine ? "Kamu: " : "AI: "}</span>
                      {mine ? (
                        <span className="whitespace-pre-line">{msg.content}</span>
                      ) : (
                        <CleanAiText text={msg.content} />
                      )}
                      {time ? (
                        <span
                          aria-hidden="true"
                          className={`float-right ml-2 mt-2 text-[10.5px] font-medium leading-none ${mine ? "text-white/70" : "text-ink/40 dark:text-white/40"}`}
                        >
                          {time}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {sending ? (
                <div className="flex justify-start" role="status" aria-label="AI sedang mengetik">
                  <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md bg-white px-4 py-3.5 shadow-sm dark:bg-graphite-surface">
                    {[0, 1, 2].map((d) => (
                      <span
                        key={d}
                        aria-hidden="true"
                        className="h-2 w-2 animate-bounce rounded-full bg-ink/35 dark:bg-white/40"
                        style={{ animationDelay: `${d * 0.15}s` }}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              {sendError ? (
                <p role="alert" className="mx-auto w-fit max-w-full break-words rounded-full bg-danger/10 px-3.5 py-1.5 text-center text-[12.5px] font-semibold text-danger">
                  {sendError}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Composer nempel bawah kayak WhatsApp. */}
      {state.kind === "ready" ? (
        <form
          onSubmit={onSend}
          className="shrink-0 pb-[calc(0.6rem+env(safe-area-inset-bottom))] pt-2"
        >
          <div className="mx-auto flex w-full max-w-3xl items-end gap-2 px-3 sm:px-4">
            <label htmlFor="tanya-ai-input" className="sr-only">
              Tulis pertanyaanmu
            </label>
            <textarea
              ref={inputRef}
              id="tanya-ai-input"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={1}
              maxLength={2000}
              placeholder="Tanya soal materi, dialog, POV…"
              className="max-h-32 min-h-[48px] min-w-0 flex-1 resize-none rounded-[24px] border border-ink/10 bg-white px-4 py-3 text-[15px] leading-6 text-ink shadow-sm outline-none transition placeholder:text-ink/40 focus:border-ice/60 focus:ring-2 focus:ring-ice/25 dark:border-white/10 dark:bg-graphite-surface dark:text-white dark:placeholder:text-white/40"
            />
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0}
              aria-label="Kirim pertanyaan"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ice-calm text-white shadow-lift transition enabled:hover:brightness-110 enabled:active:scale-95 disabled:opacity-40"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="ml-0.5 h-5 w-5">
                <path d="M3.4 20.4 21.8 12 3.4 3.6l2.9 6.9L16 12l-9.7 1.5-2.9 6.9Z" />
              </svg>
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

export function TextTools() {
  const [text, setText] = useState("");
  const stats = useMemo(() => textStats(text), [text]);
  const repeats = useMemo(() => repeatedWords(text), [text]);
  const adjacent = useMemo(() => adjacentRepeats(text), [text]);
  const hasText = stats.words > 0;

  const statItems: [string, string][] = [
    ["Kata", String(stats.words)],
    ["Kalimat", String(stats.sentences)],
    ["Paragraf", String(stats.paragraphs)],
    ["Karakter", String(stats.characters)],
    ["Rata-rata kata/kalimat", hasText ? String(stats.avgWordsPerSentence).replace(".", ",") : "0"],
    ["Estimasi baca", hasText ? `±${stats.readingMinutes} menit` : "—"],
  ];

  return (
    <section aria-labelledby="cek-teks-title">
      <SectionTitle id="cek-teks-title" sub="Hitung kata dan cek pengulangan di drafmu.">
        Hitung Kata &amp; Cek Kata Berulang
      </SectionTitle>
      <div className="aks-card aks-card-pad mt-4">
        <label htmlFor="cek-teks-input" className="aks-label">
          Teks latihan
        </label>
        <textarea
          id="cek-teks-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          placeholder="Tempel atau tulis drafmu di sini…"
          className="aks-input resize-y leading-7"
        />
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {statItems.map(([label, value]) => (
            <div
              key={label}
              className="rounded-xl bg-ink/[0.04] px-3 py-2.5 text-center dark:bg-white/[0.06]"
            >
              <dd className="text-lg font-extrabold tabular-nums text-ink dark:text-white">
                {value}
              </dd>
              <dt className="mt-0.5 text-[11px] font-semibold leading-tight text-ink/55 dark:text-white/55">
                {label}
              </dt>
            </div>
          ))}
        </dl>

        <div className="mt-5 border-t border-ink/10 pt-4 dark:border-white/10">
          <h4 className="text-sm font-bold text-ink dark:text-white">
            Kata berulang
          </h4>
          {!hasText ? (
            <p className="mt-1.5 text-sm leading-6 text-ink/60 dark:text-white/60">
              Kata bermakna yang muncul 3 kali atau lebih bakal
              ditandai di sini, biar gampang cari variasinya.
            </p>
          ) : repeats.length === 0 && adjacent.length === 0 ? (
            <p className="mt-1.5 text-sm leading-6 text-ink/70 dark:text-white/70">
              Aman. Tidak ada kata bermakna yang berulang 3 kali atau
              lebih, dan tidak ada kata dobel yang menempel.
            </p>
          ) : (
            <>
              {adjacent.length > 0 ? (
                <p className="mt-1.5 text-sm leading-6 text-danger">
                  {`Kata dobel menempel: ${adjacent
                    .map((r) => `“${r.word} ${r.word}”`)
                    .join(", ")}.`}
                </p>
              ) : null}
              {repeats.length > 0 ? (
                <ul className="mt-2.5 flex flex-wrap gap-2">
                  {repeats.map((r) => (
                    <li
                      key={r.word}
                      className="inline-flex items-center gap-1.5 rounded-full border border-ice/40 bg-ice-soft/70 px-3 py-1.5 text-sm font-semibold text-ice-deep dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright"
                    >
                      {r.word}
                      <span className="rounded-full bg-ice-calm px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                        {`${r.count}×`}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function PromptLatihan() {
  // Prompt awal tetap (bukan acak) supaya render server dan
  // klien sama; acak baru jalan saat tombol ditekan.
  const [prompt, setPrompt] = useState<PracticePrompt>(() =>
    randomPracticePrompt(null, () => 0),
  );
  return (
    <section aria-labelledby="prompt-latihan-title">
      <SectionTitle id="prompt-latihan-title" sub="Prompt pendek buat pemanasan menulis.">
        Prompt Latihan Acak
      </SectionTitle>
      <div className="aks-card aks-card-pad mt-4">
        <p className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-ice-soft px-3 py-1 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {prompt.tema}
          </span>
          <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {`Target: ${prompt.target}`}
          </span>
        </p>
        <p className="mt-3 max-w-3xl font-reader text-[19px] leading-relaxed text-ink dark:text-white">
          {prompt.prompt}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPrompt((prev) => randomPracticePrompt(prev))}
            className="aks-btn-primary"
          >
            Prompt Lain
          </button>
          <Link href="/misi" className="aks-btn-secondary">
            Lanjut ke Praktik Jalur Badge
          </Link>
        </div>
      </div>
    </section>
  );
}

export function ToolsBelajarClient() {
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Tools Belajar</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Tools Belajar
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Alat bantu belajar dan latihan menulis.
        </p>
      </header>
      <div className="mt-8 space-y-10 sm:mt-10 sm:space-y-12">
        <KbbiSection />
        <TesaurusSection />
        <KamusBahasaSection />
        <KosakataSastraSection />
        <GlossarySection />
        <EjaanSection />
        <TextTools />
        <AnalisisBabSection />
        <AnalisisDialogAiSection />
        <AnalisisNarasiSection />
        <NamaTokohSection />
        <PromptLatihanAi />
      </div>
    </div>
  );
}
