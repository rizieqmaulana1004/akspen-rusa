import { redirect } from "next/navigation";

// Studio Nulis pribadi: tidak ada detail novel publik.
// Kelola judul, bab, editor, dan export dari Studio Nulis.
export default function StudioNovelPage() {
  redirect("/studio/writer");
}
