// Halaman kebijakan publik (/privasi dan /syarat-ketentuan):
// satu rangka untuk kedua dokumen supaya tampilannya selalu
// sama. Server component murni, bisa dibuka tanpa login
// (syarat Google OAuth branding), navy/putih di terang dan
// grafit di gelap, nyaman dibaca di HP maupun desktop.
// Isi dokumen ada di lib/akspenPolicy.ts.

import Link from "next/link";
import { POLICY_UPDATED, type PolicyDocument } from "@/lib/akspenPolicy";

function slugHeading(heading: string): string {
  return heading
    .toLocaleLowerCase("id")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const RELATED_LINKS = [
  { href: "/privasi", label: "Kebijakan Privasi" },
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
  { href: "/legal", label: "Dokumen Legal Lainnya" },
  { href: "/kredit-lisensi", label: "Kredit dan Lisensi" },
  { href: "/panduan#hubungi-kami", label: "Hubungi Kami" },
];

export function PolicyPage({
  document: doc,
  currentPath,
}: {
  document: PolicyDocument;
  currentPath: string;
}) {
  return (
    <div className="mx-auto w-full max-w-4xl pb-10 pt-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          {doc.title}
        </h1>
        <span
          aria-hidden="true"
          className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice"
        />
        <p className="mt-3 text-sm font-medium text-ink/55 dark:text-white/55">
          Terakhir diperbarui: {POLICY_UPDATED}
        </p>
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/80 dark:text-white/80">
          {doc.intro}
        </p>
      </header>

      <nav
        aria-label={`Daftar isi ${doc.title}`}
        className="mt-6 border-y border-ink/10 py-4 dark:border-white/10"
      >
        <p className="aks-stat-label">Daftar isi</p>
        <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
          {doc.sections.map((section, i) => (
            <li key={section.heading}>
              <a
                href={`#${slugHeading(section.heading)}`}
                className="flex min-h-[44px] items-center gap-2.5 py-1 text-sm font-medium text-ink/75 underline-offset-4 transition-colors hover:text-ice-deep hover:underline dark:text-white/75 dark:hover:text-ice-bright"
              >
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xs font-semibold tabular-nums text-ink/40 dark:text-white/40"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0">{section.heading}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-2">
        {doc.sections.map((section, i) => (
          <section
            key={section.heading}
            id={slugHeading(section.heading)}
            className="scroll-mt-24 border-b border-ink/[0.07] py-6 last:border-b-0 dark:border-white/[0.07] sm:py-7"
          >
            <h2 className="flex items-baseline gap-2.5 text-lg font-bold text-navy dark:text-white sm:text-xl">
              <span
                aria-hidden="true"
                className="shrink-0 text-sm font-semibold tabular-nums text-ice dark:text-ice-bright"
              >
                {i + 1}.
              </span>
              {section.heading}
            </h2>
            <div className="mt-3 space-y-3 sm:pl-8">
              {section.paragraphs.map((paragraph) => (
                <p
                  key={paragraph.slice(0, 48)}
                  className="max-w-3xl text-[15px] leading-7 text-ink/80 dark:text-white/80"
                >
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="max-w-3xl list-disc space-y-2 pl-5 text-[15px] leading-7 text-ink/80 marker:text-ice dark:text-white/80 dark:marker:text-ice-bright">
                  {section.bullets.map((bullet) => (
                    <li key={bullet.slice(0, 48)}>{bullet}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ))}
      </div>

      <nav
        aria-label="Dokumen terkait"
        className="mt-8 rounded-2xl bg-ice-soft px-5 py-5 dark:bg-graphite-surface"
      >
        <p className="aks-stat-label">Dokumen terkait</p>
        <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
          {RELATED_LINKS.filter((link) => link.href !== currentPath).map(
            (link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-flex min-h-[44px] items-center text-sm font-semibold text-ice-deep underline-offset-4 transition-colors hover:underline dark:text-ice-bright"
                >
                  {link.label}
                </Link>
              </li>
            ),
          )}
        </ul>
      </nav>
    </div>
  );
}
