"use client";

// Publish dialog (Maulana, 2026-12-13; schedule choice Rizieq,
// 2026-12-18): clicking Publish asks when the chapter goes live —
// Publish Now or Schedule Publish with a date/month/year/hour/
// minute picker (Asia/Jakarta) — plus free vs locked and the
// author-set unlock price (1-1,000 coins, default 10). Cancelling
// changes nothing; the backend re-enforces the 700-word floor and
// keeps scheduled chapters hidden until their time.

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  daysInMonth,
  defaultScheduleParts,
  formatScheduleSummary,
  isFutureSchedule,
  missingChapterWords,
  schedulePartsToIso,
  type ScheduleParts,
} from "@/lib/chapterPublish";
import { ModalShell } from "./ModalShell";

export function PublishDialog({
  initialLocked,
  initialPrice,
  initialScheduledAt,
  wordCount,
  onConfirm,
  onCancel,
}: {
  initialLocked: boolean;
  initialPrice: number;
  /** Existing future schedule (rescheduling); null/undefined = draft. */
  initialScheduledAt?: string | null;
  /** Current chapter words; publishing needs at least 700. */
  wordCount: number;
  /** scheduledAt null = publish now; ISO string = scheduled (WIB pick). */
  onConfirm: (locked: boolean, price: number, scheduledAt: string | null) => void;
  onCancel: () => void;
}) {
  const { t, lang } = useI18n();
  const missing = missingChapterWords(wordCount);
  const fmt = (n: number) =>
    n.toLocaleString(lang === "id" ? "id-ID" : "en-US");
  const [locked, setLocked] = useState(initialLocked);
  const [price, setPrice] = useState(
    initialPrice >= 1 && initialPrice <= 1000 ? initialPrice : 10,
  );
  const priceValid = Number.isInteger(price) && price >= 1 && price <= 1000;

  // "Now" is captured once per dialog open so the future check and
  // the default pick agree with each other.
  const [openedAt] = useState(() => new Date());
  const [mode, setMode] = useState<"now" | "schedule">(() =>
    initialScheduledAt &&
    new Date(initialScheduledAt).getTime() > openedAt.getTime()
      ? "schedule"
      : "now",
  );
  const [parts, setParts] = useState<ScheduleParts>(() =>
    defaultScheduleParts(initialScheduledAt, openedAt),
  );
  const scheduleIso = schedulePartsToIso(parts);
  const scheduleValid =
    mode === "now" || (scheduleIso !== null && isFutureSchedule(parts, new Date()));
  const summary = formatScheduleSummary(parts, lang);
  const monthNames = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) =>
        new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-GB", {
          month: "long",
          timeZone: "UTC",
        }).format(new Date(Date.UTC(2026, i, 1))),
      ),
    [lang],
  );
  const yearOptions = useMemo(() => {
    const start = Math.min(parts.year, openedAt.getFullYear());
    return Array.from({ length: 6 }, (_, i) => start + i);
  }, [openedAt, parts.year]);

  const setPart = (patch: Partial<ScheduleParts>) =>
    setParts((prev) => {
      const next = { ...prev, ...patch };
      // Clamp the date when month/year shrinks (31 Jan -> Feb).
      next.day = Math.min(next.day, daysInMonth(next.year, next.month));
      return next;
    });

  const optionClass = (active: boolean) =>
    `flex w-full items-start gap-3 rounded-[20px] border p-4 text-left transition active:scale-[0.99] ${
      active
        ? "border-ice-deep/60 bg-ice-soft/60 dark:border-ice/50 dark:bg-ice/10"
        : "border-ink/15 hover:border-ink/30 dark:border-white/15 dark:hover:border-white/35"
    }`;
  const radioClass = (active: boolean) =>
    `mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border ${
      active
        ? "border-ice-calm bg-ice-calm"
        : "border-ink/30 bg-white dark:border-white/35 dark:bg-transparent"
    }`;
  const selectClass =
    "aks-input mt-1.5 w-full min-h-[44px] px-2 text-center tabular-nums";

  const pickerField = (
    label: string,
    value: number,
    options: { value: number; label: string }[],
    onChange: (value: number) => void,
  ) => (
    <label className="block min-w-0">
      <span className="aks-label">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={selectClass}
        aria-label={label}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <ModalShell label={t.pubDialogTitle} onClose={onCancel} panelClassName="max-w-md">
      <div>
        <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">{t.pubDialogTitle}</h2>
        <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
          {t.pubDialogBody}
        </p>
        <p
          role={missing > 0 ? "alert" : undefined}
          className={`mt-4 rounded-[20px] border px-3.5 py-2.5 text-sm font-medium leading-6 ${
            missing > 0
              ? "border-warning/25 bg-warning-soft text-warning dark:border-warning-bright/25 dark:bg-warning/10 dark:text-warning-bright"
              : "border-ice-deep/20 bg-ice-soft/60 text-ice-deep dark:border-ice/25 dark:bg-ice/10 dark:text-ice-bright"
          }`}
        >
          {missing > 0
            ? t.pubMinWords
                .replace("{count}", fmt(wordCount))
                .replace("{missing}", fmt(missing))
            : t.pubMinWordsReady.replace("{count}", fmt(wordCount))}
        </p>

        <p className="aks-label mt-5">{t.pubWhen}</p>
        <div className="mt-2 grid gap-2">
          <button
            type="button"
            aria-pressed={mode === "now"}
            onClick={() => setMode("now")}
            className={optionClass(mode === "now")}
          >
            <span aria-hidden="true" className={radioClass(mode === "now")}>
              {mode === "now" && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-ink dark:text-white">{t.pubNow}</span>
              <span className="mt-0.5 block text-sm leading-6 text-ink/60 dark:text-white/60">
                {t.pubNowHint}
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "schedule"}
            onClick={() => setMode("schedule")}
            className={optionClass(mode === "schedule")}
          >
            <span aria-hidden="true" className={radioClass(mode === "schedule")}>
              {mode === "schedule" && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold text-ink dark:text-white">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0 text-ink/55 dark:text-white/55"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></svg>
                {t.pubSchedule}
              </span>
              <span className="mt-0.5 block text-sm leading-6 text-ink/60 dark:text-white/60">
                {t.pubScheduleHint}
              </span>
            </span>
          </button>
        </div>

        {mode === "schedule" && (
          <div className="aks-fade-in mt-4">
            <div className="grid grid-cols-3 gap-2">
              {pickerField(
                t.pubDate,
                parts.day,
                Array.from({ length: daysInMonth(parts.year, parts.month) }, (_, i) => ({
                  value: i + 1,
                  label: String(i + 1),
                })),
                (day) => setPart({ day }),
              )}
              {pickerField(
                t.pubMonth,
                parts.month,
                monthNames.map((label, i) => ({ value: i + 1, label })),
                (month) => setPart({ month }),
              )}
              {pickerField(
                t.pubYear,
                parts.year,
                yearOptions.map((year) => ({ value: year, label: String(year) })),
                (year) => setPart({ year }),
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {pickerField(
                t.pubHour,
                parts.hour,
                Array.from({ length: 24 }, (_, i) => ({
                  value: i,
                  label: String(i).padStart(2, "0"),
                })),
                (hour) => setPart({ hour }),
              )}
              {pickerField(
                t.pubMinute,
                parts.minute,
                Array.from({ length: 60 }, (_, i) => ({
                  value: i,
                  label: String(i).padStart(2, "0"),
                })),
                (minute) => setPart({ minute }),
              )}
            </div>
            <p
              role={scheduleValid ? undefined : "alert"}
              className={`mt-3 rounded-[20px] border px-3.5 py-2.5 text-sm font-medium leading-6 ${
                scheduleValid
                  ? "border-ice-deep/20 bg-ice-soft/60 text-ice-deep dark:border-ice/25 dark:bg-ice/10 dark:text-ice-bright"
                  : "border-warning/25 bg-warning-soft text-warning dark:border-warning-bright/25 dark:bg-warning/10 dark:text-warning-bright"
              }`}
            >
              {scheduleValid && summary
                ? t.pubScheduleAt.replace("{when}", summary)
                : t.pubSchedulePast}
            </p>
          </div>
        )}

        <div className="mt-5 grid gap-2">
          <button
            type="button"
            aria-pressed={!locked}
            onClick={() => setLocked(false)}
            className={optionClass(!locked)}
          >
            <span aria-hidden="true" className={radioClass(!locked)}>
              {!locked && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-ink dark:text-white">{t.pubFree}</span>
              <span className="mt-0.5 block text-sm leading-6 text-ink/60 dark:text-white/60">
                {t.pubFreeHint}
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-pressed={locked}
            onClick={() => setLocked(true)}
            className={optionClass(locked)}
          >
            <span aria-hidden="true" className={radioClass(locked)}>
              {locked && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold text-ink dark:text-white">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0 text-ink/55 dark:text-white/55"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
                {t.pubLocked}
              </span>
              <span className="mt-0.5 block text-sm leading-6 text-ink/60 dark:text-white/60">
                {t.pubLockedHint}
              </span>
            </span>
          </button>
        </div>
        {locked && (
          <label className="aks-fade-in mt-4 block">
            <span className="aks-label">{t.pubPrice}</span>
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              className="aks-input mt-1.5 w-full"
              aria-invalid={!priceValid}
            />
            <span className="mt-1.5 block text-[13px] leading-5 text-ink/60 dark:text-white/60">
              {priceValid ? t.pubPriceHint : t.pubPriceError}
            </span>
          </label>
        )}
        <div className="mt-6 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className="aks-btn-secondary">
            {t.pubCancel}
          </button>
          <button
            type="button"
            disabled={missing > 0 || (locked && !priceValid) || !scheduleValid}
            onClick={() =>
              onConfirm(locked, price, mode === "schedule" ? scheduleIso : null)
            }
            className="aks-btn-primary"
          >
            {mode === "schedule" ? t.pubConfirmSchedule : t.pubConfirmNow}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
