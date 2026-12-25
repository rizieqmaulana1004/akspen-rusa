// AKSPEN RUSA logo: transparent emblem supplied by Rizieq
// (shield, pen nib, feather, open book, Indonesia map), embedded
// as a palette-optimized PNG data URI (lib/logoImage.ts) because
// the GitHub snapshot push is UTF-8-only. The emblem already
// carries the AKSPEN RUSA lettering; the wordmark beside it keeps
// the AKSPEN RUSA navbar proportions readable at small sizes.
// object-contain everywhere: the 340x380 emblem is never stretched.
import { LOGO_DATA_URI } from "@/lib/logoImage";

export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    // Emblem navy transparan: di dark mode diberi alas putih
    // membulat supaya tetap kebaca di navbar/footer/sidebar/auth.
    <span
      className={`inline-flex shrink-0 items-center justify-center dark:rounded-full dark:bg-white dark:p-[3px] dark:shadow-[0_1px_6px_rgba(0,0,0,0.35)] ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={LOGO_DATA_URI}
        alt="AKSPEN RUSA"
        width={340}
        height={380}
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
