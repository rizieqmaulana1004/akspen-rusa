import { redirect } from "next/navigation";
import { withLocale } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";

// English alias for the documentation page.
export default async function DocsPage() {
  redirect(withLocale("/panduan", await serverLanguage()));
}
