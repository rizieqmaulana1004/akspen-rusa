// AKSPEN RUSA logo: text monogram "AR" in a flat navy rounded
// square + "AKSPEN RUSA" wordmark (navy/white identity, no
// gradients). Dark mode: the square lightens to bright navy so it
// stays visible on graphite; the letters stay white.

// Legacy Novelovia mark paths, kept only because the OG/PWA icon
// routes and ShareNovel still import them; the visible logo no
// longer uses them. Remove once those surfaces get AR icons.
export const LOGO_LEFT_PATH =
  "M5 15 C21 11 37 15 49 27 C59 37 67 50 75 65 C62 50 48 34 36 27 C30 24 26 23 23 23 L23 75 C31 72 39 70 47 70 L8 91 L8 20 C7 18 6 16 5 15 Z";
export const LOGO_RIGHT_PATH =
  "M51 38 C57 23 72 15 92 15 L92 91 C77 91 63 85 53 73 C45 63 38 55 33 46 C44 57 56 71 66 78 C70 81 73 82 77 82 L77 29 C68 29 59 32 51 38 Z";

export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      role="img"
      aria-label="AKSPEN RUSA"
      className={`shrink-0 ${className}`}
    >
      <rect width="100" height="100" rx="22" className="fill-navy dark:fill-ice" />
      <text
        x="50"
        y="52"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#ffffff"
        fontSize="44"
        fontWeight="800"
        letterSpacing="-1"
        fontFamily="var(--font-body), 'Plus Jakarta Sans', system-ui, sans-serif"
      >
        AR
      </text>
    </svg>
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
  markClassName = "h-8 w-8",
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
