import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("plag.title");

import { PlagiarismAdminSection } from "@/components/PlagiarismAdminSection";

// Staff plagiarism queue (Moderasi → Plagiarisme). Own route like
// /admin/users and /admin/hero; the section component carries the
// AdminGuard + AdminShell, the API enforces staff access.
export default function AdminPlagiarismPage() {
  return <PlagiarismAdminSection />;
}
