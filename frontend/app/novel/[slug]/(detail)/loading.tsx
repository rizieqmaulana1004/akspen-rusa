// Novel detail is SSR (novel + chapters from the API): while that
// streams in, show a skeleton shaped like the detail header +
// chapter list instead of a blank wait or a generic spinner, so a
// slow API reads as "loading this novel", honestly.
import { serverDict } from "@/lib/pageTitle";

export default async function NovelDetailLoading() {
  const label = (await serverDict()).loadingNovel;
  return (
    <div role="status" aria-label={label} aria-busy="true" className="pb-4 pt-6">
      <div className="border-b border-ink/10 pb-8 dark:border-white/10">
        <div className="flex flex-col gap-6 sm:flex-row sm:gap-8 lg:gap-10">
          <div aria-hidden="true" className="aks-skeleton aspect-[3/4] w-36 shrink-0 sm:w-60 lg:w-64" />
          <div aria-hidden="true" className="min-w-0 flex-1">
            <div className="aks-skeleton h-3.5 w-40" />
            <div className="aks-skeleton mt-4 h-10 w-4/5" />
            <div className="aks-skeleton mt-3 h-10 w-3/5" />
            <div className="aks-skeleton mt-5 h-4 w-48" />
            <div className="mt-6 flex gap-10 border-t border-ink/10 pt-5 dark:border-white/10">
              <div className="aks-skeleton h-10 w-20" />
              <div className="aks-skeleton h-10 w-20" />
              <div className="aks-skeleton h-10 w-20" />
            </div>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="mt-8 space-y-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aks-skeleton h-5 w-full max-w-xl" />
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
