"use client";

// Flashcard SRS + catatan kosakata pribadi (Tools Bahasa
// Asing tahap 1). Data tersimpan di akun member di backend
// VPS utama (000121); jadwal ulasan SM-2 dihitung server.
// SaveToFlashcardButton dipakai ulang popup kamus/fonetik/
// konjugasi buat menyimpan kata sekali klik.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { ModalShell } from "@/components/ModalShell";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { queueGuestFlashcard } from "@/lib/toolShell";
import {
  clozeAnswer, clozePrompt, exportFlashcards, flashcardsToTsv,
  importFlashcards, parseFlashcardImportText, updateSrsSettings,
  type FlashcardDeck, type SrsDaily,
  createFlashcard,
  createVocabNote,
  deleteFlashcard,
  deleteVocabNote,
  fetchFlashcards,
  fetchVocabNotes,
  flashcardErrorMessage,
  reviewFlashcard,
  updateFlashcard,
  updateVocabNote,
  type Flashcard,
  type FlashcardInput,
  type ReviewGrade,
  type VocabNote,
} from "@/lib/flashcard";

export const FLASHCARD_LANGUAGES: [string, string][] = [
  ["en", "Inggris"], ["es", "Spanyol"], ["fr", "Prancis"],
  ["de", "Jerman"], ["ja", "Jepang"], ["ar", "Arab"],
  ["ko", "Korea"], ["zh", "Mandarin"], ["pt", "Portugis"],
  ["it", "Italia"], ["nl", "Belanda"], ["ru", "Rusia"],
  ["id", "Indonesia"],
];

export function flashcardLanguageName(code: string): string {
  return FLASHCARD_LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
}

/** Silang tutup popup (selain klik luar/Batal). */
function CloseX({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Tutup"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.1] dark:bg-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.14]"
    >
      ×
    </button>
  );
}

/* ---------------- Tombol simpan reusable ---------------- */

/** Simpan satu kata ke flashcard akun. Tamu diarahkan masuk;
 *  arti kosong (mis. kata di luar dataset) dibuka form kecil
 *  di modal supaya member mengisi artinya sendiri. */
