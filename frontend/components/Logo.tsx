// AKSPEN RUSA logo: transparent emblem supplied by Rizieq
// (shield, pen nib, feather, open book, Indonesia map). The
// palette-optimized PNG stays embedded server-side
// (lib/logoImage.ts, GitHub snapshot push is UTF-8-only) and is
// served cacheable at /logo-akspen; the client never carries
// the 64 kB base64 in JS/HTML again. The emblem already
// carries the AKSPEN RUSA lettering; the wordmark beside it keeps
// the AKSPEN RUSA navbar proportions readable at small sizes.
// object-contain everywhere: the 409x456 emblem is never stretched.
// No backing fill/circle in any theme: transparent emblem only.

export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    // Emblem transparan tanpa alas/fill bulatan di tema apa pun
    // (permintaan Rizieq 2026-12-26): logo ini saja apa adanya.
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-akspen"
        alt="AKSPEN RUSA"
        width={409}
        height={456}
        decoding="async"
        className="h-full w-full object-contain"
      />
    </span>
  );
}

export function LogoWordmark({ className = "text-[22px]" }: { className?: string }) {
  return (
    <span
      className={`whitespace-nowrap font-display font-bold leading-[1.15] tracking-[-0.02em] text-navy dark:text-white ${className}`}
    >
      AKSPEN <span className="text-ice-deep dark:text-ice-bright">RUSA</span>
    </span>
  );
}

export function Logo({
  markClassName = "h-10 w-10",
  wordmarkClassName = "text-[22px]",
  className = "",
}: {
  markClassName?: string;
  wordmarkClassName?: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex min-w-0 shrink-0 items-center gap-2 overflow-visible py-0.5 ${className}`}>
      <LogoMark className={markClassName} />
      <LogoWordmark className={wordmarkClassName} />
    </span>
  );
}
