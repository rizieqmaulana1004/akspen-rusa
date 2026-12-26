import { redirect } from "next/navigation";

// Login pihak ketiga sudah dihapus; tautan lama kembali ke masuk email.
export default function LegacyAuthPage() {
  redirect("/login");
}
