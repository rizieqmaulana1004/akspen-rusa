"use client";

// Public editor/translator profile editor (000032): headline,
// specialties, languages, rate note, availability, turnaround, and
// up to three before/after samples. Shown on the public user profile.
//
// Audit Area C: form hanya render sesudah load berhasil — load
// gagal menampilkan error + coba lagi, bukan form kosong yang
// simpan-nya menimpa profil server. Semua sampel (maks 3)
// diedit, tidak ada yang dibuang diam-diam.

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  fetchMyWorkerProfile,
  saveWorkerProfile,
  type WorkerProfile,
} from "@/lib/marketplace";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, ghostButtonClass } from "./MarketplaceUi";
import { TalentPackagesEditor } from "./TalentPackagesEditor";
import { useConfirm } from "./ConfirmDialog";

type Sample = { title: string; before: string; after: string };
const emptySample = (): Sample => ({ title: "", before: "", after: "" });

export function WorkerProfileForm({
  capability,
  onSaved,
}: {
  capability: "editor" | "translator";
  onSaved?: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [form, setForm] = useState<Omit<WorkerProfile, "capability">>({
    headline: "",
    specialties: "",
    languages: "",
    rateNote: "",
    acceptingJobs: true,
    turnaroundDays: null,
    samples: [],
    packages: [],
    availableFrom: null,
    weeklyHours: null,
  });
  const [samples, setSamples] = useState<Sample[]>([emptySample()]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [existed, setExisted] = useState(false);
  const [emptyError, setEmptyError] = useState(false);
  const dirtyRef = useRef(false);
  const markDirty = () => {
    dirtyRef.current = true;
    setSaved(false);
  };

  const load = useCallback(async () => {
    setLoadState("loading");
    try {
      const profile = await fetchMyWorkerProfile(capability);
      // Ketikan yang sudah ada tidak ditimpa hasil fetch susulan.
      if (!dirtyRef.current) {
        setExisted(profile !== null);
        if (profile) {
          setForm(profile);
          setSamples(
            profile.samples.length > 0
              ? profile.samples.map((s) => ({ ...s }))
              : [emptySample()],
          );
        }
      }
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, [capability]);

  useEffect(() => {
    dirtyRef.current = false;
    void load();
  }, [load]);

  async function onSave() {
    const keptSamples = samples.filter(
      (s) => s.title.trim() || s.before.trim() || s.after.trim(),
    );
    const hasContent =
      form.headline.trim().length > 0 &&
      (form.specialties.trim().length > 0 ||
        form.languages.trim().length > 0 ||
        keptSamples.some((s) => s.before.trim() || s.after.trim()) ||
        form.packages.length > 0);
    if (!existed && !hasContent) {
      setEmptyError(true);
      setSaved(false);
      return;
    }
    setEmptyError(false);
    setBusy(true);
    setSaved(false);
    setSaveError(false);
    try {
      await saveWorkerProfile(capability, { ...form, samples: keptSamples });
      setExisted(true);
      dirtyRef.current = false;
      setSaved(true);
      onSaved?.();
    } catch {
      setSaveError(true);
    } finally {
      setBusy(false);
    }
  }

  if (loadState === "loading") {
    return <div aria-busy="true" className="aks-skeleton mt-4 h-40" />;
  }
  if (loadState === "error") {
    return (
      <div
        role="alert"
        className="mt-3 border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright"
      >
        <p>
          {L(
            "Profilmu gagal dimuat, jadi form ini belum bisa ditampilkan. Menyimpan form kosong bisa menimpa profil yang sudah ada.",
            "Your profile failed to load, so this form cannot be shown yet. Saving an empty form could overwrite your existing profile.",
          )}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="aks-btn-secondary mt-3"
        >
          {t.retry}
        </button>
      </div>
    );
  }

  const field = (
    label: string,
    key: "headline" | "specialties" | "languages" | "rateNote",
  ) => (
    <div>
      <label htmlFor={`wp-${capability}-${key}`} className={labelClass}>
        {label}
      </label>
      <input
        id={`wp-${capability}-${key}`}
        value={form[key]}
        onChange={(e) => {
          markDirty();
          setForm({ ...form, [key]: e.target.value });
        }}
        className={inputClass}
      />
    </div>
  );

  const setSample = (index: number, patch: Partial<Sample>) => {
    markDirty();
    setSamples((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );
  };

  return (
    <div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {field(L("Judul Profil", "Headline"), "headline")}
        {field(L("Spesialisasi", "Specialties"), "specialties")}
        {field(
          capability === "translator"
            ? L("Pasangan bahasa", "Language pairs")
            : L("Bahasa", "Languages"),
          "languages",
        )}
        {field(L("Catatan tarif", "Rate note"), "rateNote")}
        <div>
          <label htmlFor={`wp-${capability}-turnaround`} className={labelClass}>
            {L("Estimasi pengerjaan (hari)", "Turnaround (days)")}
          </label>
          <input
            id={`wp-${capability}-turnaround`}
            type="number"
            min={1}
            max={365}
            value={form.turnaroundDays ?? ""}
            onChange={(e) => {
              markDirty();
              setForm({
                ...form,
                turnaroundDays: e.target.value ? Number(e.target.value) : null,
              });
            }}
            className={inputClass}
          />
        </div>
        <label className="flex min-h-[44px] items-center gap-3 font-semibold text-ink/80 dark:text-white/80">
          <input
            type="checkbox"
            checked={form.acceptingJobs}
            onChange={(e) => {
              markDirty();
              setForm({ ...form, acceptingJobs: e.target.checked });
            }}
            className="h-5 w-5 accent-[#0369a1]"
          />
          {L("Sedang menerima pekerjaan", "Accepting jobs")}
        </label>
      </div>

      {samples.map((sample, index) => (
        <fieldset
          key={index}
          className="mt-5 border-t aks-divider pt-4"
        >
          <legend className="aks-h3 pr-2">
            {L(`Contoh ${index + 1}`, `Sample ${index + 1}`)}
          </legend>
          <div className="mt-2">
            <label
              htmlFor={`wp-${capability}-sample-${index}-title`}
              className={labelClass}
            >
              {L("Judul contoh", "Sample title")}
            </label>
            <input
              id={`wp-${capability}-sample-${index}-title`}
              value={sample.title}
              onChange={(e) => setSample(index, { title: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`wp-${capability}-sample-${index}-before`}
                className={labelClass}
              >
                {capability === "translator"
                  ? L("Contoh: teks sumber", "Sample: source text")
                  : L("Contoh: sebelum edit", "Sample: before edit")}
              </label>
              <textarea
                id={`wp-${capability}-sample-${index}-before`}
                value={sample.before}
                onChange={(e) => setSample(index, { before: e.target.value })}
                rows={4}
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor={`wp-${capability}-sample-${index}-after`}
                className={labelClass}
              >
                {capability === "translator"
                  ? L("Contoh: hasil terjemahan", "Sample: translation")
                  : L("Contoh: sesudah edit", "Sample: after edit")}
              </label>
              <textarea
                id={`wp-${capability}-sample-${index}-after`}
                value={sample.after}
                onChange={(e) => setSample(index, { after: e.target.value })}
                rows={4}
                className={inputClass}
              />
            </div>
          </div>
          {samples.length > 1 && (
            <button
              type="button"
              className={`${ghostButtonClass} mt-3`}
              onClick={async () => {
                const hasText =
                  sample.title.trim() || sample.before.trim() || sample.after.trim();
                if (
                  hasText &&
                  !(await confirm(
                    L(
                      `Hapus contoh ${index + 1}? Isinya hilang sesudah profil disimpan.`,
                      `Remove sample ${index + 1}? Its content is gone once the profile is saved.`,
                    ),
                    { destructive: true },
                  ))
                ) {
                  return;
                }
                markDirty();
                setSamples((prev) => prev.filter((_, i) => i !== index));
              }}
            >
              {L("Hapus contoh ini", "Remove this sample")}
            </button>
          )}
        </fieldset>
      ))}
      {samples.length < 3 ? (
        <button
          type="button"
          className={`${secondaryButtonClass} mt-4`}
          onClick={() => {
            markDirty();
            setSamples((prev) => [...prev, emptySample()]);
          }}
        >
          {L("Tambah contoh", "Add a sample")}
        </button>
      ) : (
        <p className="aks-meta mt-4">
          {L(
            "Maksimal 3 contoh. Hapus satu dulu kalau mau mengganti.",
            "Up to 3 samples. Remove one first to replace it.",
          )}
        </p>
      )}
      {samples.length > 3 && (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
          {L(
            `Profilmu punya ${samples.length} contoh dari server, melebihi batas 3. Hapus sampai tersisa 3 sebelum menyimpan — tidak ada yang dibuang otomatis.`,
            `Your profile has ${samples.length} samples from the server, over the limit of 3. Remove down to 3 before saving — nothing is dropped automatically.`,
          )}
        </p>
      )}

      <div className="mt-5 border-t border-ink/10 pt-5 dark:border-white/10">
        <TalentPackagesEditor
          idPrefix={`wp-${capability}`}
          packages={form.packages}
          onPackagesChange={(packages) => {
            markDirty();
            setForm({ ...form, packages });
          }}
          availability={{
            availableFrom: form.availableFrom ?? "",
            weeklyHours: form.weeklyHours?.toString() ?? "",
          }}
          onAvailabilityChange={(next) => {
            markDirty();
            setForm({
              ...form,
              availableFrom: next.availableFrom || null,
              weeklyHours: next.weeklyHours ? Number(next.weeklyHours) : null,
            });
          }}
        />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || samples.length > 3}
          onClick={() => void onSave()}
          className={primaryButtonClass}
        >
          {busy ? t.submitting : t.studioSaveChanges}
        </button>
        {saved && (
          <p className="text-sm font-semibold text-ice-deep dark:text-ice-bright" role="status">
            {t.studioSaved}
          </p>
        )}
        {emptyError && (
          <p className="text-sm font-semibold text-danger dark:text-danger-bright" role="alert">
            {capability === "editor"
              ? L(
                  "Isi judul profil dan spesialisasi, bahasa, contoh edit, atau paket dulu — profil kosong tidak mengaktifkan peran Editor.",
                  "Add a headline plus specialties, languages, a sample edit, or packages first — an empty profile does not activate the Editor role.",
                )
              : L(
                  "Isi judul profil dan spesialisasi, pasangan bahasa, contoh terjemahan, atau paket dulu — profil kosong tidak mengaktifkan peran Translator.",
                  "Add a headline plus specialties, language pairs, a sample translation, or packages first — an empty profile does not activate the Translator role.",
                )}
          </p>
        )}
        {saveError && (
          <p className="text-sm font-semibold text-danger dark:text-danger-bright" role="alert">
            {t.hubProfileSaveError}
          </p>
        )}
      </div>
    </div>
  );
}
