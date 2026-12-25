import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("verifyEmailTitle");

import { VerifyEmailClient } from "@/components/VerifyEmailClient";

export default function VerifyEmailPage() {
  return <VerifyEmailClient />;
}
