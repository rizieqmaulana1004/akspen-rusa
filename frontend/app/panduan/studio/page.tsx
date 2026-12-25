import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("navGuide");

import { DocsClient } from "@/components/DocsClient";

// Writer guide: editor shortcuts, symbol commands, dialogue comma
// trigger, story bible, markdown, always-on typewriter, publishing.
export default function PanduanStudioPage() {
  return <DocsClient />;
}
