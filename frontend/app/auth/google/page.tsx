import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabLogin");

import { GoogleAuthClient } from "@/components/GoogleAuthClient";

export default function GoogleAuthPage() {
  return <GoogleAuthClient />;
}
