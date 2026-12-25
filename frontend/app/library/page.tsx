import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("libraryTitle");

import { LibraryClient } from "@/components/LibraryClient";

// Saved books + last-read positions. Client component fetches via
// LibraryProvider after mount (auth lives in localStorage), so this
// renders/builds with the backend down; logged-out shows a login CTA.
export default function LibraryPage() {
  return <LibraryClient />;
}
