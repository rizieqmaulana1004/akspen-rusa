import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabMarketplaceJob");

import { JobDetailClient } from "@/components/JobDetailClient";

interface JobPageProps {
  params: Promise<{ id: string }>;
}

export default async function JobPage({ params }: JobPageProps) {
  const { id } = await params;
  return <JobDetailClient jobId={id} />;
}
