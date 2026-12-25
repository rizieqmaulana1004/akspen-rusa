import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("navMarketplace");

import { MarketplaceClient } from "@/components/MarketplaceClient";

// Client component fetches after mount, so this renders/builds with the
// backend down (Fase 1 pattern).
export default function MarketplacePage() {
  return <MarketplaceClient />;
}
