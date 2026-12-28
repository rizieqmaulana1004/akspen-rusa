-- 000128_akspen_novel_admin_reviews — penilaian admin untuk novel
-- member AKSPEN RUSA: satu penilaian per novel (rubrik aspek +
-- kekuatan/masalah/saran). published=false adalah draf internal
-- admin (hanya terlihat lewat endpoint admin); published=true
-- tampil di kartu novel untuk semua pembaca. Penilai terhapus
-- tidak menghapus penilaiannya (reviewer_id SET NULL, nama
-- penilai jadi kosong di respons).
CREATE TABLE akspen_novel_admin_reviews (
  novel_id    UUID PRIMARY KEY REFERENCES novels(id) ON DELETE CASCADE,
  reviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  rubric      JSONB NOT NULL DEFAULT '[]'::jsonb
                CHECK (CASE WHEN jsonb_typeof(rubric) = 'array'
                            THEN jsonb_array_length(rubric) <= 10
                            ELSE false END),
  strengths   TEXT NOT NULL DEFAULT ''
                CHECK (char_length(strengths) <= 2000),
  problems    TEXT NOT NULL DEFAULT ''
                CHECK (char_length(problems) <= 2000),
  suggestions TEXT NOT NULL DEFAULT ''
                CHECK (char_length(suggestions) <= 2000),
  published   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
