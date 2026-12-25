// Route skeleton shaped like the novel manager, shown while the
// segment loads instead of a logo-only wait.
import { serverDict } from "@/lib/pageTitle";

export default async function StudioNovelLoading() {
  const label = (await serverDict()).loadingManageNovel;
  return (
    <div role="status" aria-label={label} aria-busy="true" className="pb-4">
      <div aria-hidden="true" className="aks-skeleton h-9 w-72 max-w-full" />
      <div aria-hidden="true" className="mt-6 space-y-4">
        <div className="aks-skeleton h-40" />
        <div className="aks-skeleton h-40" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