export function SaveToFlashcardButton({
  language, word, meaning, example, source = "kamus",
}: {
  language: string;
  word: string;
  meaning: string;
  example?: string;
  source?: FlashcardInput["source"];
}) {
  const { user, loading } = useAuth();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [meaningDraft, setMeaningDraft] = useState(meaning);

  useEffect(() => {
    setState("idle");
    setMessage("");
    setMeaningDraft(meaning);
  }, [word, meaning, language]);

  async function save(finalMeaning: string) {
    if (!word.trim() || !finalMeaning.trim() || state === "saving") return;
    setState("saving");
    setMessage("");
    try {
      await createFlashcard({
        language, word: word.trim(),
        meaning: finalMeaning.trim(),
        example: example?.trim() || undefined,
        source,
      });
      setState("saved");
      setFormOpen(false);
      setMessage("Tersimpan ke flashcard. Jadwal ulasannya mulai hari ini.");
    } catch (err) {
      const msg = flashcardErrorMessage(err);
      // Sudah ada = anggap tersimpan, bukan error menakutkan.
      if (msg.includes("sudah ada")) {
        setState("saved");
        setFormOpen(false);
      } else {
        setState("error");
      }
      setMessage(msg);
    }
  }

  if (!loading && !user) {
    // Hasil tamu terbawa login: kata diantrekan di perangkat
    // ini, lalu otomatis masuk akun sesudah login.
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button type="button"
          className="aks-btn-secondary aks-btn-sm shrink-0"
          disabled={state === "saved" || !word.trim() || !meaning.trim()}
          onClick={() => {
            queueGuestFlashcard({
              language, word: word.trim(), meaning: meaning.trim(),
              example: example?.trim() || undefined,
              source, queuedAt: Date.now(),
            });
            setState("saved");
            setMessage("Diantrekan. Masuk buat menyimpannya ke akunmu.");
          }}>
          {state === "saved" ? "Diantrekan ✓" : "Simpan ke Flashcard"}
        </button>
        <Link
          href={`/login?next=${encodeURIComponent("/tools/flashcard-srs")}`}
          className="aks-btn-ghost aks-btn-sm shrink-0">
          Masuk
        </Link>
        {message ? (
          <span role="status"
            className="text-[13px] font-semibold text-ink/60 dark:text-white/60">
            {message}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="aks-btn-secondary aks-btn-sm shrink-0"
        disabled={loading || state === "saving" || state === "saved" || !word.trim()}
        onClick={() => {
          if (meaning.trim()) void save(meaning);
          else setFormOpen(true);
        }}
      >
        {state === "saved"
          ? "Tersimpan ✓"
          : state === "saving"
            ? "Menyimpan…"
            : "Simpan ke Flashcard"}
      </button>
      {message ? (
        <span
          role={state === "error" ? "alert" : "status"}
          className={`text-[13px] font-semibold ${state === "error" ? "text-danger" : "text-ink/60 dark:text-white/60"}`}
        >
          {message}
        </span>
      ) : null}
      {formOpen ? (
        <ModalShell
          label={`Simpan ${word} ke flashcard`}
          onClose={() => setFormOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-md"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-reader text-[22px] font-bold text-ink dark:text-white">
              Simpan ke Flashcard
            </h3>
            <CloseX onClose={() => setFormOpen(false)} />
          </div>
          <p className="mt-1.5 text-sm leading-6 text-ink/70 dark:text-white/70">
            Kata <strong>{word}</strong> ({flashcardLanguageName(language)})
            belum ada artinya di dataset. Isi artinya dalam Bahasa
            Indonesia, lalu simpan ke akunmu.
          </p>
          <label className="mt-3 block">
            <span className="aks-label mb-1.5">Arti (Bahasa Indonesia)</span>
            <input value={meaningDraft}
              onChange={(e) => setMeaningDraft(e.target.value)}
              maxLength={500}
              placeholder="Contoh: perpustakaan"
              className="aks-input mt-0 w-full"
              aria-label="Arti kata dalam Bahasa Indonesia" />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-primary flex-1"
              disabled={!meaningDraft.trim() || state === "saving"}
              onClick={() => void save(meaningDraft)}>
              {state === "saving" ? "Menyimpan…" : "Simpan"}
            </button>
            <button type="button" className="aks-btn-secondary flex-1"
              onClick={() => setFormOpen(false)}>
              Batal
            </button>
          </div>
        </ModalShell>
      ) : null}
    </span>
  );
}

/* ---------------- Halaman Flashcard SRS ---------------- */

function Title({ id, children, sub }: { id: string; children: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{children}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

type Tab = "ulasan" | "kartu" | "catatan";

const GRADE_BUTTONS: { grade: ReviewGrade; label: string; hint: string }[] = [
  { grade: 1, label: "Lupa", hint: "besok lagi" },
  { grade: 3, label: "Sulit", hint: "ingat susah payah" },
  { grade: 4, label: "Ingat", hint: "ingat dengan ragu" },
  { grade: 5, label: "Mudah", hint: "langsung ingat" },
];

function dueLabel(card: Flashcard): string {
  const due = new Date(card.dueAt).getTime();
  if (!Number.isFinite(due)) return "";
  const days = Math.round((due - Date.now()) / 86_400_000);
  if (days <= 0) return "jatuh tempo hari ini";
  if (days === 1) return "besok";
  return `${days} hari lagi`;
}

export function FlashcardSrsSection() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<Tab>("ulasan");
  const [dueCards, setDueCards] = useState<Flashcard[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [notes, setNotes] = useState<VocabNote[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [query, setQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [deckFilter, setDeckFilter] = useState("");
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [daily, setDaily] = useState<SrsDaily | null>(null);
  const [importText, setImportText] = useState("");
  const [newLimit, setNewLimit] = useState(20);
  const [reviewLimit, setReviewLimit] = useState(200);

  // Form kartu baru / edit.
  const [cardForm, setCardForm] = useState<{
    id: string | null; language: string; word: string;
    meaning: string; example: string; note: string;
    deck: string; cardType: "basic" | "cloze";
  } | null>(null);
  const [noteForm, setNoteForm] = useState<{
    id: string | null; language: string; title: string; body: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "card" | "note"; id: string; label: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [detailCard, setDetailCard] = useState<Flashcard | null>(null);
  const [detailNote, setDetailNote] = useState<VocabNote | null>(null);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const [due, all, noteList] = await Promise.all([
        fetchFlashcards({ due: true, limit: 100 }),
        fetchFlashcards({
          language: languageFilter || undefined,
          deck: deckFilter || undefined,
          q: query.trim() || undefined,
          limit: 200,
        }),
        fetchVocabNotes({ q: query.trim() || undefined }),
      ]);
      setDueCards(due.cards);
      setDueCount(due.dueCount);
      setTotal(due.total);
      setCards(all.cards);
      setDecks(due.decks);
      setDaily(due.daily);
      if (due.daily) {
        setNewLimit(due.daily.newLimit);
        setReviewLimit(due.daily.reviewLimit);
      }
      setNotes(noteList);
      setRevealed(false);
    } catch (err) {
      setError(flashcardErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user, languageFilter, deckFilter, query]);

  useEffect(() => {
    if (user) void reload();
    // Query/filter memicu muat ulang lewat tombol Cari supaya
    // tidak menembak server tiap ketikan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function grade(card: Flashcard, value: ReviewGrade) {
    if (reviewing) return;
    setReviewing(true);
    setError("");
    try {
      const updated = await reviewFlashcard(card.id, value);
      setDueCards((prev) => prev.filter((c) => c.id !== card.id));
      setDueCount((n) => Math.max(0, n - 1));
      setRevealed(false);
      setNotice(
        `“${card.word}” dijadwalkan lagi ${dueLabel(updated)} (jeda ${updated.intervalDays} hari).`,
      );
      setCards((prev) => prev.map((c) => (c.id === card.id ? updated : c)));
    } catch (err) {
      setError(flashcardErrorMessage(err));
    } finally {
      setReviewing(false);
    }
  }

  async function saveCard() {
    if (!cardForm || saving) return;
    setSaving(true);
    setError("");
    try {
      if (cardForm.id) {
        await updateFlashcard(cardForm.id, {
          language: cardForm.language, word: cardForm.word,
          meaning: cardForm.meaning, example: cardForm.example,
          note: cardForm.note, deck: cardForm.deck,
          card_type: cardForm.cardType,
        });
        setNotice("Kartu diperbarui.");
      } else {
        await createFlashcard({
          language: cardForm.language, word: cardForm.word,
          meaning: cardForm.meaning,
          example: cardForm.example || undefined,
          note: cardForm.note || undefined,
          source: "manual",
          deck: cardForm.deck || undefined,
          card_type: cardForm.cardType,
        });
        setNotice("Kartu baru tersimpan dan masuk antrean ulasan hari ini.");
      }
      setCardForm(null);
      await reload();
    } catch (err) {
      setError(flashcardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function saveNote() {
    if (!noteForm || saving) return;
    setSaving(true);
    setError("");
    try {
      if (noteForm.id) {
        await updateVocabNote(noteForm.id, {
          language: noteForm.language, title: noteForm.title,
          body: noteForm.body,
        });
        setNotice("Catatan diperbarui.");
      } else {
        await createVocabNote({
          language: noteForm.language, title: noteForm.title,
          body: noteForm.body,
        });
        setNotice("Catatan kosakata tersimpan di akunmu.");
      }
      setNoteForm(null);
      await reload();
    } catch (err) {
      setError(flashcardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    if (!confirmDelete || saving) return;
    setSaving(true);
    setError("");
    try {
      if (confirmDelete.kind === "card") {
        await deleteFlashcard(confirmDelete.id);
        setNotice("Kartu dihapus.");
      } else {
        await deleteVocabNote(confirmDelete.id);
        setNotice("Catatan dihapus.");
      }
      setConfirmDelete(null);
      await reload();
    } catch (err) {
      setError(flashcardErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!authLoading && !user) {
    return (
      <section aria-labelledby="flashcard-srs-title">
        <Title id="flashcard-srs-title" sub="Flashcard dan catatan kosakata tersimpan di akunmu, jadwal ulasannya diatur otomatis (SM-2) supaya.">
          Flashcard SRS &amp; Catatan Kosakata
        </Title>
        <div className="aks-card aks-card-pad mt-4">
          <p className="text-sm leading-6 text-ink/75 dark:text-white/75">
            Masuk dulu supaya kartu dan catatanmu tersimpan di akun dan
            tidak hilang saat ganti perangkat.
          </p>
          <Link
            href={`/login?next=${encodeURIComponent("/tools/flashcard-srs")}`}
            className="aks-btn-primary mt-4"
          >
            Masuk
          </Link>
        </div>
      </section>
    );
  }

  const current = dueCards[0] ?? null;

  return (
    <section aria-labelledby="flashcard-srs-title">
      <Title id="flashcard-srs-title" sub="Ulas kata yang jatuh tempo, kelola kartumu, dan simpan catatan kosakata pribadi.">
        Flashcard SRS &amp; Catatan Kosakata
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <p className="text-sm font-semibold text-ink/70 dark:text-white/70" aria-live="polite">
          {loading
            ? "Memuat kartu…"
            : `${dueCount} kartu jatuh tempo · ${total} kartu total · ${notes.length} catatan`}
        </p>
        {daily ? (
          <p className="mt-1 text-[13px] font-semibold text-ink/55 dark:text-white/55">
            Jatah hari ini: kartu baru {daily.newUsed}/{daily.newLimit}
            {" · "}ulasan {daily.reviewUsed}/{daily.reviewLimit}
            {daily.newRemaining === 0 && daily.reviewRemaining === 0
              ? " · jatah hari ini habis, lanjut besok"
              : ""}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-2 text-sm font-semibold text-ice-deep dark:text-ice-bright">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger">{error}</p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Bagian flashcard">
          {([
            ["ulasan", `Ulasan${dueCount ? ` (${dueCount})` : ""}`],
            ["kartu", "Kartu Saya"],
            ["catatan", "Catatan Kosakata"],
          ] as [Tab, string][]).map(([value, label]) => (
            <button key={value} type="button" role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={tab === value ? "aks-pill aks-pill-active" : "aks-pill"}>
              {label}
            </button>
          ))}
        </div>

        {tab === "ulasan" ? (
          <div className="mt-5">
            {current ? (
              <div className="rounded-2xl border border-ink/10 p-5 text-center dark:border-white/10">
                <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
                  {flashcardLanguageName(current.language)} · sisa antrean {dueCards.length}
                </p>
                <p className="mt-2 break-words font-reader text-[34px] font-bold leading-tight text-ink dark:text-white">
                  {current.cardType === "cloze"
                    ? clozePrompt(current.example || current.word)
                    : current.word}
                </p>
                <p className="mt-1 text-[12px] font-semibold text-ink/45 dark:text-white/45">
                  Deck {current.deck}
                  {current.cardType === "cloze" ? " · cloze" : ""}
                </p>
                {revealed ? (
                  <div className="mx-auto mt-3 max-w-md space-y-2 text-left">
                    <p className="text-center text-[17px] font-semibold leading-7 text-ink dark:text-white">
                      {current.cardType === "cloze"
                        ? clozeAnswer(current.example || current.word)
                        : current.meaning}
                    </p>
                    {current.example ? (
                      <p className="text-center font-reader italic leading-6 text-ink/65 dark:text-white/65">
                        “{current.example}”
                      </p>
                    ) : null}
                    {current.note ? (
                      <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
                        Catatan: {current.note}
                      </p>
                    ) : null}
                    <p className="text-center text-[13px] text-ink/50 dark:text-white/50">
                      Seberapa ingat kamu? Jadwal berikutnya diatur otomatis.
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {GRADE_BUTTONS.map((b) => (
                        <button key={b.grade} type="button"
                          disabled={reviewing}
                          onClick={() => void grade(current, b.grade)}
                          className="aks-btn-secondary flex-col !gap-0.5 px-2 py-2">
                          <span>{b.label}</span>
                          <span className="text-[11px] font-medium text-ink/50 dark:text-white/50">
                            {b.hint}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <button type="button" className="aks-btn-primary mt-4"
                    onClick={() => setRevealed(true)}>
                    Tampilkan Arti
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-ink/15 p-6 text-center dark:border-white/15">
                <p className="font-reader text-[20px] font-bold text-ink dark:text-white">
                  Antrean ulasan kosong
                </p>
                <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65">
                  {total === 0
                    ? "Belum ada kartu. Tambah kartu pertama, atau simpan kata dari Kamus Bahasa, Fonetik IPA, dan Konjugasi."
                    : "Semua kartu sudah diulas. Kartu berikutnya muncul sesuai jadwalnya."}
                </p>
                <button type="button" className="aks-btn-primary mt-4"
                  onClick={() => setCardForm({
                    id: null, language: "en", word: "", meaning: "",
                    example: "", note: "", deck: deckFilter || "Umum", cardType: "basic",
                  })}>
                  Tambah Kartu
                </button>
              </div>
            )}
          </div>
        ) : null}

        {tab !== "ulasan" ? (
          <div className="mt-5">
            <form
              onSubmit={(e) => { e.preventDefault(); void reload(); }}
              className="flex flex-wrap items-end gap-2"
            >
              <label className="min-w-[160px] flex-1">
                <span className="aks-label mb-1.5">Cari</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder={tab === "kartu" ? "Kata atau artinya…" : "Judul atau isi catatan…"}
                  className="aks-input mt-0 w-full"
                  aria-label="Cari kartu atau catatan" />
              </label>
              {tab === "kartu" ? (
                <label className="min-w-[140px]">
                  <span className="aks-label mb-1.5">Bahasa</span>
                  <select value={languageFilter}
                    onChange={(e) => setLanguageFilter(e.target.value)}
                    className="aks-input mt-0 min-h-[44px] w-full"
                    aria-label="Filter bahasa kartu">
                    <option value="">Semua bahasa</option>
                    {FLASHCARD_LANGUAGES.map(([code, name]) => (
                      <option key={code} value={code}>{name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              {tab === "kartu" && decks.length > 0 ? (
                <label className="min-w-[140px]">
                  <span className="aks-label mb-1.5">Deck</span>
                  <select value={deckFilter}
                    onChange={(e) => setDeckFilter(e.target.value)}
                    className="aks-input mt-0 min-h-[44px] w-full"
                    aria-label="Filter deck kartu">
                    <option value="">Semua deck</option>
                    {decks.map((d) => (
                      <option key={d.name} value={d.name}>
                        {d.name} ({d.total})
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button type="submit" className="aks-btn-secondary shrink-0">
                Cari
              </button>
              <button type="button" className="aks-btn-primary shrink-0"
                onClick={() => tab === "kartu"
                  ? setCardForm({
                      id: null, language: languageFilter || "en",
                      word: "", meaning: "", example: "", note: "",
                      deck: deckFilter || "Umum", cardType: "basic",
                    })
                  : setNoteForm({
                      id: null, language: "en", title: "", body: "",
                    })}>
                {tab === "kartu" ? "Tambah Kartu" : "Tambah Catatan"}
              </button>
            </form>

            {tab === "kartu" ? (
              <>
              <div className="mt-4 grid gap-3 rounded-2xl border border-ink/10 p-3 dark:border-white/10">
                <div className="flex flex-wrap items-end gap-2">
                  <label>
                    <span className="aks-label mb-1.5">Kartu baru/hari</span>
                    <input type="number" min={0} max={500} value={newLimit}
                      onChange={(e) => setNewLimit(Number(e.target.value))}
                      className="aks-input mt-0 w-28" aria-label="Batas kartu baru per hari" />
                  </label>
                  <label>
                    <span className="aks-label mb-1.5">Ulasan/hari</span>
                    <input type="number" min={0} max={2000} value={reviewLimit}
                      onChange={(e) => setReviewLimit(Number(e.target.value))}
                      className="aks-input mt-0 w-28" aria-label="Batas ulasan per hari" />
                  </label>
                  <button type="button" className="aks-btn-secondary"
                    onClick={() => void updateSrsSettings(newLimit, reviewLimit)
                      .then(() => { setNotice("Batas harian disimpan."); return reload(); })
                      .catch(() => setError("Batas harian gagal disimpan."))}>
                    Simpan Batas
                  </button>
                  <button type="button" className="aks-btn-secondary"
                    onClick={() => void exportFlashcards().then((cards) => {
                      const blob = new Blob([flashcardsToTsv(cards)],
                        { type: "text/tab-separated-values" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "flashcard-akspen.tsv";
                      a.click();
                      URL.revokeObjectURL(url);
                    })}>
                    Ekspor TSV
                  </button>
                </div>
                <label className="block">
                  <span className="aks-label mb-1.5">
                    Impor kartu (TSV kata-arti-contoh per baris, atau JSON)
                  </span>
                  <textarea value={importText} rows={3}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={"library\tperpustakaan\tThe library is quiet."}
                    className="aks-input mt-0 w-full resize-y"
                    aria-label="Impor kartu flashcard" />
                </label>
                <button type="button" className="aks-btn-secondary justify-self-start"
                  disabled={!importText.trim()}
                  onClick={() => {
                    const parsed = parseFlashcardImportText(
                      importText, languageFilter || "en",
                      deckFilter || "Umum");
                    if (parsed.length === 0) {
                      setError("Tidak ada kartu terbaca dari teks impor.");
                      return;
                    }
                    void importFlashcards(parsed.slice(0, 500))
                      .then((r) => {
                        setNotice(
                          `Impor selesai: ${r.imported} kartu masuk, ${r.skipped} duplikat dilewati, ${r.errors} baris tidak sah.`);
                        setImportText("");
                        return reload();
                      })
                      .catch(() => setError("Impor gagal. Coba lagi."));
                  }}>
                  Impor Kartu
                </button>
              </div>
              <ul className="mt-4 max-h-[560px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:divide-white/[0.07] dark:border-white/10">
                {cards.map((card) => (
                  <li key={card.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                        {card.word}
                      </span>
                      <span className="block truncate text-sm text-ink/60 dark:text-white/60">
                        {card.meaning}
                      </span>
                      <span className="block text-[12px] font-semibold text-ink/45 dark:text-white/45">
                        {flashcardLanguageName(card.language)} · deck {card.deck}
                        {card.cardType === "cloze" ? " · cloze" : ""} · {dueLabel(card)}
                        {card.lapses > 0 ? ` · lupa ${card.lapses}x` : ""}
                      </span>
                    </span>
                    <button type="button" className="aks-btn-ghost aks-btn-sm"
                      onClick={() => setDetailCard(card)}>
                      Detail
                    </button>
                    <button type="button" className="aks-btn-ghost aks-btn-sm"
                      onClick={() => setCardForm({
                        id: card.id, language: card.language,
                        word: card.word, meaning: card.meaning,
                        example: card.example, note: card.note,
                        deck: card.deck, cardType: card.cardType,
                      })}>
                      Ubah
                    </button>
                    <button type="button" className="aks-btn-danger aks-btn-sm"
                      onClick={() => setConfirmDelete({
                        kind: "card", id: card.id, label: card.word,
                      })}>
                      Hapus
                    </button>
                  </li>
                ))}
                {cards.length === 0 && !loading ? (
                  <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60">
                    Tidak ada kartu yang cocok.
                  </li>
                ) : null}
              </ul>
              </>
            ) : (
              <ul className="mt-4 max-h-[560px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:divide-white/[0.07] dark:border-white/10">
                {notes.map((note) => (
                  <li key={note.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                        {note.title}
                      </span>
                      {note.body ? (
                        <span className="block truncate text-sm text-ink/60 dark:text-white/60">
                          {note.body}
                        </span>
                      ) : null}
                      <span className="block text-[12px] font-semibold text-ink/45 dark:text-white/45">
                        {flashcardLanguageName(note.language)}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <button type="button" className="aks-btn-ghost aks-btn-sm"
                        onClick={() => setDetailNote(note)}>
                        Detail
                      </button>
                      <button type="button" className="aks-btn-ghost aks-btn-sm"
                        onClick={() => setNoteForm({
                          id: note.id, language: note.language,
                          title: note.title, body: note.body,
                        })}>
                        Ubah
                      </button>
                      <button type="button" className="aks-btn-danger aks-btn-sm"
                        onClick={() => setConfirmDelete({
                          kind: "note", id: note.id, label: note.title,
                        })}>
                        Hapus
                      </button>
                    </span>
                  </li>
                ))}
                {notes.length === 0 && !loading ? (
                  <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60">
                    Belum ada catatan kosakata. Catat pola, frasa, atau
                    pengecualian yang sering kamu lupa.
                  </li>
                ) : null}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      {/* Detail kartu/catatan: popup tengah; daftar + sesi ulasan
          tetap di halaman. Ubah/Hapus tetap bisa dari popup. */}
      {detailCard ? (
        <DictionaryPopup
          eyebrow={`Flashcard · ${flashcardLanguageName(detailCard.language)} · deck ${detailCard.deck}`}
          title={detailCard.word}
          onClose={() => setDetailCard(null)}
        >
          <p className="text-[17px] font-semibold leading-7 text-ink dark:text-white">
            {detailCard.meaning}
          </p>
          {detailCard.example ? (
            <p className="mt-2 font-reader italic leading-6 text-ink/65 dark:text-white/65">
              {`“${detailCard.example}”`}
            </p>
          ) : null}
          {detailCard.note ? (
            <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
              {`Catatan: ${detailCard.note}`}
            </p>
          ) : null}
          <p className="mt-3 text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {`${detailCard.cardType === "cloze" ? "Cloze · " : ""}${dueLabel(detailCard)}${detailCard.lapses > 0 ? ` · lupa ${detailCard.lapses}x` : ""}`}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-secondary aks-btn-sm"
              onClick={() => {
                setCardForm({
                  id: detailCard.id, language: detailCard.language,
                  word: detailCard.word, meaning: detailCard.meaning,
                  example: detailCard.example, note: detailCard.note,
                  deck: detailCard.deck, cardType: detailCard.cardType,
                });
                setDetailCard(null);
              }}>
              Ubah
            </button>
            <button type="button" className="aks-btn-danger aks-btn-sm"
              onClick={() => {
                setConfirmDelete({ kind: "card", id: detailCard.id, label: detailCard.word });
                setDetailCard(null);
              }}>
              Hapus
            </button>
          </div>
        </DictionaryPopup>
      ) : null}

      {detailNote ? (
        <DictionaryPopup
          eyebrow={`Catatan Kosakata · ${flashcardLanguageName(detailNote.language)}`}
          title={detailNote.title}
          onClose={() => setDetailNote(null)}
        >
          {detailNote.body ? (
            <p className="whitespace-pre-wrap break-words text-sm leading-7 text-ink/85 dark:text-white/85">
              {detailNote.body}
            </p>
          ) : (
            <p className="text-sm leading-6 text-ink/60 dark:text-white/60">
              Catatan ini belum ada isinya.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-secondary aks-btn-sm"
              onClick={() => {
                setNoteForm({
                  id: detailNote.id, language: detailNote.language,
                  title: detailNote.title, body: detailNote.body,
                });
                setDetailNote(null);
              }}>
              Ubah
            </button>
            <button type="button" className="aks-btn-danger aks-btn-sm"
              onClick={() => {
                setConfirmDelete({ kind: "note", id: detailNote.id, label: detailNote.title });
                setDetailNote(null);
              }}>
              Hapus
            </button>
          </div>
        </DictionaryPopup>
      ) : null}

      {cardForm ? (
        <ModalShell
          label={cardForm.id ? "Ubah kartu" : "Tambah kartu"}
          onClose={() => setCardForm(null)}
          closeOnBack
          frosted
          panelClassName="max-w-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-reader text-[22px] font-bold text-ink dark:text-white">
              {cardForm.id ? "Ubah Kartu" : "Tambah Kartu"}
            </h3>
            <CloseX onClose={() => setCardForm(null)} />
          </div>
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="aks-label mb-1.5">Bahasa kata</span>
              <select value={cardForm.language}
                onChange={(e) => setCardForm({ ...cardForm, language: e.target.value })}
                className="aks-input mt-0 min-h-[44px] w-full"
                aria-label="Bahasa kata kartu">
                {FLASHCARD_LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="aks-label mb-1.5">Kata</span>
              <input value={cardForm.word} maxLength={120}
                onChange={(e) => setCardForm({ ...cardForm, word: e.target.value })}
                className="aks-input mt-0 w-full" aria-label="Kata kartu" />
            </label>
            <label className="block">
              <span className="aks-label mb-1.5">Arti (Bahasa Indonesia)</span>
              <input value={cardForm.meaning} maxLength={500}
                onChange={(e) => setCardForm({ ...cardForm, meaning: e.target.value })}
                className="aks-input mt-0 w-full" aria-label="Arti kartu" />
            </label>
            <label className="block">
              <span className="aks-label mb-1.5">Contoh kalimat (boleh kosong)</span>
              <input value={cardForm.example} maxLength={500}
                onChange={(e) => setCardForm({ ...cardForm, example: e.target.value })}
                className="aks-input mt-0 w-full" aria-label="Contoh kalimat kartu" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label mb-1.5">Deck</span>
                <input value={cardForm.deck} maxLength={80}
                  onChange={(e) => setCardForm({ ...cardForm, deck: e.target.value })}
                  placeholder="Umum"
                  className="aks-input mt-0 w-full" aria-label="Deck kartu" />
              </label>
              <label className="block">
                <span className="aks-label mb-1.5">Tipe kartu</span>
                <select value={cardForm.cardType}
                  onChange={(e) => setCardForm({
                    ...cardForm,
                    cardType: e.target.value as "basic" | "cloze",
                  })}
                  className="aks-input mt-0 min-h-[44px] w-full"
                  aria-label="Tipe kartu">
                  <option value="basic">Biasa</option>
                  <option value="cloze">Cloze (isian rumpang)</option>
                </select>
              </label>
            </div>
            {cardForm.cardType === "cloze" ? (
              <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Tandai bagian rumpang di contoh kalimat dengan
                kurung kurawal ganda, contoh: Ibu pergi ke {"{{pasar}}"}.
              </p>
            ) : null}
            <label className="block">
              <span className="aks-label mb-1.5">Catatan pribadi (boleh kosong)</span>
              <textarea value={cardForm.note} maxLength={1000} rows={2}
                onChange={(e) => setCardForm({ ...cardForm, note: e.target.value })}
                className="aks-input mt-0 w-full resize-y"
                aria-label="Catatan pribadi kartu" />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-primary flex-1"
              disabled={saving || !cardForm.word.trim() || !cardForm.meaning.trim()}
              onClick={() => void saveCard()}>
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
            <button type="button" className="aks-btn-secondary flex-1"
              onClick={() => setCardForm(null)}>
              Batal
            </button>
          </div>
        </ModalShell>
      ) : null}

      {noteForm ? (
        <ModalShell
          label={noteForm.id ? "Ubah catatan kosakata" : "Tambah catatan kosakata"}
          onClose={() => setNoteForm(null)}
          closeOnBack
          frosted
          panelClassName="max-w-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-reader text-[22px] font-bold text-ink dark:text-white">
              {noteForm.id ? "Ubah Catatan" : "Tambah Catatan Kosakata"}
            </h3>
            <CloseX onClose={() => setNoteForm(null)} />
          </div>
          <div className="mt-3 space-y-3">
            <label className="block">
              <span className="aks-label mb-1.5">Bahasa</span>
              <select value={noteForm.language}
                onChange={(e) => setNoteForm({ ...noteForm, language: e.target.value })}
                className="aks-input mt-0 min-h-[44px] w-full"
                aria-label="Bahasa catatan">
                {FLASHCARD_LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="aks-label mb-1.5">Judul</span>
              <input value={noteForm.title} maxLength={160}
                onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
                placeholder="Contoh: Kata kerja Spanyol -ar"
                className="aks-input mt-0 w-full" aria-label="Judul catatan" />
            </label>
            <label className="block">
              <span className="aks-label mb-1.5">Isi catatan</span>
              <textarea value={noteForm.body} maxLength={5000} rows={6}
                onChange={(e) => setNoteForm({ ...noteForm, body: e.target.value })}
                placeholder="Tulis pola, frasa, atau pengecualian yang mau kamu ingat…"
                className="aks-input mt-0 w-full resize-y leading-7"
                aria-label="Isi catatan" />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-primary flex-1"
              disabled={saving || !noteForm.title.trim()}
              onClick={() => void saveNote()}>
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
            <button type="button" className="aks-btn-secondary flex-1"
              onClick={() => setNoteForm(null)}>
              Batal
            </button>
          </div>
        </ModalShell>
      ) : null}

      {confirmDelete ? (
        <ModalShell
          label={`Hapus ${confirmDelete.label}`}
          onClose={() => setConfirmDelete(null)}
          closeOnBack
          frosted
          layer="confirm"
          panelClassName="max-w-md"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-reader text-[22px] font-bold text-ink dark:text-white">
              Hapus {confirmDelete.kind === "card" ? "Kartu" : "Catatan"}?
            </h3>
            <CloseX onClose={() => setConfirmDelete(null)} />
          </div>
          <p className="mt-1.5 text-sm leading-6 text-ink/70 dark:text-white/70">
            “{confirmDelete.label}” akan dihapus dari akunmu dan tidak
            bisa dikembalikan.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="aks-btn-danger flex-1"
              disabled={saving} onClick={() => void doDelete()}>
              {saving ? "Menghapus…" : "Ya, Hapus"}
            </button>
            <button type="button" className="aks-btn-secondary flex-1"
              onClick={() => setConfirmDelete(null)}>
              Batal
            </button>
          </div>
        </ModalShell>
      ) : null}
    </section>
  );
}
