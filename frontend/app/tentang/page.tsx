import { redirect } from "next/navigation";

// /tentang bukan halaman sendiri: pintu masuknya Home.
export default function TentangPage() {
  redirect("/tentang/home");
}
