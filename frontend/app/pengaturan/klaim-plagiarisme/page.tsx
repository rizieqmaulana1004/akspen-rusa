import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("plag.myClaimsTitle");

import { PlagiarismMyClaims } from "@/components/PlagiarismClaim";

// "Klaim Saya": status of the signed-in author's plagiarism claims
// (GET /api/v1/me/plagiarism-claims), under Pengaturan.
export default function MyPlagiarismClaimsPage() {
  return <PlagiarismMyClaims />;
}
