import { ReadingListDetailClient } from "@/components/ReadingListDetailClient";

// One reading list (koleksi baca, 000065). Public lists are shareable
// by link; private lists resolve only for the owner (backend 404s
// otherwise). Client-fetched so the owner's token can ride along.
export default async function ReadingListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReadingListDetailClient id={id} />;
}
