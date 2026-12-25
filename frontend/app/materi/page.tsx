import type { Metadata } from "next";
import { AkspenMateri } from "@/components/AkspenMateri";

export const metadata: Metadata = {
  title: "Materi · AKSPEN RUSA",
  description:
    "Materi AKSPEN RUSA.",
};

export default function MateriPage() {
  return <AkspenMateri />;
}
