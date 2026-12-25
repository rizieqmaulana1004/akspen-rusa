import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabNewNovel");

import { StudioNewNovelClient } from "@/components/StudioNovelsClient";

export default function StudioNewNovelPage() {
  return <StudioNewNovelClient />;
}
