"use client";

// Halaman /unduh: unduh APK Android + instal dari browser (PWA).
// Latar matriks garis biru interaktif (canvas fixed, titik-titik
// grid menyebar menjauhi pointer/sentuhan lalu kembali dengan
// pegas), emblem pecah-menyatu sekali saat mount seperti splash,
// kartu kaca 70% mengikuti tema web (terang putih/navy, gelap
// graphite/navy terang). prefers-reduced-motion: matriks statis
// dan emblem tampil utuh tanpa animasi.

import { useEffect, useRef, useState } from "react";

// Potongan emblem sama seperti components/PwaSplash.tsx (PIECES):
// polygon menutupi kotak penuh, tiap potongan datang dari arah
// berbeda (--dx/--dy/--rot) lalu menyatu jadi emblem utuh.
const PIECES = [
  { clip: "polygon(0 0, 55% 0, 40% 38%, 0 30%)", dx: "-46px", dy: "-38px", rot: "-14deg", delay: "0ms" },
  { clip: "polygon(55% 0, 100% 0, 100% 28%, 72% 42%, 40% 38%)", dx: "52px", dy: "-42px", rot: "12deg", delay: "60ms" },
  { clip: "polygon(0 30%, 40% 38%, 34% 70%, 0 62%)", dx: "-58px", dy: "6px", rot: "10deg", delay: "120ms" },
  { clip: "polygon(40% 38%, 72% 42%, 66% 72%, 34% 70%)", dx: "10px", dy: "-54px", rot: "-8deg", delay: "90ms" },
  { clip: "polygon(72% 42%, 100% 28%, 100% 66%, 66% 72%)", dx: "60px", dy: "10px", rot: "-12deg", delay: "150ms" },
  { clip: "polygon(0 62%, 34% 70%, 30% 100%, 0 100%)", dx: "-44px", dy: "44px", rot: "12deg", delay: "180ms" },
  { clip: "polygon(34% 70%, 66% 72%, 62% 100%, 30% 100%)", dx: "-6px", dy: "58px", rot: "-10deg", delay: "210ms" },
  { clip: "polygon(66% 72%, 100% 66%, 100% 100%, 62% 100%)", dx: "50px", dy: "46px", rot: "14deg", delay: "240ms" },
] as const;

