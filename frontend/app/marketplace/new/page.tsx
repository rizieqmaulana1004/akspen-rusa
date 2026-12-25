import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("mpPostJob");

import { NewJobClient } from "@/components/NewJobClient";

export default function NewJobPage() {
  return <NewJobClient />;
}
