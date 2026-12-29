"use client";

// Legal: satu halaman /legal memuat semua dokumen sebagai
// accordion. Syarat & Ketentuan dan Kebijakan Privasi juga
// punya halaman publik tersendiri (/syarat-ketentuan,
// /privasi, URL Google OAuth branding) dengan isi yang sama
// persis (sumber tunggal lib/akspenPolicy); deep-link lama
// /legal/terms dan /legal/privacy redirect ke sana, sedangkan
// /legal/dmca dan /legal/community ke /legal#<doc>.

import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { useI18n, type Dict } from "@/lib/i18n";
import { AccordionPanel, PageHeader } from "@/components/UiPrimitives";
import {
  LEGAL_CONTENT,
  LEGAL_DOCS,
  LEGAL_UPDATED,
  isLegalDocId,
  type LegalDocId,
} from "@/lib/legalContent";

const DOC_LABEL_KEY: Record<LegalDocId, keyof Dict> = {
  terms: "legalTerms",
  privacy: "legalPrivacy",
  dmca: "legalDmca",
  community: "legalCommunity",
};

/**
 * Satu link "Legal" untuk footer ramping (staff/reader).
 * Footer utama memasukkan link yang sama ke baris link-nya.
 */
export function LegalLinks({ className = "" }: { className?: string }) {
  const { lang } = useI18n();
  return (
    <Link
      href="/legal"
      aria-label={lang === "en" ? "Legal documents" : "Dokumen hukum"}
      className={`inline-flex min-h-[44px] items-center text-sm font-medium text-ink/70 transition-colors hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright ${className}`}
    >
      Legal
    </Link>
  );
}

/**
 * Halaman Legal (/legal): semua dokumen dalam satu accordion.
 * Dokumen pertama terbuka; hash #terms/#privacy/#dmca/#community
 * (termasuk redirect deep-link lama) membuka dokumen tujuannya.
 */
export function LegalIndex() {
  const { t, lang } = useI18n();
  const id = lang !== "en";
  const [open, setOpen] = useState<LegalDocId | "">(LEGAL_DOCS[0]);

  useEffect(() => {
    const applyHash = () => {
      const hash = window.location.hash.replace(/^#/, "");
      // Anchor yang sah: #terms (dokumen) dan #legal-terms-3
      // (bagian di daftar isi). Keduanya membuka dokumennya;
      // anchor bagian menggulir ke bagiannya, bukan ke atas.
      const bagian = /^legal-(terms|privacy|dmca|community)-\d+$/.exec(hash);
      const doc = isLegalDocId(hash) ? hash : bagian?.[1];
      if (!doc || !isLegalDocId(doc)) return;
      setOpen(doc);
      // Tunggu accordion terbuka sebelum scroll ke tujuannya.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document
            .getElementById(bagian ? hash : `legal-${doc}`)
            ?.scrollIntoView({ block: "start" });
        });
      });
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  const toggle = (doc: LegalDocId) => {
    const next = open === doc ? null : doc;
    if (next) {
      setOpen(next);
      window.history.replaceState(null, "", `#${next}`);
    } else {
      // Semua tertutup boleh; hash dibersihkan supaya refresh
      // tidak membuka lagi dokumen yang baru ditutup.
      setOpen("");
      window.history.replaceState(null, "", window.location.pathname);
    }
  };

  return (
    <div className="py-8 sm:py-12">
      <PageHeader
        title="Legal"
        sub={
          id
            ? "Syarat & Ketentuan, Kebijakan Privasi, DMCA & Hak Cipta, dan Pedoman Komunitas. Versi di halaman ini yang sedang berlaku."
            : "AKSPEN RUSA's Terms of Service, Privacy Policy, DMCA & Copyright, and Community Guidelines — the version shown here is the one currently in force."
        }
      />
      <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        Halaman tersendiri: <Link href="/syarat-ketentuan" className="font-semibold underline">Syarat &amp; Ketentuan</Link> dan <Link href="/privasi" className="font-semibold underline">Kebijakan Privasi</Link>. Sumber data dan lisensi dataset ada di <Link href="/kredit-lisensi" className="font-semibold underline">Kredit dan Lisensi</Link>.
      </p>
      <div className="mt-2">
        {LEGAL_DOCS.map((doc, i) => {
          const document_ = LEGAL_CONTENT.id[doc];
          const isOpen = open === doc;
          return (
            <section
              key={doc}
              id={`legal-${doc}`}
              className="scroll-mt-24 border-b border-ink/[0.07] dark:border-white/[0.07]"
            >
              <h2>
                <button
                  type="button"
                  onClick={() => toggle(doc)}
                  aria-expanded={isOpen}
                  aria-controls={`legal-panel-${doc}`}
                  className="group flex min-h-[44px] w-full items-baseline gap-4 px-1 py-5 text-left transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                >
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-[13px] font-semibold tabular-nums text-ice-deep dark:text-ice-bright"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-reader text-[22px] font-bold leading-tight text-ink underline-offset-4 group-hover:underline dark:text-white">
                      {String(t[DOC_LABEL_KEY[doc]])}
                    </span>
                    <span className="aks-caption mt-1 block tabular-nums">
                      {`${t.legalUpdated}: ${LEGAL_UPDATED}`}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`shrink-0 text-ink/40 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:text-white/40 ${isOpen ? "rotate-180" : ""}`}
                  >
                    ⌄
                  </span>
                </button>
              </h2>
              <AccordionPanel
                open={isOpen}
                id={`legal-panel-${doc}`}
                className="max-w-3xl px-1 pb-8 sm:pl-10"
              >
                  <p className="max-w-3xl font-reader text-[17px] leading-[1.8] text-ink/90 dark:text-white/90">
                    {document_.intro}
                  </p>
                  <nav
                    aria-label={`Daftar isi ${document_.title}`}
                    className="mt-6 max-w-3xl border-y border-ink/10 py-4 dark:border-white/10"
                  >
                    <p className="aks-stat-label">Daftar isi</p>
                    <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
                      {document_.sections.map((section, s) => (
                        <li key={section.heading}>
                          <a
                            href={`#legal-${doc}-${s + 1}`}
                            className="flex min-h-[44px] items-center gap-2.5 py-1 text-sm font-medium text-ink/75 underline-offset-4 transition-colors hover:text-ice-deep hover:underline dark:text-white/75 dark:hover:text-ice-bright"
                          >
                            <span
                              aria-hidden="true"
                              className="shrink-0 text-xs font-semibold tabular-nums text-ink/40 dark:text-white/40"
                            >
                              {String(s + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0">
                              {section.heading.replace(/^\d+\.\s*/, "")}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ol>
                  </nav>
                  {document_.sections.map((section, s) => (
                    <div
                      key={section.heading}
                      id={`legal-${doc}-${s + 1}`}
                      className="mt-9 scroll-mt-24"
                    >
                      <h3 className="aks-section-title">
                        {section.heading}
                      </h3>
                      {section.paragraphs.map((paragraph, j) => (
                        <p
                          key={j}
                          className="mt-3 max-w-3xl text-[15px] leading-[1.85] text-ink/85 [hyphens:auto] [text-align:justify] dark:text-white/85"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  ))}
              </AccordionPanel>
            </section>
          );
        })}
      </div>
    </div>
  );
}
