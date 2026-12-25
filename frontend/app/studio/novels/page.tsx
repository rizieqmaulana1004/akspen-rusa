import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("studioNovelsTitle");

import { StudioNovelsClient } from "@/components/StudioNovelsClient";

export default function StudioNovelsPage() {
  return <StudioNovelsClient />;
}
