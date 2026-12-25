"use client";

// Reusable Studio empty state: AKSPEN RUSA logo (theme-aware) +
// title + optional hint + CTA. Also hosts the studio2 i18n fallback
// helper shared by the newer Studio components.
//
// i18n: the parallel studio2 keys may land either flat
// (`studio2ContinueWriting`, matching the existing Dict shape in
// lib/i18n.tsx) or nested (`studio2.continueWriting`). useStudio2Text
// checks both, then falls back to the inline ID/EN strings supplied at
// the call site, so these components compile and read correctly before
// the keys exist and pick the dictionary text up automatically after.

import type { ReactNode } from "react";
import { useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import { LogoMark } from "./Logo";
import { StateBlock } from "./UiPrimitives";

export type Studio2Vars = Record<string, string | number>;

/**
 * Resolve one studio2 string.
 * key is camelCase, e.g. "continueWriting" ->
 * t.studio2ContinueWriting ?? t.studio2.continueWriting ?? fallback.
 * Templates may contain {name} placeholders filled from vars.
 */
export function studio2Text(
  t: Dict,
  lang: UiLanguage,
  key: string,
  fallbackId: string,
  fallbackEn: string,
  vars?: Studio2Vars,
): string {
  const dict = t as unknown as Record<string, unknown>;
  const flatKey = `studio2${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  const nested = dict.studio2;
  const nestedValue =
    nested && typeof nested === "object"
      ? (nested as Record<string, unknown>)[key]
      : undefined;
  const raw =
    typeof dict[flatKey] === "string"
      ? (dict[flatKey] as string)
      : typeof nestedValue === "string"
        ? nestedValue
        : lang === "id"
          ? fallbackId
          : fallbackEn;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Hook form: const s2 = useStudio2Text(); s2("save", "Simpan", "Save") */
export function useStudio2Text() {
  const { t, lang } = useI18n();
  return (
    key: string,
    fallbackId: string,
    fallbackEn: string,
    vars?: Studio2Vars,
  ): string => studio2Text(t, lang, key, fallbackId, fallbackEn, vars);
}

export interface StudioEmptyStateProps {
  title: string;
  hint?: string;
  ctaLabel?: string;
  onCta?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** Smaller logo + tighter padding, for panels/inboxes. */
  compact?: boolean;
  children?: ReactNode;
}

export function StudioEmptyState({
  title,
  hint,
  ctaLabel,
  onCta,
  secondaryLabel,
  onSecondary,
  compact = false,
  children,
}: StudioEmptyStateProps) {
  // One empty-state language site-wide (StateBlock); Studio only
  // adds the AKSPEN RUSA logo as the leading node.
  return (
    <StateBlock
      kind="empty"
      title={title}
      description={hint}
      compact={compact}
      leading={
        <LogoMark className={compact ? "h-12 w-12 shrink-0" : "h-16 w-16 shrink-0"}
        />
      }
      primary={ctaLabel ? { label: ctaLabel, onClick: onCta } : undefined}
      secondary={
        secondaryLabel
          ? { label: secondaryLabel, onClick: onSecondary }
          : undefined
      }
    >
      {children}
    </StateBlock>
  );
}
