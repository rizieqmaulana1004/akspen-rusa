// Voice-studio API extras: deliveries + recording-room meta
// (deadline, pronunciation notes, revision terms) in one party-only
// call. Kept out of lib/studio.ts so the voice worker owns it.
import { authFetch } from "./api";

export interface VoiceDelivery {
  id: string;
  chapterNumber: number;
  durationSeconds: number;
  status: "submitted" | "accepted" | "revision";
  revisionReason: string;
  revisionCount: number;
  releasedCoins: number;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface VoiceProjectMeta {
  deliveries: VoiceDelivery[];
  deadlineAt: string | null;
  pronunciationNotes: string;
  revisionsIncluded: number;
}

export async function fetchVoiceProjectMeta(
  projectId: string,
): Promise<VoiceProjectMeta> {
  const data = await authFetch<{
    deliveries?: {
      id: string;
      chapter_number: number;
      duration_seconds: number;
      status: VoiceDelivery["status"];
      revision_reason: string;
      revision_count?: number | null;
      released_coins: number;
      submitted_at: string;
      reviewed_at?: string | null;
    }[];
    deadline_at?: string | null;
    pronunciation_notes?: string;
    revisions_included?: number;
  }>(`/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/deliveries`);
  return {
    deliveries: (data.deliveries ?? []).map((d) => ({
      id: d.id,
      chapterNumber: d.chapter_number,
      durationSeconds: d.duration_seconds,
      status: d.status,
      revisionReason: d.revision_reason,
      revisionCount: d.revision_count ?? 0,
      releasedCoins: d.released_coins,
      submittedAt: d.submitted_at,
      reviewedAt: d.reviewed_at ?? null,
    })),
    deadlineAt: data.deadline_at ?? null,
    pronunciationNotes: data.pronunciation_notes ?? "",
    revisionsIncluded: data.revisions_included ?? 0,
  };
}
