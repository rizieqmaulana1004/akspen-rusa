import { redirect } from "next/navigation";

// URL lama landing satu halaman: pindah ke struktur baru
// /tentang/home (bookmark/tautan lama tetap sampai).
export default function TentangKamiPage() {
  redirect("/tentang/home");
}
