import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabIllustratorStudio");

import { StudioIllustratorClient } from "@/components/StudioIllustratorClient";

export default function StudioIllustratorPage() {
  return <StudioIllustratorClient />;
}
