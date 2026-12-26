"use client";

// Layout dua panduan yang terpisah: Panduan Belajar
// (/panduan) dan Panduan Editor Studio Sastra
// (/panduan/studio). Pemilih dua pill di atas menegaskan
// pemisahannya; isi masing-masing tidak dicampur.

import type { ReactNode } from "react";
import Link from "@/components/LocaleLink";
import { useI18n } from "@/lib/i18n";
import { PageHeader } from "@/components/UiPrimitives";

/** Render **tebal** sebaris pada butir panduan. */
function richText(text: string): ReactNode {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold text-ink dark:text-white">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}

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
  audience = "reader",
  content,
  footer,
}: {
  /** Panduan Belajar dan Panduan Editor adalah dua halaman terpisah. */
  audience?: "reader" | "studio";
  content: GuideContent;
  footer?: ReactNode;
}) {
  const { lang } = useI18n();
  const id = lang !== "en";
  const guides = [
    {
      key: "reader" as const,
      href: "/panduan",
      label: id ? "Panduan Belajar" : "Learning Guide",
    },
    {
      key: "studio" as const,
      href: "/panduan/studio",
      label: id ? "Panduan Editor" : "Editor Guide",
    },
  ];
  return (
    <div className="w-full py-8 sm:py-12">
      <nav
        aria-label={id ? "Pilih panduan" : "Choose a guide"}
        className="mb-8 inline-flex max-w-full rounded-full border border-ink/10 bg-white/70 p-1 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/[0.06]"
      >
        {guides.map((guide) => {
          const active = guide.key === audience;
          return (
            <Link
              key={guide.key}
              href={guide.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition active:scale-[0.98] sm:px-5 ${
                active
                  ? "bg-navy text-white shadow-sm dark:bg-white dark:text-navy"
                  : "text-ink/65 hover:bg-ink/[0.04] hover:text-ice-deep dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-ice-bright"
              }`}
            >
              {guide.label}
            </Link>
          );
        })}
      </nav>
      <PageHeader title={content.title} sub={content.subtitle} />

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
                <p className="mt-3 max-w-3xl font-reader text-[17px] italic leading-[1.7] text-ink/75 dark:text-white/75">
                  {section.intro}
                </p>
              )}
              {section.bullets && (
                <ul className="mt-5 max-w-3xl space-y-4">
                  {section.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className="flex gap-3 text-[15px] leading-[1.8] text-ink/85 dark:text-white/85"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-[14px] h-px w-4 shrink-0 bg-ice-deep/50 dark:bg-ice-bright/50"
                      />
                      <span className="min-w-0">{richText(bullet)}</span>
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
