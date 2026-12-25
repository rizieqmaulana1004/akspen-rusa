import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabCoins");

import { CoinsClient } from "@/components/CoinsClient";

export default function CoinsPage() {
  return <CoinsClient />;
}
