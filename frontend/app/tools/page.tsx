import type { Metadata } from "next";
import { ToolsIndex } from "@/components/ToolsRegistry";

export const metadata: Metadata = {
  title: "Tools Belajar · AKSPEN RUSA",
  description:
    "Tanya AI, KBBI, tesaurus, kamus bahasa dunia, kosakata sastra, kamus istilah, cek ejaan, dan tools latihan menulis AKSPEN RUSA.",
  alternates: { canonical: "/tools" },
};

export default function ToolsPage() {
  return <ToolsIndex />;
}