const UNDUH_CSS = `
.akspen-unduh-bg{background:#ffffff;color:#1b2740}
.dark .akspen-unduh-bg{background:#111113;color:#f4f4f5}
.akspen-unduh-card{background:transparent;border:none;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none}
.dark .akspen-unduh-card{background:transparent;border:none;box-shadow:none}
.akspen-unduh-title{color:#0a2350}.dark .akspen-unduh-title{color:#fff}
.akspen-unduh-accent{color:#2563c4}.dark .akspen-unduh-accent{color:#7dd3fc}
.akspen-unduh-sub{color:rgb(27 39 64/.68)}.dark .akspen-unduh-sub{color:rgb(255 255 255/.7)}
.akspen-unduh-body{color:rgb(27 39 64/.88)}.dark .akspen-unduh-body{color:rgb(255 255 255/.9)}
.akspen-unduh-muted{color:rgb(27 39 64/.68)}.dark .akspen-unduh-muted{color:rgb(255 255 255/.7)}
.akspen-unduh-faint{color:rgb(27 39 64/.62)}.dark .akspen-unduh-faint{color:rgb(255 255 255/.65)}
.akspen-unduh-fallback{border:1px solid rgb(10 42 94/.14);background:transparent;color:rgb(27 39 64/.88)}
.dark .akspen-unduh-fallback{border-color:rgb(255 255 255/.15);background:transparent;color:rgb(255 255 255/.85)}
.akspen-unduh-strong{color:#0a2350}.dark .akspen-unduh-strong{color:#fff}
.akspen-unduh-icon{color:#2563c4}.dark .akspen-unduh-icon{color:#7dd3fc}
.akspen-unduh-step{background:#2563c4;color:#fff}.dark .akspen-unduh-step{background:#38bdf8;color:#062033}
.akspen-unduh-bg .akspen-unduh-btn-primary{background:#0a2350;color:#fff}
.akspen-unduh-bg .akspen-unduh-btn-primary:hover{background:#123a7d;color:#fff}
.dark .akspen-unduh-bg .akspen-unduh-btn-primary{background:#38bdf8;color:#062033}
.dark .akspen-unduh-bg .akspen-unduh-btn-primary:hover{background:#7dd3fc;color:#062033}
.akspen-unduh-bg .akspen-unduh-btn-secondary{background:rgb(255 255 255/.75);border:1px solid rgb(10 42 94/.28);color:#0a2350}
.akspen-unduh-bg .akspen-unduh-btn-secondary:hover{border-color:#2563c4;color:#2563c4}
.dark .akspen-unduh-bg .akspen-unduh-btn-secondary{background:rgb(4 20 38/.45);border:1px solid rgb(255 255 255/.4);color:#fff}
.dark .akspen-unduh-bg .akspen-unduh-btn-secondary:hover{border-color:rgb(125 211 252/.8);color:#bae6fd}
.akspen-unduh-piece{position:absolute;inset:0;animation:akspen-unduh-piece .95s cubic-bezier(.22,1,.36,1) both}
@keyframes akspen-unduh-piece{from{opacity:0;transform:translate(var(--dx),var(--dy)) rotate(var(--rot)) scale(.82)}to{opacity:1;transform:translate(0,0) rotate(0deg) scale(1)}}
.akspen-unduh-rise{animation:akspen-unduh-rise .6s cubic-bezier(.22,1,.36,1) both}
@keyframes akspen-unduh-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
@media (prefers-reduced-motion:reduce){.akspen-unduh-piece,.akspen-unduh-rise{animation:none}}
`;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type MatrixPoint = { x: number; y: number; vx: number; vy: number };

