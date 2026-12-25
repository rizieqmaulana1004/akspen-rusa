"use client";

// Structured rate packages + availability, shared by the editor,
// voice-over, and illustrator profile forms. Packages are the
// priced offers talent search/public profile show; availability
// (from-date + weekly hours) sits next to accepting-jobs.

import { useI18n } from "@/lib/i18n";
import {
  packageUnitLabel,
  type TalentPackage,
  type TalentPackageUnit,
} from "@/lib/roleWorkflows";
import { inputClass, labelClass, secondaryButtonClass } from "./StudioUi";

const UNITS: TalentPackageUnit[] = [
  "per_chapter",
  "per_1000_words",
  "per_month",
  "per_cover",
  "per_project",
  "flat",
];

export interface AvailabilityValue {
  availableFrom: string;
  weeklyHours: string;
}

export function TalentPackagesEditor({
  packages,
  onPackagesChange,
  availability,
  onAvailabilityChange,
  idPrefix,
}: {
  packages: TalentPackage[];
  onPackagesChange: (next: TalentPackage[]) => void;
  availability: AvailabilityValue;
  onAvailabilityChange: (next: AvailabilityValue) => void;
  idPrefix: string;
}) {
  const { lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);

  const update = (index: number, patch: Partial<TalentPackage>) =>
    onPackagesChange(
      packages.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    );

  return (
    <div className="space-y-4">
      <div>
        <p className={labelClass}>{L("Paket tarif", "Rate packages")}</p>
        <p className="aks-meta mt-1">
          {L(
            "Maksimal 5 paket. Tampil di profil publik dan pencarian talenta.",
            "Up to 5 packages. Shown on your public profile and in talent search.",
          )}
        </p>
        <div className="mt-3 space-y-3">
          {packages.map((pkg, index) => (
            <div
              key={index}
              className="grid gap-2 border-l-2 border-ice/50 pl-3 sm:grid-cols-[1fr_110px_150px_auto]"
            >
              <input
                aria-label={L("Nama paket", "Package name")}
                className={inputClass}
                value={pkg.name}
                maxLength={80}
                placeholder={L("cth. Edit 1 bab", "e.g. Edit 1 chapter")}
                onChange={(e) => update(index, { name: e.target.value })}
              />
              <input
                aria-label={L("Harga koin", "Price in coins")}
                className={inputClass}
                type="number"
                min={1}
                max={1000000}
                inputMode="numeric"
                value={pkg.priceCoins || ""}
                placeholder={L("Koin", "Coins")}
                onChange={(e) =>
                  update(index, { priceCoins: Number(e.target.value) || 0 })
                }
              />
              <select
                aria-label={L("Satuan paket", "Package unit")}
                className={inputClass}
                value={pkg.unit}
                onChange={(e) =>
                  update(index, { unit: e.target.value as TalentPackageUnit })
                }
              >
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {packageUnitLabel(unit, lang)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() =>
                  onPackagesChange(packages.filter((_, i) => i !== index))
                }
              >
                {L("Hapus", "Remove")}
              </button>
              <input
                aria-label={L("Deskripsi paket", "Package description")}
                className={`${inputClass} sm:col-span-4`}
                value={pkg.description}
                maxLength={300}
                placeholder={L(
                  "Deskripsi singkat (opsional)",
                  "Short description (optional)",
                )}
                onChange={(e) =>
                  update(index, { description: e.target.value })
                }
              />
            </div>
          ))}
          {packages.length < 5 && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() =>
                onPackagesChange([
                  ...packages,
                  { name: "", description: "", priceCoins: 0, unit: "flat" },
                ])
              }
            >
              {L("+ Tambah paket", "+ Add package")}
            </button>
          )}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-available-from`}>
            {L("Tersedia mulai", "Available from")}
          </label>
          <input
            id={`${idPrefix}-available-from`}
            className={inputClass}
            type="date"
            value={availability.availableFrom}
            onChange={(e) =>
              onAvailabilityChange({
                ...availability,
                availableFrom: e.target.value,
              })
            }
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-weekly-hours`}>
            {L("Jam kerja per minggu", "Hours per week")}
          </label>
          <input
            id={`${idPrefix}-weekly-hours`}
            className={inputClass}
            type="number"
            min={1}
            max={168}
            inputMode="numeric"
            value={availability.weeklyHours}
            placeholder="10"
            onChange={(e) =>
              onAvailabilityChange({
                ...availability,
                weeklyHours: e.target.value,
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

/** Read-only package list for talent cards / public profiles. */
export function TalentPackageList({
  packages,
}: {
  packages: TalentPackage[];
}) {
  const { lang } = useI18n();
  if (packages.length === 0) return null;
  return (
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">
      {packages.map((pkg, i) => (
        <li key={i} className="rounded-2xl border border-ink/[0.08] bg-ink/[0.02] px-3.5 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="font-semibold text-ink dark:text-white">{`${pkg.name} `}</span>
            <span className="text-sm font-bold tabular-nums text-ice-deep dark:text-ice-bright">
              {`${pkg.priceCoins.toLocaleString(lang === "id" ? "id-ID" : "en-US")} ${lang === "id" ? "koin" : "coins"} ${packageUnitLabel(pkg.unit, lang)}`}
            </span>
          </span>
          {pkg.description && (
            <span className="mt-0.5 block text-sm leading-5 text-ink/65 dark:text-white/65">{pkg.description}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
