import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabVoiceStudio");

import { StudioVoiceClient } from "@/components/StudioVoiceClient";

export default function StudioVoicePage() {
  return <StudioVoiceClient />;
}
