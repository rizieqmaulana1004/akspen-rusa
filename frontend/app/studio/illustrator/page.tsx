import { notFound } from "next/navigation";

// AKSPEN RUSA has no Editor/Translator/Illustrator/Voice Over
// creator roles and no marketplace/contracts surface (Rizieq,
// 2026-12-25: "role creator lainnya juga gada"). The inherited
// Novelovia route stays as a file (snapshot push cannot delete
// remote files) but serves the branded 404; members write in
// Studio Penulis (/studio/writer) only.
export default function StudioIllustratorPage() {
  notFound();
}
