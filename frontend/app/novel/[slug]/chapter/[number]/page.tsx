import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReaderClient } from "@/components/ReaderClient";

interface ChapterPageProps {
  params: Promise<{ slug: string; number: string }>;
}

// No API fetch for metadata: generateMetadata used to await the
// full novel detail (novel + chapter list) before the reader shell
// could stream, adding a whole API round-trip (plus retries when
// the API was slow) in front of every chapter open — for a title
// the client replaces with the real novel/chapter title as soon as
// the segment loads, and follows the ACTIVE chapter from there.
// The reader is login-gated, so share/SEO value of a fetched
// title here was minimal next to the loading cost.
export async function generateMetadata({
  params,
}: ChapterPageProps): Promise<Metadata> {
  const { number } = await params;
  // Validate here, before the shell streams: notFound() in the
  // page component lands after the loading shell has flushed and
  // degrades to a soft-404 (200). Metadata resolves first, so
  // invalid chapter numbers get a real 404 status.
  if (!/^[1-9]\d*$/.test(number)) notFound();
  return { title: `Bab ${number} — AKSPEN RUSA` };
}

export default async function ChapterPage({ params }: ChapterPageProps) {
  const { slug, number } = await params;
  // Strict chapter numbers only: "abc", "0", "-1", "1.5", "1x" are a
  // 404, not a silent redirect to chapter 1.
  if (!/^[1-9]\d*$/.test(number)) notFound();
  // Key by slug only: infinite scroll rewrites the chapter number
  // in the URL via replaceState, and the reader must survive that
  // param change with its appended segments intact instead of
  // remounting into a fresh initial load.
  return (
    <ReaderClient
      key={slug}
      slug={slug}
      number={Number.parseInt(number, 10)}
    />
  );
}
