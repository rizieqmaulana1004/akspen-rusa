import { Suspense } from "react";
import { CommunityClient } from "@/components/CommunityClient";
import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("post.title");

// Public community feed: guests read, posting asks for login.
// Suspense boundary for useSearchParams (?post=<id> deep link).
export default function KomunitasPage() {
  return (
    <Suspense>
      <CommunityClient />
    </Suspense>
  );
}