// Matriks biru terang di atas navy gelap, persis contoh yang
// disetujui: titik-titik beterbangan pelan, garis menghubungkan
// titik berdekatan, hover/sentuhan membuat titik buyar menjauh.
function MatrixBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let width = 0;
    let height = 0;
    let points: MatrixPoint[] = [];
    const pointer = { x: -9999, y: -9999 };
    let raf = 0;
    let running = false;

    const build = () => {
      width = parent.clientWidth;
      height = parent.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(
        90,
        Math.min(280, Math.round((width * height) / 8000)),
      );
      points = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.7,
        vy: (Math.random() - 0.5) * 0.7,
      }));
    };

    const draw = () => {
      const dark = document.documentElement.classList.contains("dark");
      ctx.clearRect(0, 0, width, height);
      const linkDist = 110;
      ctx.lineWidth = 1.1;
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          const a = points[i];
          const b = points[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < linkDist) {
            ctx.strokeStyle = dark ? `rgb(56 189 248 / ${0.5 * (1 - dist / linkDist)})` : `rgb(37 99 196 / ${0.55 * (1 - dist / linkDist)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      ctx.fillStyle = dark ? "rgb(125 211 252 / 0.95)" : "rgb(37 99 196 / 0.9)";
      for (const p of points) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const step = () => {
      const radius = 120;
      for (const p of points) {
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01 && dist < radius) {
          p.x += (dx / dist) * 2.4;
          p.y += (dy / dist) * 2.4;
        }
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;
        p.x = Math.max(0, Math.min(width, p.x));
        p.y = Math.max(0, Math.min(height, p.y));
      }
      draw();
      raf = window.requestAnimationFrame(step);
    };

    const start = () => {
      if (running || reduced || document.hidden) return;
      running = true;
      raf = window.requestAnimationFrame(step);
    };
    const stop = () => {
      running = false;
      window.cancelAnimationFrame(raf);
    };
    const onPointerMove = (event: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
    };
    const onPointerLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    build();
    if (reduced) {
      draw();
    } else {
      start();
      window.addEventListener("pointermove", onPointerMove, {
        passive: true,
      });
      document.documentElement.addEventListener(
        "pointerleave",
        onPointerLeave,
      );
      document.addEventListener("visibilitychange", onVisibility);
    }
    const resizeObserver = new ResizeObserver(() => {
      build();
      if (reduced) draw();
    });
    resizeObserver.observe(parent);

    return () => {
      stop();
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener(
        "pointerleave",
        onPointerLeave,
      );
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0"
    />
  );
}

const STEPS = [
  {
    title: "Unduh APK",
    body: "Tekan tombol Unduh APK Android di atas, lalu tunggu unduhan selesai.",
  },
  {
    title: "Izinkan install dari browser",
    body: "Buka file yang terunduh. Kalau diminta, izinkan browser memasang aplikasi dari sumber ini.",
  },
  {
    title: "Buka AKSPEN RUSA dan masuk",
    body: "Setelah terpasang, buka aplikasinya dan masuk dengan akun kamu.",
  },
] as const;

export function UnduhClient() {
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean })
        .standalone === true;
    if (standalone) setInstalled(true);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredPrompt.current = event as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    const onInstalled = () => {
      deferredPrompt.current = null;
      setCanInstall(false);
      setInstalled(true);
      setShowFallback(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const installFromBrowser = async () => {
    const promptEvent = deferredPrompt.current;
    if (!promptEvent) {
      setShowFallback(true);
      return;
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      setShowFallback(true);
    } finally {
      deferredPrompt.current = null;
      setCanInstall(false);
    }
  };

  return (
    <div className="akspen-unduh-bg relative left-1/2 w-screen max-w-[100vw] -translate-x-1/2 overflow-hidden px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <style>{UNDUH_CSS}</style>
      <MatrixBackground />

      <div className="relative z-10 mx-auto w-[88%] max-w-[520px]">
        <section className="akspen-unduh-rise akspen-unduh-card rounded-3xl px-5 py-7 text-center sm:px-8 sm:py-9">
          <div
            aria-hidden="true"
            className="relative mx-auto aspect-square w-[min(30vw,118px)] drop-shadow-[0_10px_28px_rgba(37,99,196,0.28)]"
          >
            {PIECES.map((piece) => (
              <div
                key={piece.clip}
                className="akspen-unduh-piece"
                style={
                  {
                    clipPath: piece.clip,
                    animationDelay: piece.delay,
                    "--dx": piece.dx,
                    "--dy": piece.dy,
                    "--rot": piece.rot,
                  } as React.CSSProperties
                }
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logo-akspen"
                  alt=""
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </div>
            ))}
          </div>

          <h1 className="mt-4 font-display text-[28px] font-bold leading-tight tracking-[0.08em] akspen-unduh-title sm:text-[36px]">
            AKSPEN <span className="akspen-unduh-accent">RUSA</span>
          </h1>
          <p className="mt-2 text-[13px] font-semibold uppercase tracking-[0.14em] akspen-unduh-sub">
            Komunitas Aksara Pena Seluruh Indonesia
          </p>
          <p className="mx-auto mt-4 max-w-md text-lead akspen-unduh-body">
            Belajar kepenulisan dan bahasa, sekarang di HP kamu.
          </p>

          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <a
              href="/unduh/akspen-rusa.apk"
              download
              className="aks-btn-primary aks-btn-lg akspen-unduh-btn-primary"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3v12" />
                <path d="m7 11 5 5 5-5" />
                <path d="M4 21h16" />
              </svg>
              Unduh APK Android
            </a>
            {installed ? (
              <p className="aks-btn-secondary aks-btn-lg akspen-unduh-btn-secondary cursor-default">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0 text-emerald-300"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m4 12.5 5 5L20 6.5" />
                </svg>
                Sudah terinstal di perangkat ini
              </p>
            ) : (
              <button
                type="button"
                onClick={installFromBrowser}
                className="aks-btn-secondary aks-btn-lg akspen-unduh-btn-secondary"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="7" y="2.5" width="10" height="19" rx="2" />
                  <path d="M11 18.5h2" />
                </svg>
                Instal dari Browser
              </button>
            )}
          </div>
          <p className="mt-3.5 text-meta akspen-unduh-muted">
            Versi 0.1.2 · 1,8 MB · Bisa offline
          </p>

          {showFallback && !installed ? (
            <div
              aria-live="polite"
              className="mx-auto mt-6 max-w-md rounded-lg akspen-unduh-fallback px-4 py-3.5 text-left text-sm leading-6 "
            >
              <p>
                <strong className="font-semibold akspen-unduh-strong">
                  Android (Chrome):
                </strong>{" "}
                buka menu titik tiga di kanan atas, lalu pilih{" "}
                <strong className="font-semibold akspen-unduh-strong">
                  Instal aplikasi
                </strong>
                .
              </p>
              <p className="mt-1.5">
                <strong className="font-semibold akspen-unduh-strong">
                  iPhone (Safari):
                </strong>{" "}
                tekan tombol Bagikan (Share), lalu pilih{" "}
                <strong className="font-semibold akspen-unduh-strong">
                  Tambah ke Layar Utama
                </strong>
                .
              </p>
            </div>
          ) : null}
          {canInstall && !installed ? (
            <p className="mt-3 text-meta akspen-unduh-faint">
              Browser kamu siap memasang AKSPEN RUSA langsung dari halaman
              ini.
            </p>
          ) : null}
        </section>

        <section
          className="akspen-unduh-rise akspen-unduh-card mt-5 rounded-3xl px-5 py-6 sm:px-8"
          style={{ animationDelay: "120ms" }}
        >
          <h2 className="font-display text-[22px] font-bold akspen-unduh-title sm:text-[24px]">
            Cara install
          </h2>
          <ol className="mt-5 space-y-5">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full akspen-unduh-step text-sm font-bold"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 pt-1">
                  <h3 className="text-[15px] font-semibold leading-6 akspen-unduh-title">
                    {step.title}
                  </h3>
                  <p className="mt-0.5 text-sm leading-6 akspen-unduh-body">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div
          className="akspen-unduh-rise mt-5 grid gap-5 sm:grid-cols-2"
          style={{ animationDelay: "220ms" }}
        >
          <section className="akspen-unduh-card rounded-3xl px-5 py-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold akspen-unduh-strong">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5 shrink-0 akspen-unduh-icon"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m3 3 18 18" />
                <path d="M8.5 16.5a5 5 0 0 1 7 0" />
                <path d="M5 12.9a10 10 0 0 1 3.2-2.2M12 20h.01" />
                <path d="M19 12.9a10 10 0 0 0-8.2-3.7" />
              </svg>
              Tetap bisa belajar offline
            </h2>
            <p className="mt-2 text-sm leading-6 akspen-unduh-body">
              Tanpa koneksi, kamu tetap bisa membaca materi yang sudah
              tersimpan, menulis draft, dan latihan flashcard. Semuanya
              tersimpan di HP dan tersinkron lagi saat online.
            </p>
          </section>

          <section className="akspen-unduh-card rounded-3xl px-5 py-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold akspen-unduh-strong">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5 shrink-0 akspen-unduh-icon"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3 5 5.8v5.4c0 4.5 3 7.7 7 9.3 4-1.6 7-4.8 7-9.3V5.8L12 3Z" />
                <path d="m9 11.5 2.2 2.2L15.5 9.5" />
              </svg>
              Soal peringatan Play Protect
            </h2>
            <p className="mt-2 text-sm leading-6 akspen-unduh-body">
              Karena APK ini diunduh dari luar Play Store, Android mungkin
              menampilkan peringatan saat memasang. Itu wajar untuk aplikasi
              dari luar Play Store, pilih tetap install untuk melanjutkan.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
