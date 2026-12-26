// Logo watermark AKSPEN RUSA (artwork siluet Rizieq 2026-12-26)
// sebagai CSS mask: bentuknya dari /watermark-logo (route
// cacheable, base64-nya tidak lagi ikut bundle JS), warnanya
// dari background elemen. Aturan warna Rizieq: mode terang blue
// navy, mode gelap ice blue keputihan. Di atas permukaan navy
// (hero Beranda) pakai varian "onNavy" yang selalu ice blue
// keputihan di kedua tema.
import type { CSSProperties } from "react";

const maskStyle: CSSProperties = {
  WebkitMaskImage: 'url("/watermark-logo")',
  maskImage: 'url("/watermark-logo")',
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
  WebkitMaskPosition: "center",
  maskPosition: "center",
  WebkitMaskSize: "contain",
  maskSize: "contain",
};

export function WatermarkLogo({
  className = "",
  onNavy = false,
}: {
  className?: string;
  onNavy?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      style={maskStyle}
      className={`block shrink-0 select-none ${
        onNavy ? "bg-[#DCEBFF]" : "bg-navy dark:bg-[#DCEBFF]"
      } ${className}`}
    />
  );
}
