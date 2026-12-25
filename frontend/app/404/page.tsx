import { pageTitle } from "@/lib/pageTitle";
import NotFound from "../not-found";

// Rewrite target for middleware's real-404 chapter URLs; renders
// the same branded not-found UI as app/not-found.tsx.
export const generateMetadata = () => pageTitle("pageNotFoundTitle");

export default function NotFoundPage() {
  return <NotFound />;
}
