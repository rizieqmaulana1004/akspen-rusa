"use client";

// Profil kreator semua peran tinggal di Pengaturan Profil
// (Rizieq, 2026-12-24): Studio fokus buat kerja saja. Form di sini
// memakai endpoint yang sama persis dengan yang dulu di Studio —
// Editor/Translator (WorkerProfileForm, satu sumber server —
// portofolio localStorage dobel dibuang audit 2026-12-24),
// Ilustrator, dan Voice Over (termasuk contoh suara).

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "@/components/LocaleLink";
import { API_URL, fetchMe } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { MARKET_LANGUAGES } from "@/lib/marketplace";
import {
  fetchIllustratorProfile,
  fetchMyCapabilities,
  fetchVoiceProfile,
  saveIllustratorProfile,
  saveVoiceProfile,
  uploadVoiceSample,
  deleteVoiceSample,
  type VoiceProfile,
} from "@/lib/studio";
import type { TalentPackage } from "@/lib/roleWorkflows";
import { vt } from "@/lib/voiceText";
import { formatDuration, takeFileName } from "@/lib/voiceTakes";
import {
  studioRoleFromActivateParam,
  studioRolesOf,
  type StudioGateRole,
} from "@/lib/studioGate";
import { WorkerProfileForm } from "./WorkerProfileForm";
import { useConfirm } from "./ConfirmDialog";
import { TalentPackagesEditor } from "./TalentPackagesEditor";
import { VoiceRecorder } from "./VoiceRecorder";
import { VoiceAudioPlayer } from "./VoiceAudioPlayer";
import {
  StatusBadge,
  languageName,
} from "./MarketplaceUi";
import {
  LoadingCards,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
} from "./StudioUi";

