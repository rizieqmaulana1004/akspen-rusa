import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabWriterStudio");

import { StudioHubClient } from "@/components/StudioHubClient";

// Writer studio, sejajar with editor/translator/illustrator/voice:
// same StudioShell, same section taxonomy. The Hub (/studio) is
// Ringkasan murni and no longer embeds the writer dashboard.
export default function StudioWriterPage() {
  return <StudioHubClient mode="writer" />;
}
