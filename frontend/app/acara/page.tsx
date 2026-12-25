import { Suspense } from "react";
import { EventsClient } from "@/components/EventsClient";
import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("navEvents");

export default function AcaraPage() {
  // Suspense boundary for useSearchParams (?event=<id> deep link).
  return (
    <Suspense>
      <EventsClient />
    </Suspense>
  );
}
