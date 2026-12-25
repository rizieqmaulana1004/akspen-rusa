import { redirect } from "next/navigation";

// Panel admin AKSPEN RUSA pindah ke /admin (Rizieq, 2026-12-25);
// route lama ini redirect ke sana.
export default function BankDataRedirect() {
  redirect("/admin");
}
