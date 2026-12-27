"use client";

// Splash pembuka AKSPEN RUSA: emblem asli (/pwa-icon/512) tampil
// sebagai potongan-potongan clip-path yang berkumpul jadi satu,
// lalu tulisan AKSPEN RUSA muncul, overlay hilang ~2,1 detik.
// Sekali per sesi (sessionStorage, dijaga skrip inline di
// app/layout.tsx sebelum paint pertama supaya tidak berkedip),
// prefers-reduced-motion = tidak tampil sama sekali, dan
// pointer-events none supaya tidak pernah menghalangi klik.

import { useEffect, useState } from "react";

export const SPLASH_SESSION_KEY = "akspen-splash-shown";

// Potongan emblem: polygon menutupi kotak penuh, tiap potongan
// datang dari arah berbeda (--dx/--dy/--rot) lalu menyatu.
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

// Latar splash = permukaan popup AKSPEN: transparan 70% +
// blur kuat mengikuti tema (terang putih, gelap graphite),
// bukan blok navy. Nilai sama persis .aks-modal-panel di
// globals.css supaya splash dan popup satu bahasa visual.
const SPLASH_CSS = `
.akspen-splash{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgb(255 255 255 / 0.7);-webkit-backdrop-filter:blur(64px) saturate(1.6) brightness(1.12);backdrop-filter:blur(64px) saturate(1.6) brightness(1.12);pointer-events:none;animation:akspen-splash-out .35s ease-in 1.75s both}
html.dark .akspen-splash{background:rgb(24 28 36 / 0.7);-webkit-backdrop-filter:blur(64px) saturate(1.3) brightness(0.58);backdrop-filter:blur(64px) saturate(1.3) brightness(0.58)}
html.akspen-splash-done .akspen-splash{display:none}
.akspen-splash-piece{position:absolute;inset:0;animation:akspen-splash-piece .95s cubic-bezier(.22,1,.36,1) both}
.akspen-splash-word{animation:akspen-splash-word .55s ease-out 1.05s both}
@keyframes akspen-splash-piece{from{opacity:0;transform:translate(var(--dx),var(--dy)) rotate(var(--rot)) scale(.82)}to{opacity:1;transform:translate(0,0) rotate(0deg) scale(1)}}
@keyframes akspen-splash-word{from{opacity:0;transform:translateY(10px);letter-spacing:.34em}to{opacity:1;transform:translateY(0);letter-spacing:.18em}}
@keyframes akspen-splash-out{to{opacity:0;visibility:hidden}}
@media (prefers-reduced-motion:reduce){.akspen-splash{display:none}}
`;

export function PwaSplash() {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SPLASH_SESSION_KEY) === "1") {
        setGone(true);
        return;
      }
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {
      // Storage diblokir: splash tetap jalan sekali ini saja.
    }
    const timer = window.setTimeout(() => setGone(true), 2150);
    return () => window.clearTimeout(timer);
  }, []);

  if (gone) return null;
  return (
    <div className="akspen-splash" aria-hidden="true">
      <style>{SPLASH_CSS}</style>
      <div className="grid justify-items-center gap-5 px-6 text-center">
        <div className="relative aspect-square w-[min(46vw,220px)]">
          {PIECES.map((piece) => (
            <div
              key={piece.clip}
              className="akspen-splash-piece"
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
                src="/pwa-icon/512"
                alt=""
                draggable={false}
                className="h-full w-full object-contain"
              />
            </div>
          ))}
        </div>
        <p className="akspen-splash-word font-display text-[22px] font-bold text-ink dark:text-white sm:text-[26px]">
          AKSPEN <span className="text-ice dark:text-ice-bright">RUSA</span>
        </p>
      </div>
    </div>
  );
}
