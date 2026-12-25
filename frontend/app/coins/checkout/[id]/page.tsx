import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabCheckout");

import { SandboxCheckoutClient } from "@/components/SandboxCheckoutClient";

export default async function CoinCheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SandboxCheckoutClient orderId={decodeURIComponent(id)} />;
}
