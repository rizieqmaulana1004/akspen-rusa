import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("navStudio");

import { StudioHubClient } from "@/components/StudioHubClient";

// Studio hub: side-panel landing for every signed-in account
// (writer/editor/translator/illustrator/voice/reader). The editor
// and create-novel form open only from explicit actions there.
export default function StudioPage() {
  return <StudioHubClient />;
}
