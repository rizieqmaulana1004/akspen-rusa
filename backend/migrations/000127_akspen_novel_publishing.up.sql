-- 000127_akspen_novel_publishing — publish novel gratis sesama
-- member AKSPEN RUSA. Karya Studio Sastra tetap tinggal di tabel
-- novels/chapters yang sama; lapisan publikasi AKSPEN terpisah
-- dari flag warisan Novelovia (novels.is_public,
-- chapters.is_published/is_locked/unlock_cost_coins) supaya alur
-- Studio pribadi yang sudah hidup tidak berubah: autosave draf,
-- export, dan penolakan publish warisan tetap persis seperti
-- sebelumnya. Tidak ada koin/berbayar di lapisan ini: bab yang
-- diterbitkan terbaca gratis oleh member yang login.
--
-- Status publikasi novel:
--   published   = tampil di katalog sesama member
--   unpublished = ditarik penulis (pilihan bab tetap tersimpan,
--                 publish ulang memulihkannya)
--   taken_down  = diturunkan moderasi admin; lengket, penulis
--                 tidak bisa publish ulang sampai admin memulihkan
--                 (restore mengembalikan ke unpublished, bukan
--                 langsung published).
-- Baris tidak ada = belum pernah diterbitkan (pribadi).
CREATE TABLE akspen_novel_publications (
  novel_id        UUID PRIMARY KEY REFERENCES novels(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'unpublished'
                    CHECK (status IN ('published', 'unpublished', 'taken_down')),
  published_at    TIMESTAMPTZ,
  unpublished_at  TIMESTAMPTZ,
  takedown_at     TIMESTAMPTZ,
  takedown_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  takedown_reason TEXT NOT NULL DEFAULT ''
                    CHECK (char_length(takedown_reason) <= 1000),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_akspen_novel_publications_status
  ON akspen_novel_publications (status, published_at DESC);

-- Bab yang diterbitkan penulis. Baris ada = bab terbaca member
-- (selama novelnya published dan babnya tidak kosong/terhapus/
-- disembunyikan moderasi; dicek di handler). Bab tanpa baris
-- tetap draf pribadi walau novelnya published.
CREATE TABLE akspen_chapter_publications (
  chapter_id   UUID PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  novel_id     UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_akspen_chapter_publications_novel
  ON akspen_chapter_publications (novel_id, published_at DESC);

-- Rating bintang 1-5 per member per novel (satu baris, bisa
-- diubah/dihapus pemiliknya). Like memakai novel_likes (000013),
-- bookmark memakai library_entries (000001), komentar bab
-- memakai comments (000011 + parent_id 000058 + hidden_at
-- 000039) — tidak diduplikasi.
CREATE TABLE akspen_novel_ratings (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, novel_id)
);
CREATE INDEX idx_akspen_novel_ratings_novel
  ON akspen_novel_ratings (novel_id);
