// Tools Kepenulisan: simpan hasil sebagai catatan revisi di
// dokumen privat karya (kind "notes", pola Studio Sastra
// existing di lib/studio.ts). Satu dokumen "Catatan Revisi
// Tools Kepenulisan" per karya, hasil baru ditempel di bawah;
// naskah bab tidak pernah diubah dari sini.

import {
  createDocument,
  fetchDocument,
  fetchDocuments,
  patchDocument,
} from "./studio";
import { revisionNoteBody } from "./kepenulisanCore";

export * from "./kepenulisanCore";

export const REVISION_NOTE_TITLE = "Catatan Revisi Tools Kepenulisan";

export async function saveRevisionNote(input: {
  slug: string;
  toolName: string;
  chapterTitle: string;
  localSummary: string;
  aiReply: string;
}): Promise<{ documentId: string; created: boolean }> {
  const dateLabel = new Date().toLocaleDateString("id-ID", {
    day: "numeric", month: "long", year: "numeric",
  });
  const entry = revisionNoteBody({ ...input, dateLabel });
  const docs = await fetchDocuments(input.slug);
  const existing = docs.find(
    (d) => d.kind === "notes" && d.title === REVISION_NOTE_TITLE,
  );
  if (!existing) {
    const doc = await createDocument(input.slug, {
      kind: "notes",
      title: REVISION_NOTE_TITLE,
      body: `# ${REVISION_NOTE_TITLE}\n\n${entry}`,
    });
    return { documentId: doc.id, created: true };
  }
  const full = await fetchDocument(input.slug, existing.id);
  const body = `${full.body.replace(/\s+$/, "")}\n\n${entry}`;
  // Batas dokumen backend 200.000 karakter: tolak jujur,
  // jangan memotong catatan lama diam-diam.
  if (body.length > 200000) {
    throw new Error(
      "Catatan revisi karya ini sudah penuh. Arsipkan/rapikan dulu di Studio Sastra.",
    );
  }
  await patchDocument(input.slug, existing.id, { body });
  return { documentId: existing.id, created: false };
}
