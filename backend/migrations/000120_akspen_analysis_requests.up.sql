-- AKSPEN RUSA Analisis Admin (000120): pengajuan analisis
-- tulisan member (bab/dialog/narasi) ke AI, admin, atau
-- keduanya. Mode ai saja tidak masuk antrean admin: barisnya
-- riwayat berstatus selesai. Mode admin/both masuk antrean
-- (menunggu -> dinilai -> selesai/ditolak); hasil admin berupa
-- rubrik per aspek + kekuatan/masalah/saran + komentar per
-- kutipan, disimpan sebagai draf (admin_published=false, member
-- belum melihat) sampai admin menerbitkannya (publish=true ->
-- selesai + notifikasi) atau menolaknya (ditolak + notifikasi,
-- alasan penolakan ikut terlihat member).
-- parent_id: penilaian ulang (reassess) menunjuk pengajuan
-- sebelumnya, teksnya boleh revisi baru.

CREATE TABLE IF NOT EXISTS akspen_analysis_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES akspen_analysis_requests(id)
    ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('bab','dialog','narasi')),
  mode text NOT NULL CHECK (mode IN ('ai','admin','both')),
  title text NOT NULL DEFAULT ''
    CHECK (char_length(title) <= 200),
  work_title text NOT NULL DEFAULT ''
    CHECK (char_length(work_title) <= 200),
  chapter_title text NOT NULL DEFAULT ''
    CHECK (char_length(chapter_title) <= 200),
  body_text text NOT NULL
    CHECK (btrim(body_text) <> '' AND char_length(body_text) <= 30000),
  note text NOT NULL DEFAULT ''
    CHECK (char_length(note) <= 1000),
  ai_result text NOT NULL DEFAULT ''
    CHECK (char_length(ai_result) <= 20000),
  status text NOT NULL DEFAULT 'menunggu'
    CHECK (status IN ('menunggu','dinilai','selesai','ditolak')),
  -- Hasil admin (draf sampai admin_published).
  rubric jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(rubric) = 'array'
           AND jsonb_array_length(rubric) <= 20),
  strengths text NOT NULL DEFAULT ''
    CHECK (char_length(strengths) <= 5000),
  problems text NOT NULL DEFAULT ''
    CHECK (char_length(problems) <= 5000),
  suggestions text NOT NULL DEFAULT ''
    CHECK (char_length(suggestions) <= 5000),
  section_comments jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(section_comments) = 'array'
           AND jsonb_array_length(section_comments) <= 50),
  admin_published boolean NOT NULL DEFAULT false,
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Mode ai saja adalah riwayat selesai, tidak pernah antrean.
  CHECK (mode <> 'ai' OR status = 'selesai'),
  -- Hasil admin yang terbit hanya pada status terminal.
  CHECK (NOT admin_published OR status IN ('selesai','ditolak'))
);

-- Riwayat milik member (terbaru dulu) + hitungan anti-spam
-- menunggu per user.
CREATE INDEX IF NOT EXISTS akspen_analysis_requests_user_idx
  ON akspen_analysis_requests (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS akspen_analysis_requests_user_status_idx
  ON akspen_analysis_requests (user_id, status);
-- Antrean admin per status (FIFO untuk menunggu/dinilai).
CREATE INDEX IF NOT EXISTS akspen_analysis_requests_queue_idx
  ON akspen_analysis_requests (status, created_at, id);
CREATE INDEX IF NOT EXISTS akspen_analysis_requests_parent_idx
  ON akspen_analysis_requests (parent_id)
  WHERE parent_id IS NOT NULL;
