import { NovelNotFound } from "@/components/NovelDetailClient";

// Real 404 (status + branded UI) for an unknown novel slug,
// instead of a 200 page that merely says "not found". The status
// code is shown above the shared not-found block, matching the
// root 404 page; NovelNotFound's own vertical margin is tightened
// so code and headline read as one unit.
export default function NovelDetailNotFound() {
  return (
    <div className="mx-auto max-w-lg pb-16 pt-16 [&>.aks-empty]:!my-0 [&>.aks-empty]:border-y-0 [&>.aks-empty]:pt-3">
      <p
        aria-hidden="true"
        className="font-reader text-[64px] font-bold leading-none tracking-tight text-ice-deep dark:text-ice-bright"
      >
        404
      </p>
      <NovelNotFound />
    </div>
  );
}
