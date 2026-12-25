"use client";

// Shared guide layout for /panduan (reader) and /panduan/studio
// (writer): PageHeader + audience switcher + sticky TOC rail +
// ruled sections. One archetype for both guides so switching
// audience never feels like switching apps (audit 2026-12-16:
// panduan was writer-only, reader help did not exist).

import Link from "@/components/LocaleLink";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { PageHeader } from "@/components/UiPrimitives";

export interface GuideRow {
  keys: string;
  text: string;
}
export interface GuideSection {
  id: string;
  title: string;
  intro?: string;
  rows?: GuideRow[];
  bullets?: string[];
}
export interface GuideContent {
  title: string;
  subtitle: string;
  sections: GuideSection[];
}

export function GuideLayout({
  audience,
  content,
  footer,
}: {
  audience: "reader" | "studio";
  content: GuideContent;
  footer?: ReactNode;
}) {
  const { lang } = useI18n();
  const id = lang !== "en";
  const tabs = [
    {
      key: "reader" as const,
      href: "/panduan",
      label: id ? "Untuk Pembaca" : "For Readers",
    },
    {
      key: "studio" as const,
      href: "/panduan/studio",
      label: id ? "Untuk Studio" : "For the Studio",
    },
  ];
  return (
    <div className="w-full py-8 sm:py-12">
      <PageHeader title={content.title} sub={content.subtitle} />
      <nav
        aria-label={id ? "Pilih panduan" : "Choose a guide"}
        className="mt-6 flex flex-wrap gap-2"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={audience === tab.key ? "page" : undefined}
            className={
              audience === tab.key ? "aks-pill aks-pill-active" : "aks-pill"
            }
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <div className="mt-10 grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14">
        <nav
          aria-label={content.title}
          className="lg:sticky lg:top-24 lg:self-start"
        >
          <p className="aks-stat-label">{id ? "Daftar isi" : "Contents"}</p>
          <ol className="mt-3 grid grid-cols-2 gap-x-6 border-t border-ink/10 dark:border-white/10 lg:grid-cols-1">
            {content.sections.map((section, i) => (
              <li
                key={section.id}
                className="border-b border-ink/[0.07] dark:border-white/[0.07]"
              >
                <a
                  href={`#${section.id}`}
                  className="group flex min-h-[44px] items-baseline gap-2.5 px-1 py-2 text-sm font-medium text-ink/75 transition-colors hover:bg-ink/[0.03] hover:text-ice-deep dark:text-white/75 dark:hover:bg-white/[0.04] dark:hover:text-ice-bright"
                >
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-xs font-semibold tabular-nums text-ink/40 dark:text-white/40"
                  >
                    {`${String(i + 1).padStart(2, "0")} `}
                  </span>
                  <span className="min-w-0 break-words underline-offset-4 group-hover:underline">
                    {section.title}
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0">
          {content.sections.map((section, i) => (
            <section
              key={section.id}
              id={section.id}
              className={`${i === 0 ? "" : "mt-14 border-t border-ink/10 pt-10 dark:border-white/10"} scroll-mt-24`}
            >
              <h2 className="aks-section-title">
                <span
                  aria-hidden="true"
                  className="mr-3 align-middle font-body text-[13px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright"
                >
                  {`${String(i + 1).padStart(2, "0")} `}
                </span>
                {section.title}
              </h2>
              {section.intro && (
                <p className="mt-3 max-w-4xl text-[15px] leading-[1.75] text-ink/75 dark:text-white/75">
                  {section.intro}
                </p>
              )}
              {section.bullets && (
                <ul className="mt-4 max-w-4xl space-y-3">
                  {section.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className="flex gap-3 text-[15px] leading-[1.75] text-ink/85 dark:text-white/85"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-[13px] h-px w-4 shrink-0 bg-ink/30 dark:bg-white/35"
                      />
                      <span className="min-w-0">{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
              {section.rows && (
                <dl className="mt-5 border-t border-ink/10 dark:border-white/10">
                  {section.rows.map((row) => (
                    <div
                      key={row.keys}
                      className="flex items-baseline gap-4 border-b border-ink/[0.07] py-3 dark:border-white/[0.07]"
                    >
                      <dt className="w-36 shrink-0 max-sm:w-24">
                        <kbd className="inline-block rounded-sm border border-ink/15 bg-ink/[0.03] px-2 py-0.5 font-mono text-[13px] font-semibold text-ink dark:border-white/20 dark:bg-white/[0.06] dark:text-white">
                          {row.keys}
                        </kbd>
                      </dt>
                      <dd className="min-w-0 flex-1 text-sm leading-6 text-ink/85 dark:text-white/85">
                        {row.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          ))}
          {footer}
        </div>
      </div>
    </div>
  );
}
