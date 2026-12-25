import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabEditorStudio");

import { EditorStudioClient } from "@/components/EditorStudioClient";

// Editor studio shares the Translator frame, filtered to editor
// contracts only — same consistency rule as every role studio
// (Rizieq, 2026-12-24: jangan setengah-setengah).
export default function StudioEditorPage() {
  return <EditorStudioClient roleFilter="editor" />;
}
