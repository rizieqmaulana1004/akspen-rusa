import { pageTitle } from "@/lib/pageTitle";
import type { ReactNode } from "react";

export const generateMetadata = () => pageTitle("navAdmin");

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