function RoleBlock({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-8 border-t aks-divider pt-6 first:mt-0 first:border-t-0 first:pt-0">
      <h3 className="aks-h2">{title}</h3>
      <p className="aks-meta mt-1 max-w-xl">{hint}</p>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Notice({ text, error }: { text: string | null; error?: boolean }) {
  if (!text) return null;
  return (
    <p
      role={error ? "alert" : "status"}
      className={`mt-3 text-sm font-semibold ${error ? "text-danger dark:text-danger-bright" : "text-ice-deep dark:text-ice-bright"}`}
    >
      {text}
    </p>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t, lang } = useI18n();
  return (
    <div
      role="alert"
      className="border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright"
    >
      <p>
        {lang === "id"
          ? "Profilmu gagal dimuat, jadi form ini belum bisa ditampilkan. Menyimpan form kosong bisa menimpa profil yang sudah ada."
          : "Your profile failed to load, so this form cannot be shown yet. Saving an empty form could overwrite your existing profile."}
      </p>
      <button type="button" onClick={onRetry} className="aks-btn-secondary mt-3">
        {t.retry}
      </button>
    </div>
  );
}

/* ---------------- Ilustrator ---------------- */

function IllustratorProfileSettings({ onSaved }: { onSaved?: () => void }) {
  const { t, lang } = useI18n();
  const [stylesText, setStylesText] = useState("");
  const [bio, setBio] = useState("");
  const [rateNote, setRateNote] = useState("");
  const [acceptingJobs, setAcceptingJobs] = useState(true);
  const [turnaroundDays, setTurnaroundDays] = useState("");
  const [packages, setPackages] = useState<TalentPackage[]>([]);
  const [availableFrom, setAvailableFrom] = useState("");
  const [weeklyHours, setWeeklyHours] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [existed, setExisted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadState("loading");
    setError(null);
    try {
      const p = await fetchIllustratorProfile();
      setExisted(p !== null);
      setStylesText(p ? p.styles.join(", ") : "");
      setBio(p?.bio ?? "");
      setRateNote(p?.rateNote ?? "");
      setAcceptingJobs(p?.acceptingJobs ?? true);
      setTurnaroundDays(p?.turnaroundDays ? String(p.turnaroundDays) : "");
      setPackages(p?.packages ?? []);
      setAvailableFrom(p?.availableFrom ?? "");
      setWeeklyHours(p?.weeklyHours ? String(p.weeklyHours) : "");
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const styles = stylesText.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
    // Saving an empty profile must not activate the capability
    // (audit 2026-12-24): a first save needs real content.
    if (!existed && styles.length === 0 && !bio.trim() && !rateNote.trim() && packages.length === 0) {
      setError(
        lang === "id"
          ? "Isi gaya gambar atau bio dulu sebelum menyimpan — profil kosong tidak mengaktifkan peran Ilustrator."
          : "Add art styles or a bio before saving — an empty profile does not activate the Illustrator role.",
      );
      return;
    }
    setSaving(true);
    try {
      const saved = await saveIllustratorProfile({
        portfolioUrls: [],
        styles,
        bio,
        rateNote,
        acceptingJobs,
        turnaroundDays: turnaroundDays ? Number(turnaroundDays) : null,
        packages,
        availableFrom: availableFrom || null,
        weeklyHours: weeklyHours ? Number(weeklyHours) : null,
      });
      setStylesText(saved.styles.join(", "));
      setBio(saved.bio);
      setExisted(true);
      setNotice(t.illProfileSaved);
      onSaved?.();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  if (loadState === "loading") return <LoadingCards count={2} />;
  if (loadState === "error") return <LoadError onRetry={() => void load()} />;
  return (
    <form onSubmit={onSave} noValidate>
      <p className="aks-meta">
        {lang === "id"
          ? "Gambar portofolio diatur di Galeri Ruang Kerja Studio Ilustrator, lengkap dengan pilihan Publik, Pesanan, atau Pribadi."
          : "Portfolio images live in the Illustrator Studio workspace gallery, with Public, Commission, or Private visibility."}
        <Link href="/studio/illustrator?section=workspace" className="aks-link ml-1">
          {lang === "id" ? "Buka Galeri" : "Open Gallery"}
        </Link>
      </p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="ill-styles">{t.illStyles}</label>
          <input id="ill-styles" type="text" value={stylesText} onChange={(e) => setStylesText(e.target.value)} className={inputClass} placeholder="anime, watercolor" />
          <p className="aks-meta mt-1.5">{t.illStylesHint}</p>
        </div>
        <div>
          <label className={labelClass} htmlFor="ill-bio">{t.mpCapabilityBio}</label>
          <textarea id="ill-bio" value={bio} onChange={(e) => setBio(e.target.value)} className={`${inputClass} min-h-[80px] resize-y`} placeholder={t.illBioPlaceholder} />
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ill-rate" className={labelClass}>{t.profileRateNote}</label>
          <input id="ill-rate" value={rateNote} onChange={(e) => setRateNote(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="ill-turnaround" className={labelClass}>{t.profileTurnaround}</label>
          <input id="ill-turnaround" type="number" min={1} max={365} value={turnaroundDays} onChange={(e) => setTurnaroundDays(e.target.value)} className={inputClass} />
        </div>
        <label className="flex min-h-[48px] items-center gap-2 font-semibold text-ink/80 dark:text-white/80">
          <input type="checkbox" checked={acceptingJobs} onChange={(e) => setAcceptingJobs(e.target.checked)} className="h-5 w-5 accent-[#0369a1]" />
          {t.talentAccepting}
        </label>
      </div>
      <div className="mt-6">
        <TalentPackagesEditor
          idPrefix="illustrator"
          packages={packages}
          onPackagesChange={setPackages}
          availability={{ availableFrom, weeklyHours }}
          onAvailabilityChange={(next) => {
            setAvailableFrom(next.availableFrom);
            setWeeklyHours(next.weeklyHours);
          }}
        />
      </div>
      <button type="submit" disabled={saving} className={`${primaryButtonClass} mt-6`}>
        {saving ? t.studioSaving : t.illSaveProfile}
      </button>
      <Notice text={notice} />
      <Notice text={error} error />
    </form>
  );
}

/* ---------------- Voice Over ---------------- */

function VoiceProfileSettings({ onSaved }: { onSaved?: () => void }) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const { user } = useAuth();
  const confirm = useConfirm();
  const [profile, setProfile] = useState<VoiceProfile | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [sampleVersion, setSampleVersion] = useState(0);
  const [deletingSample, setDeletingSample] = useState(false);
  // Sampel baru terpasang sebelum profil pernah disimpan: tampil
  // tanpa reload form (reload menimpa ketikan yang belum disimpan).
  const [sampleInstalledLocal, setSampleInstalledLocal] = useState(false);
  const [voiceLanguages, setVoiceLanguages] = useState<string[]>([]);
  const [sampleNote, setSampleNote] = useState("");
  const [bio, setBio] = useState("");
  const [vocalRange, setVocalRange] = useState("");
  const [accent, setAccent] = useState("");
  const [equipment, setEquipment] = useState("");
  const [rateNote, setRateNote] = useState("");
  const [acceptingJobs, setAcceptingJobs] = useState(true);
  const [turnaroundDays, setTurnaroundDays] = useState("");
  const [packages, setPackages] = useState<TalentPackage[]>([]);
  const [availableFrom, setAvailableFrom] = useState("");
  const [weeklyHours, setWeeklyHours] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingSample, setPendingSample] = useState<{
    file: File;
    url: string;
    duration: number | null;
    state: "preview" | "sending" | "sent" | "error";
  } | null>(null);

  const load = useCallback(async () => {
    setLoadState("loading");
    setError(null);
    try {
      const p = await fetchVoiceProfile();
      setProfile(p);
      if (p) {
        setVoiceLanguages(p.languages);
        setSampleNote(p.sampleNote);
        setBio(p.bio);
        setVocalRange(p.vocalRange);
        setAccent(p.accent);
        setEquipment(p.equipment);
        setRateNote(p.rateNote);
        setAcceptingJobs(p.acceptingJobs);
        setTurnaroundDays(p.turnaroundDays ? String(p.turnaroundDays) : "");
        setPackages(p.packages ?? []);
        setAvailableFrom(p.availableFrom ?? "");
        setWeeklyHours(p.weeklyHours ? String(p.weeklyHours) : "");
      }
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // Blob pratinjau contoh suara dibersihkan saat unmount.
  const pendingUrlRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
    },
    [],
  );
  const stageSample = (file: File, duration: number | null) => {
    setError(null);
    setNotice(null);
    setPendingSample((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      const url = URL.createObjectURL(file);
      pendingUrlRef.current = url;
      return { file, url, duration, state: "preview" };
    });
    window.setTimeout(() => {
      document
        .getElementById("voice-sample-preview")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  };

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (voiceLanguages.length === 0) {
      setError(t.studioErrVoiceLanguages);
      return;
    }
    // First save = activation; languages alone with an otherwise
    // empty profile must not activate the capability.
    if (!profile && !bio.trim() && !sampleNote.trim() && packages.length === 0) {
      setError(
        lang === "id"
          ? "Isi bio atau catatan contoh suara dulu sebelum menyimpan — profil kosong tidak mengaktifkan peran Voice Over."
          : "Add a bio or a voice-sample note before saving — an empty profile does not activate the Voice Over role.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveVoiceProfile({
        languages: voiceLanguages,
        sampleNote,
        bio,
        vocalRange,
        accent,
        equipment,
        rateNote,
        acceptingJobs,
        turnaroundDays: turnaroundDays ? Number(turnaroundDays) : null,
        packages,
        availableFrom: availableFrom || null,
        weeklyHours: weeklyHours ? Number(weeklyHours) : null,
      });
      setProfile(saved);
      setNotice(t.studioVoiceProfileSaved);
      onSaved?.();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  if (loadState === "loading") return <LoadingCards count={1} />;
  if (loadState === "error") return <LoadError onRetry={() => void load()} />;
  return (
    <div>
      <div className="mb-4">
        <StatusBadge label={profile ? t.studioActive : t.studioInactive} tone={profile ? "green" : "muted"} />
      </div>
      <form onSubmit={onSave} noValidate className="grid gap-5">
        <fieldset>
          <legend className={labelClass}>{t.studioVoiceLanguages}</legend>
          <p className="aks-meta mt-1">{t.studioVoiceLanguagesHint}</p>
          <div className="mt-2 grid gap-x-4 sm:grid-cols-3 lg:grid-cols-4">
            {MARKET_LANGUAGES.map((code) => (
              <label key={code} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink/85 dark:text-white/85">
                <input
                  type="checkbox"
                  checked={voiceLanguages.includes(code)}
                  onChange={(e) => setVoiceLanguages((prev) => (e.target.checked ? [...prev, code] : prev.filter((c) => c !== code)))}
                  className="h-5 w-5 shrink-0 accent-[#0369a1]"
                />
                {languageName(code, lang)}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className={labelClass} htmlFor="voice-sample">{t.studioVoiceSampleNote}</label>
          <textarea id="voice-sample" className={`${inputClass} min-h-[80px] resize-y`} value={sampleNote} placeholder={t.studioVoiceSampleNotePlaceholder} onChange={(e) => setSampleNote(e.target.value)} />
        </div>
        <div>
          <label className={labelClass} htmlFor="voice-bio">{t.mpCapabilityBio}</label>
          <textarea id="voice-bio" className={`${inputClass} min-h-[80px] resize-y`} value={bio} placeholder={t.studioVoiceBioPlaceholder} onChange={(e) => setBio(e.target.value)} />
        </div>
        <div className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          <div>
            <label htmlFor="voice-range" className={labelClass}>{t.profileVocalRange}</label>
            <input id="voice-range" value={vocalRange} onChange={(e) => setVocalRange(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="voice-accent" className={labelClass}>{t.profileAccent}</label>
            <input id="voice-accent" value={accent} onChange={(e) => setAccent(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="voice-equipment" className={labelClass}>{t.profileEquipment}</label>
            <input id="voice-equipment" value={equipment} onChange={(e) => setEquipment(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="voice-rate" className={labelClass}>{t.profileRateNote}</label>
            <input id="voice-rate" value={rateNote} onChange={(e) => setRateNote(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="voice-turnaround" className={labelClass}>{t.profileTurnaround}</label>
            <input id="voice-turnaround" type="number" min={1} max={365} value={turnaroundDays} onChange={(e) => setTurnaroundDays(e.target.value)} className={inputClass} />
          </div>
          <label className="flex min-h-[48px] items-center gap-2 font-semibold text-ink/80 dark:text-white/80">
            <input type="checkbox" checked={acceptingJobs} onChange={(e) => setAcceptingJobs(e.target.checked)} className="h-5 w-5 accent-[#0369a1]" />
            {t.talentAccepting}
          </label>
        </div>
        <TalentPackagesEditor
          idPrefix="voice"
          packages={packages}
          onPackagesChange={setPackages}
          availability={{ availableFrom, weeklyHours }}
          onAvailabilityChange={(next) => {
            setAvailableFrom(next.availableFrom);
            setWeeklyHours(next.weeklyHours);
          }}
        />
        <div>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.studioSaving : t.studioSaveVoiceProfile}
          </button>
        </div>
      </form>

      <div className="mt-5 border-t aks-divider pt-4">
        <h4 className="aks-h3">{t.voiceSampleTitle}</h4>
        <p className="aks-meta mt-1">{t.voiceSampleHint}</p>
        <label className="aks-btn-secondary mt-3 cursor-pointer">
          {t.voiceSampleUpload}
          <input
            type="file"
            accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,audio/aac,audio/amr,audio/3gpp,.mp3,.m4a,.mp4,.wav,.ogg,.opus,.webm,.aac,.amr,.3gp,.3ga"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              stageSample(file, null);
            }}
          />
        </label>
        {pendingSample && (
          <div id="voice-sample-preview" className="mt-3 max-w-md scroll-mt-28 rounded-xl border border-ice-deep/20 bg-ice-soft/50 p-3 dark:border-white/15 dark:bg-white/5">
            <p className="break-all text-sm font-semibold text-navy dark:text-white">{pendingSample.file.name}</p>
            <p className="mt-0.5 text-sm font-medium text-ink/70 dark:text-white/70">
              {`${(pendingSample.file.size / (1024 * 1024)).toFixed(1)} MB · ${pendingSample.duration !== null ? formatDuration(pendingSample.duration) : L("durasi tidak terbaca dari file", "duration not readable from file")}`}
            </p>
            <VoiceAudioPlayer
              src={pendingSample.url}
              className="mt-2 min-h-[44px] w-full"
              ariaLabel={L("Pratinjau contoh suara", "Voice sample preview")}
              onDuration={(seconds) =>
                setPendingSample((prev) => (prev && prev.url === pendingSample.url ? { ...prev, duration: seconds } : prev))
              }
            />
            <p className="mt-2 text-sm font-semibold text-ice-deep dark:text-ice-bright" role="status">
              {pendingSample.state === "sent"
                ? L("Contoh suara terpasang dan tampil di profilmu.", "Voice sample installed and shown on your profile.")
                : pendingSample.state === "sending"
                  ? L("Mengunggah…", "Uploading…")
                  : pendingSample.state === "error"
                    ? L("Unggahan gagal — file masih di sini, coba lagi.", "Upload failed — the file is still here, try again.")
                    : L("Belum terpasang. Dengarkan dulu, lalu pasang kalau sudah benar.", "Not installed yet. Listen first, then install when it is right.")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {pendingSample.state !== "sent" && (
                <button
                  type="button"
                  disabled={pendingSample.state === "sending"}
                  onClick={async () => {
                    const staged = pendingSample;
                    setError(null);
                    setPendingSample({ ...staged, state: "sending" });
                    try {
                      await uploadVoiceSample(staged.file);
                      setPendingSample({ ...staged, state: "sent" });
                      setSampleVersion((v) => v + 1);
                      setSampleInstalledLocal(true);
                      setProfile((prev) =>
                        prev ? { ...prev, hasSample: true } : prev,
                      );
                      setNotice(vt(t, "vstudio.sampleRecorded"));
                    } catch (err) {
                      setPendingSample({ ...staged, state: "error" });
                      setError(studioErrorMessage(t, err));
                    }
                  }}
                  className={primaryButtonClass}
                >
                  {pendingSample.state === "sending" ? L("Mengunggah…", "Uploading…") : L("Pasang Contoh Suara Ini", "Install This Voice Sample")}
                </button>
              )}
              <button
                type="button"
                disabled={pendingSample.state === "sending"}
                onClick={() =>
                  setPendingSample((prev) => {
                    if (prev) URL.revokeObjectURL(prev.url);
                    return null;
                  })
                }
                className={secondaryButtonClass}
              >
                {pendingSample.state === "sent" ? L("Tutup", "Close") : L("Batal / Ganti File", "Cancel / Replace File")}
              </button>
            </div>
          </div>
        )}
        <div className="mt-4 max-w-xl">
          <h5 className="aks-h3">{vt(t, "vstudio.sampleRecord")}</h5>
          <p className="aks-meta mt-1">{vt(t, "vstudio.sampleRecordHint")}</p>
          <div className="mt-2">
            <VoiceRecorder
              onTake={(blob, duration, mimeType) => {
                // Rekaman langsung sama seperti upload: pratinjau
                // dulu di kotak di atas, baru dipasang sesudah
                // konfirmasi. Stop tidak langsung memasang.
                const file = new File(
                  [blob],
                  takeFileName(0, 1, mimeType).replace("bab-0", "sampel"),
                  { type: mimeType },
                );
                stageSample(file, duration);
                setNotice(
                  L(
                    "Rekaman siap di pratinjau di atas. Dengarkan dulu, lalu pasang kalau sudah benar.",
                    "Recording is ready in the preview above. Listen first, then install when it is right.",
                  ),
                );
              }}
            />
          </div>
        </div>
        {(profile?.hasSample || sampleInstalledLocal) && user ? (
          <div className="mt-3 max-w-md">
            <VoiceAudioPlayer
              src={`${API_URL}/api/v1/voice-samples/${user.id}?v=${sampleVersion}`}
              className="min-h-[44px] w-full"
              ariaLabel={t.voiceSampleTitle}
            />
            <button
              type="button"
              disabled={deletingSample}
              className={`${secondaryButtonClass} mt-2`}
              onClick={async () => {
                if (
                  !(await confirm(
                    L(
                      "Hapus contoh suara yang terpasang? Profil publikmu tidak lagi menampilkan contoh suara.",
                      "Delete the installed voice sample? Your public profile will no longer show a voice sample.",
                    ),
                    { destructive: true },
                  ))
                ) {
                  return;
                }
                setDeletingSample(true);
                setError(null);
                try {
                  await deleteVoiceSample();
                  setSampleInstalledLocal(false);
                  setProfile((prev) => (prev ? { ...prev, hasSample: false } : prev));
                  setSampleVersion((v) => v + 1);
                  setNotice(L("Contoh suara dihapus.", "Voice sample deleted."));
                } catch (err) {
                  setError(studioErrorMessage(t, err));
                } finally {
                  setDeletingSample(false);
                }
              }}
            >
              {deletingSample
                ? t.submitting
                : L("Hapus Contoh Suara", "Delete Voice Sample")}
            </button>
          </div>
        ) : (
          <p className="aks-meta mt-3">{t.profVoiceNoSample}</p>
        )}
      </div>
      <Notice text={notice} />
      <Notice text={error} error />
    </div>
  );
}

export function RoleProfileSettings() {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const { user, updateUser } = useAuth();
  // Only roles the account actually holds get a form (audit
  // 2026-12-24: all four rendered for everyone, reader included).
  // A role being explicitly activated (?activate=editor from the
  // Studio gateway, or the Peran lain list below) shows its form
  // too; saving real content there is the activation.
  const [capabilities, setCapabilities] = useState<string[] | null>(null);
  const [capabilitiesError, setCapabilitiesError] = useState(false);
  const [capabilitiesKey, setCapabilitiesKey] = useState(0);
  const [activate, setActivate] = useState<StudioGateRole | null>(null);
  useEffect(() => {
    setActivate(
      studioRoleFromActivateParam(
        new URLSearchParams(window.location.search).get("activate"),
      ),
    );
    let cancelled = false;
    fetchMyCapabilities()
      .then((caps) => {
        if (!cancelled) {
          setCapabilities(caps.map((c) => c.capability));
          setCapabilitiesError(false);
        }
      })
      .catch(() => {
        // Gagal muat bukan berarti tidak punya peran: tampilkan
        // error + coba lagi, peran dari sesi tetap ditampilkan.
        if (!cancelled) {
          setCapabilities([]);
          setCapabilitiesError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [capabilitiesKey]);
  const owned = studioRolesOf([
    ...(user?.roles ?? []),
    ...(capabilities ?? []),
  ]).filter((role) => role !== "writer");
  const profileRoles = ["editor", "translator", "illustrator", "voice"] as const;
  const visible = profileRoles.filter(
    (role) => owned.includes(role) || activate === role,
  );
  const otherRoles = profileRoles.filter((role) => !visible.includes(role));
  const roleTitle: Record<StudioGateRole, string> = {
    writer: t.studioRoleWriter,
    editor: L("Profil Editor", "Editor Profile"),
    translator: L("Profil Translator", "Translator Profile"),
    illustrator: t.illProfileTitle,
    voice: t.studioVoiceProfileTitle,
  };
  // After an activating save, refresh /me so roles (and the
  // Studio gate) see the new role without a reload.
  const refreshRoles = () => {
    void fetchMe()
      .then((fresh) => updateUser(fresh))
      .catch(() => undefined);
    void fetchMyCapabilities()
      .then((caps) => setCapabilities(caps.map((c) => c.capability)))
      .catch(() => undefined);
  };
  if (capabilities === null && visible.length === 0) {
    return <LoadingCards count={1} />;
  }
  return (
    <div>
      {capabilitiesError && (
        <div
          role="alert"
          className="mb-6 border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright"
        >
          <p>
            {L(
              "Daftar peranmu gagal dimuat. Peran yang tampil di bawah mungkin belum lengkap.",
              "Your role list failed to load. The roles shown below may be incomplete.",
            )}
          </p>
          <button
            type="button"
            onClick={() => setCapabilitiesKey((k) => k + 1)}
            className="aks-btn-secondary mt-3"
          >
            {t.retry}
          </button>
        </div>
      )}
      {visible.length === 0 && !capabilitiesError && (
        <p className="aks-meta max-w-xl leading-6">
          {L(
            "Akunmu belum punya peran kreator Editor, Translator, Ilustrator, atau Voice Over. Pilih peran di bawah untuk mengaktifkannya — peran aktif setelah profilnya terisi dan tersimpan, atau setelah tawaran pertamamu di Pekerjaan.",
            "Your account does not hold an Editor, Translator, Illustrator, or Voice Over role yet. Pick a role below to activate it — the role activates once its profile is filled in and saved, or after your first bid in Jobs.",
          )}
        </p>
      )}
      {visible.includes("editor") && (
        <RoleBlock
          title={roleTitle.editor}
          hint={L("Tampil di profil publikmu dan membantu penulis memilihmu.", "Shown on your public profile to help writers choose you.")}
        >
          <WorkerProfileForm capability="editor" onSaved={refreshRoles} />
        </RoleBlock>
      )}
      {visible.includes("translator") && (
        <RoleBlock
          title={roleTitle.translator}
          hint={L("Tampil di profil publikmu dan membantu penulis memilihmu.", "Shown on your public profile to help writers choose you.")}
        >
          <WorkerProfileForm capability="translator" onSaved={refreshRoles} />
        </RoleBlock>
      )}
      {visible.includes("illustrator") && (
        <RoleBlock title={roleTitle.illustrator} hint={t.illProfileHint}>
          <IllustratorProfileSettings onSaved={refreshRoles} />
        </RoleBlock>
      )}
      {visible.includes("voice") && (
        <RoleBlock title={roleTitle.voice} hint={t.studioVoiceProfileHint}>
          <VoiceProfileSettings onSaved={refreshRoles} />
        </RoleBlock>
      )}
      {otherRoles.length > 0 && (
        <div className="mt-8 border-t aks-divider pt-6">
          <h3 className="aks-h2">{L("Peran lain", "Other roles")}</h3>
          <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
            {otherRoles.map((role) => (
              <li key={role}>
                <button
                  type="button"
                  onClick={() => {
                    setActivate(role);
                    const url = new URL(window.location.href);
                    url.searchParams.set(
                      "activate",
                      role === "voice" ? "voice_over" : role,
                    );
                    url.hash = "profil-kreator";
                    window.history.pushState(null, "", url);
                  }}
                  className="flex min-h-[52px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
                >
                  <span className="min-w-0 flex-1 font-semibold text-ink/90 dark:text-white/90">
                    {roleTitle[role]}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-ice-deep dark:text-ice-bright">
                    {L("Aktifkan", "Activate")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
