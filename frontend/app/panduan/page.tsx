import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("navGuide");

import { ReaderGuideClient } from "@/components/ReaderGuideClient";

// Reader guide: reading, coins, check-in streak, library, gifts.
// The writer manual lives at /panduan/studio.
export default function PanduanPage() {
  return <ReaderGuideClient />;
}
