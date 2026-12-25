"use client";

// Name generator panel for Tokoh creation: pick origin/gender/genre,
// generate, copy, or insert straight as a Tokoh via callback.

import { useState } from "react";
import {
  generateNames,
  NAME_ERAS,
  NAME_ERA_LABELS,
  NAME_GENDERS,
  NAME_GENRES,
  NAME_ORIGINS,
  NAME_ORIGIN_LABELS,
  type GeneratedName,
  type NameEra,
  type NameGender,
  type NameGenre,
  type NameOrigin,
} from "@/lib/nameGenerator";
import { useStudio2Text } from "./StudioEmptyState";

export interface NameGeneratorPanelProps {
  /** Insert-as-Tokoh: parent creates the bible entry. Button hidden when absent. */
  onInsertCharacter?: (name: GeneratedName) => void;
  /** Existing Tokoh names to avoid generating again. */
  excludeNames?: string[];
  initialOrigin?: NameOrigin;
  initialGender?: NameGender;
  initialGenre?: NameGenre;
  count?: number;
  className?: string;
}

const selectClass = "aks-input";

export function NameGeneratorPanel({
  onInsertCharacter,
  excludeNames,
  initialOrigin = "indonesian",
  initialGender = "neutral",
  initialGenre = "modern",
  count = 8,
  className = "",
}: NameGeneratorPanelProps) {
  const s2 = useStudio2Text();
  const [origin, setOrigin] = useState<NameOrigin>(initialOrigin);
  const [gender, setGender] = useState<NameGender>(initialGender);
  const [genre, setGenre] = useState<NameGenre>(initialGenre);
  const [era, setEra] = useState<NameEra>("modern");
  const [names, setNames] = useState<GeneratedName[]>(() =>
    generateNames({ count, origin: initialOrigin, gender: initialGender, genre: initialGenre, era: "modern", exclude: excludeNames }),
  );
  const [copied, setCopied] = useState<string | null>(null);

  const regenerate = (o: NameOrigin, g: NameGender, gr: NameGenre, e: NameEra = era) => {
    setNames(generateNames({ count, origin: o, gender: g, genre: gr, era: e, exclude: excludeNames }));
    setCopied(null);
  };

  const copy = async (name: GeneratedName) => {
    try {
      await navigator.clipboard.writeText(name.full);
      setCopied(name.full);
    } catch {
      setCopied(null);
    }
  };

  const originLabel = (o: NameOrigin) => NAME_ORIGIN_LABELS[o] ?? o;
  const genderLabel = (g: NameGender) =>
    g === "male"
      ? s2("nameGenMale", "Laki-laki", "Male")
      : g === "female"
        ? s2("nameGenFemale", "Perempuan", "Female")
        : s2("nameGenNeutral", "Netral", "Neutral");
  const genreLabel = (g: NameGenre) =>
    g === "modern"
      ? s2("nameGenModern", "Modern", "Modern")
      : g === "fantasy"
        ? s2("nameGenFantasy", "Fantasi", "Fantasy")
        : g === "romance"
          ? s2("nameGenRomance", "Romansa", "Romance")
          : s2("nameGenMystery", "Misteri", "Mystery");

  // Layout note: this panel lives in the editor's 380px drawer, so it
  // must lay out for the CONTAINER, not the viewport — sm:/md:
  // breakpoints fire on desktop width and crush the panel into 2-3
  // columns (truncated selects, buttons overlapping the names).
  // Single column, editorial list rows, actions wrap under the name
  // instead of covering it. The drawer header already carries the
  // title, so the panel does not repeat it.
  return (
    <section className={className} aria-label={s2("nameGenTitle", "Generator Nama Tokoh", "Character Name Generator")}>
      <button
        type="button"
        className="aks-btn-primary w-full"
        onClick={() => regenerate(origin, gender, genre)}
      >
        {s2("nameGenGenerate", "Buat Nama", "Generate")}
      </button>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="col-span-2 block min-w-0">
          <span className="aks-label">{s2("nameGenOrigin", "Negara", "Country")}</span>
          <select
            className={selectClass}
            value={origin}
            onChange={(e) => {
              const v = e.target.value as NameOrigin;
              setOrigin(v);
              regenerate(v, gender, genre);
            }}
          >
            {NAME_ORIGINS.map((o) => (
              <option key={o} value={o}>{originLabel(o)}</option>
            ))}
          </select>
        </label>
        <label className="block min-w-0">
          <span className="aks-label">{s2("nameGenGender", "Gender", "Gender")}</span>
          <select
            className={selectClass}
            value={gender}
            onChange={(e) => {
              const v = e.target.value as NameGender;
              setGender(v);
              regenerate(origin, v, genre);
            }}
          >
            {NAME_GENDERS.map((g) => (
              <option key={g} value={g}>{genderLabel(g)}</option>
            ))}
          </select>
        </label>
        <label className="block min-w-0">
          <span className="aks-label">{s2("nameGenGenre", "Rasa genre", "Genre flavor")}</span>
          <select
            className={selectClass}
            value={genre}
            onChange={(e) => {
              const v = e.target.value as NameGenre;
              setGenre(v);
              regenerate(origin, gender, v);
            }}
          >
            {NAME_GENRES.map((g) => (
              <option key={g} value={g}>{genreLabel(g)}</option>
            ))}
          </select>
        </label>
        <label className="col-span-2 block min-w-0">
          <span className="aks-label">Era</span>
          <select
            className={selectClass}
            value={era}
            onChange={(e) => {
              const v = e.target.value as NameEra;
              setEra(v);
              regenerate(origin, gender, genre, v);
            }}
          >
            {NAME_ERAS.map((e) => (
              <option key={e} value={e}>{NAME_ERA_LABELS[e]}</option>
            ))}
          </select>
        </label>
      </div>
      <ul className="mt-2 divide-y divide-ink/[0.08] dark:divide-white/10">
        {names.map((name) => (
          <li key={name.full} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
            <p className="min-w-0 flex-1 break-words font-reader text-[17px] font-semibold leading-snug text-ink dark:text-white">
              {name.full}
            </p>
            <div className="flex shrink-0 flex-wrap gap-1">
              <button
                type="button"
                className="aks-btn-ghost aks-btn-sm whitespace-nowrap"
                onClick={() => void copy(name)}
              >
                {copied === name.full
                  ? s2("nameGenCopied", "Tersalin", "Copied")
                  : s2("nameGenCopy", "Salin", "Copy")}
              </button>
              {onInsertCharacter && (
                <button
                  type="button"
                  className="aks-btn-secondary aks-btn-sm whitespace-nowrap"
                  onClick={() => onInsertCharacter(name)}
                >
                  {s2("nameGenInsert", "Jadikan Tokoh", "Add as Character")}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
