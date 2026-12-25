// Route skeleton shaped like the contracts list, shown while the
// segment loads instead of a logo-only wait.
import { serverDict } from "@/lib/pageTitle";

export default async function ContractsLoading() {
  const label = (await serverDict()).loadingContracts;
  return (
    <div role="status" aria-label={label} aria-busy="true" className="py-8 sm:py-10">
      <div aria-hidden="true" className="aks-skeleton h-10 w-56 max-w-full" />
      <div aria-hidden="true" className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="border-t border-ink/10 pt-4 dark:border-white/10">
            <div className="aks-skeleton h-3.5 w-2/5" />
            <div className="aks-skeleton mt-3 h-6 w-4/5" />
            <div className="aks-skeleton mt-2.5 h-4 w-3/5" />
            <div className="mt-4 flex gap-7">
              <div className="aks-skeleton h-8 w-16" />
              <div className="aks-skeleton h-8 w-16" />
              <div className="aks-skeleton h-8 w-16" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
