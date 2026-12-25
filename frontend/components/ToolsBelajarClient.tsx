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
  type ReactNode,
} from "react";
import {
  fetchAkspenAiHistory,
  sendAkspenAiChat,
  type AkspenAiMessage,
} from "@/lib/akspenAi";
import { ApiError } from "@/lib/api";
import { AiResultPopup, CleanAiText } from "@/components/AiResultCard";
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

export function TanyaAi() {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<AiState>({ kind: "loading" });
  const [messages, setMessages] = useState<AkspenAiMessage[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [popupReply, setPopupReply] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  async function onSend(e: FormEvent) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || sending) return;
    setSending(true);
    setSendError("");
    setDraft("");
    setMessages((prev) => [
      ...prev,
      { role: "user", content: message, createdAt: null },
    ]);
    try {
      const result = await sendAkspenAiChat(message);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: result.reply, createdAt: null },
      ]);
      setPopupReply(result.reply);
      if (result.remaining !== null) setRemaining(result.remaining);
    } catch (err) {
      // Pesan member tetap tampil; yang gagal cuma balasannya.
      if (isInactive(err)) {
        setState({ kind: "inactive" });
      } else if (err instanceof ApiError && err.status === 429) {
        setSendError(
          "Kuota Tanya AI hari ini sudah habis. Coba lagi besok, atau lanjut latihan pakai tools di bawah.",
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

  let body: ReactNode;
  if (state.kind === "loading") {
    body = (
      <p role="status" className="py-10 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
        Memuat Tanya AI…
      </p>
    );
  } else if (state.kind === "guest") {
    body = (
      <div className="py-8 text-center">
        <p className="mx-auto max-w-md text-sm leading-6 text-ink/70 dark:text-white/70">
          Masuk dulu buat tanya-tanya soal materi, dialog, POV, dan
          kebahasaan ke AI pendamping belajar AKSPEN RUSA.
        </p>
        <Link href="/login?next=/tools/tanya-ai" className="aks-btn-primary mt-5">
          Masuk
        </Link>
      </div>
    );
  } else if (state.kind === "inactive") {
    body = (
      <div className="py-8 text-center" role="status">
        <p className="text-[15px] font-bold text-ink dark:text-white">
          Tanya AI belum aktif
        </p>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65">
          Fitur ini sedang disiapkan admin. Sambil menunggu, materi
          dan tools latihan di bawah tetap bisa dipakai.
        </p>
        <Link href="/materi" className="aks-btn-secondary mt-5">
          Buka Materi
        </Link>
      </div>
    );
  } else if (state.kind === "error") {
    body = (
      <p role="alert" className="py-8 text-center text-sm font-semibold text-danger">
        {state.message}
      </p>
    );
  } else {
    body = (
      <>
        <div
          ref={listRef}
          aria-live="polite"
          aria-label="Percakapan Tanya AI"
          className="max-h-[480px] space-y-3 overflow-y-auto pr-1"
        >
          {messages.length === 0 ? (
            <p className="py-6 text-center text-sm leading-6 text-ink/60 dark:text-white/60">
              Belum ada percakapan. Contoh tanya: “Bedanya dialog tag
              dan dialog aksi apa?” atau “Kasih contoh POV ruangan
              yang kuat.”
            </p>
          ) : (
            messages.map((msg, i) => (
              <div
                key={`${i}-${msg.createdAt ?? ""}`}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] break-words rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[75%] ${
                    msg.role === "user"
                      ? "rounded-br-md bg-ice-calm text-white"
                      : "rounded-bl-md bg-ink/[0.05] text-ink/90 dark:bg-white/[0.07] dark:text-white/90"
                  }`}
                >
                  <span className="sr-only">
                    {msg.role === "user" ? "Kamu: " : "AI: "}
                  </span>
                  {msg.role === "assistant" ? (
                    <button type="button" className="block w-full text-left"
                      aria-label="Lihat jawaban AI sebagai popup"
                      onClick={() => setPopupReply(msg.content)}>
                      <CleanAiText text={msg.content} />
                    </button>
                  ) : <span className="whitespace-pre-line">{msg.content}</span>}
                </div>
              </div>
            ))
          )}
          {sending ? (
            <p role="status" className="text-sm font-semibold text-ink/55 dark:text-white/55">
              AI sedang mikir…
            </p>
          ) : null}
        </div>
        {sendError ? (
          <p role="alert" className="mt-3 break-words text-sm font-semibold text-danger">
            {sendError}
          </p>
        ) : null}
        {popupReply ? (
          <AiResultPopup eyebrow="Tanya AI" title="Jawaban AI"
            note={remaining !== null ? `Sisa kuota tanya: ${remaining}` : undefined}
            onClose={() => setPopupReply("")}>
            <div className="rounded-[20px] border border-ice/25 bg-white/60 px-4 py-3.5 text-sm leading-6 text-ink/90 dark:border-ice/20 dark:bg-black/20 dark:text-white/90">
              <CleanAiText text={popupReply} />
            </div>
          </AiResultPopup>
        ) : null}
        <form onSubmit={onSend} className="mt-4 flex items-end gap-2">
          <label htmlFor="tanya-ai-input" className="sr-only">
            Tulis pertanyaanmu
          </label>
          <textarea
            id="tanya-ai-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            maxLength={2000}
            placeholder="Tanya soal materi, dialog, POV, kebahasaan…"
            className="aks-input mt-0 min-h-[52px] min-w-0 flex-1 resize-y"
          />
          <button
            type="submit"
            disabled={sending || draft.trim().length === 0}
            className="aks-btn-primary shrink-0"
          >
            {sending ? "Mengirim…" : "Kirim"}
          </button>
        </form>
        {remaining !== null ? (
          <p className="mt-2.5 text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {`Sisa kuota tanya: ${remaining}`}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <section id="tanya-ai" aria-labelledby="tanya-ai-title" className="scroll-mt-24">
      <SectionTitle id="tanya-ai-title" sub="Tanya materi kepenulisan dan bahasa.">
        Tanya AI
      </SectionTitle>
      <div className="aks-card aks-card-pad mt-4">{body}</div>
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
        <TanyaAi />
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
