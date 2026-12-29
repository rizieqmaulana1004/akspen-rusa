import { Suspense } from "react";
import { GoogleAuthClient } from "@/components/GoogleAuthClient";
import { PageLoader } from "@/components/LogoLoader";

// Penukar kode sekali pakai dari callback Google
// (?code=...&next=...). Client component membaca
// useSearchParams di dalam Suspense; force-dynamic supaya SSR
// tidak hanya mengirim fallback (pola /login dan /register).
export const dynamic = "force-dynamic";

export default function GoogleAuthPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <GoogleAuthClient />
    </Suspense>
  );
}
