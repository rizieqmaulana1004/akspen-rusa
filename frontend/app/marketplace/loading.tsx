// Route skeleton shaped like the job board, shown while the
// segment loads instead of a logo-only wait.
import { serverDict } from "@/lib/pageTitle";

export default async function MarketplaceLoading() {
  const label = (await serverDict()).loadingMarketplace;
  return (
    <div role="status" aria-label={label} aria-busy="true" className="py-8 sm:py-10">
      <div aria-hidden="true" className="aks-skeleton h-10 w-64 max-w-full" />
      <div aria-hidden="true" className="aks-skeleton mt-3 h-4 w-2/3 max-w-xl" />
      <div aria-hidden="true" className="mt-8 grid gap-x-8 gap-y-6 md:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aks-skeleton h-52" />
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
