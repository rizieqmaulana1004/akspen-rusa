"use client";

// Anti-copas AKSPEN RUSA: perlindungan kasual di sisi klien untuk
// seluruh halaman, KECUALI area admin (/admin), editor Studio
// (/studio/*, termasuk Studio Materi + Studio Sastra), dan wizard
// Novel AI (/novel-ai) agar admin dan penulis tetap bisa
// menyeleksi/menyalin teks yang sedang mereka edit/buat sendiri
// (Rizieq, 2026-12-26: di dalam editor kok tidak bisa di-select;
// bab hasil Novel AI memang buat disalin member).
//
// Yang diblokir di luar admin: salin/potong (copy/cut), menu klik
// kanan, seleksi teks, seret teks/gambar, dan pintasan Ctrl/Cmd+C/X.
// Kolom isian (input, textarea, contentEditable) selalu dikecualikan
// supaya member tetap bisa mengetik, mencari, dan mengedit tulisannya
// sendiri. Ini penghalang kasual saja, bukan keamanan sungguhan:
// teks yang sudah terkirim ke peramban tetap bisa diambil lewat cara
// teknis, jadi materi sensitif tetap harus dijaga di sisi server.

import { usePathname } from "next/navigation";
import { reportBehaviorSignal } from "@/lib/api";
import { useEffect, useRef, useState } from "react";

const PESAN = "Konten AKSPEN RUSA tidak bisa disalin. Silakan baca langsung di sini ya.";

function isExemptPath(pathname: string): boolean {
  return /^\/(?:(?:id|en)\/)?(?:admin|studio|novel-ai)(?:\/|$)/.test(pathname);
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  // Target event sering elemen anak di dalam editor/kolom isian:
  // cek leluhurnya juga, bukan cuma elemen persisnya.
  if (target.closest('input, textarea, select, [contenteditable="true"], [data-allow-select]')) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function AntiCopas() {
  const pathname = usePathname() ?? "/";
  const exempt = isExemptPath(pathname);
  const [showNotice, setShowNotice] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (exempt) return;

    // Catat percobaan copas buat deteksi admin (hanya member
    // login yang tercatat server; tamu gagal diam-diam).
    // Dibatasi 1 laporan per 1,5 detik biar tidak spam.
    let lastReport = 0;
    const report = (kind: "copy_attempt" | "context_menu", target: EventTarget | null) => {
      const now = Date.now();
      if (now - lastReport < 1500) return;
      lastReport = now;
      const selection = window.getSelection()?.toString().trim() ?? "";
      const el = target instanceof HTMLElement ? target : null;
      const snippet = (selection || el?.closest("p,li,h1,h2,h3,article,section,div")?.textContent || "")
        .replace(/\s+/g, " ").trim().slice(0, 500);
      void reportBehaviorSignal(kind, undefined, {
        path: window.location.pathname,
        pageTitle: document.title.slice(0, 200),
        snippet,
      }).catch(() => undefined);
    };

    const notify = () => {
      setShowNotice(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setShowNotice(false), 2600);
    };

    const block = (event: Event) => {
      if (isEditable(event.target)) return;
      event.preventDefault();
      notify();
      report(event.type === "contextmenu" ? "context_menu" : "copy_attempt", event.target);
    };
    const blockQuiet = (event: Event) => {
      if (isEditable(event.target)) return;
      event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditable(event.target)) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "c" || key === "x") {
        event.preventDefault();
        notify();
        report("copy_attempt", event.target);
      }
    };

    document.addEventListener("copy", block);
    document.addEventListener("cut", block);
    document.addEventListener("contextmenu", block);
    document.addEventListener("selectstart", blockQuiet);
    document.addEventListener("dragstart", blockQuiet);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("selectstart", blockQuiet);
      document.removeEventListener("dragstart", blockQuiet);
      document.removeEventListener("keydown", onKeyDown);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [exempt]);

  if (exempt) return null;

  return (
    <>
      {/* Seleksi teks dimatikan di luar kolom isian. Disisipkan dari
          komponen ini supaya tidak perlu mengubah globals.css. */}
      <style>{`
        body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        input, textarea, select, [contenteditable="true"], [data-allow-select], [data-allow-select] * {
          -webkit-user-select: text; user-select: text; -webkit-touch-callout: default;
        }
      `}</style>
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 transition duration-300 lg:bottom-8 ${
          showNotice ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
        }`}
      >
        <p className="max-w-md rounded-full border border-ink/10 bg-white px-4 py-2.5 text-center text-[13px] font-semibold leading-5 text-ink shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface dark:text-white">
          {PESAN}
        </p>
      </div>
    </>
  );
}
