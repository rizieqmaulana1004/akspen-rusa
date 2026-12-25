import type { Metadata } from "next";
import { AkspenMateri } from "@/components/AkspenMateri";

export const metadata: Metadata = {
  title: "Materi Menulis · AKSPEN RUSA",
  description:
    "Materi kepenulisan AKSPEN RUSA: POV ruangan, dialog natural, dialog aksi dan dialog tag, serta deskripsi.",
};

export default function MateriPage() {
  return <AkspenMateri />;
}
