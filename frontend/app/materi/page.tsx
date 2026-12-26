import type { Metadata } from "next";
import { AkspenMateri } from "@/components/AkspenMateri";

export const metadata: Metadata = {
  title: "Materi · AKSPEN RUSA",
  description:
    "Materi kepenulisan dan bahasa AKSPEN RUSA: baca artikel, tes pemahaman, lalu praktik.",
  alternates: { canonical: "/materi" },
};

export default function MateriPage() {
  return <AkspenMateri />;
}
