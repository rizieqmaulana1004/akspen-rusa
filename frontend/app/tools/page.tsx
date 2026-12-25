import type { Metadata } from "next";
import { ToolsBelajarClient } from "@/components/ToolsBelajarClient";

export const metadata: Metadata = {
  title: "Tools Belajar · AKSPEN RUSA",
  description:
    "Tanya AI pendamping belajar, cek KBBI, kata baku, sinonim, cek ejaan PUEBI/EYD, hitung kata, cek kata berulang, dan prompt latihan acak AKSPEN RUSA.",
};

export default function ToolsPage() {
  return <ToolsBelajarClient />;
}
