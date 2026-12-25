import type { Metadata } from "next";
import { PraktikClient } from "@/components/PraktikClient";

export const metadata: Metadata = {
  title: "Ujian Praktik — AKSPEN RUSA",
  description: "Kumpulan Ujian Praktik dari materi AKSPEN RUSA.",
};

export default function PraktikPage() {
  return <PraktikClient />;
}
