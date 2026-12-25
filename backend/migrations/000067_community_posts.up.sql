-- 000067: postingan/komunitas (Maulana, 2026-12-17): postingan ala
-- FB (gambar + teks saja) tampil di profil + feed halaman Komunitas
-- untuk berbagi rekomendasi novel. Lampiran novel opsional; novel
-- 18+ boleh dilampirkan, feed menghormati adult gate pembaca.
-- Like/komentar/laporan moderasi ikut di sini.
--
-- image_url hanya boleh hasil upload sendiri (/uploads/posts/<acak>):
-- URL luar ditolak di handler DAN di CHECK ini, jadi tidak ada jalur
-- yang bisa menyisipkan gambar eksternal (hotlink/tracking pixel).
-- Soft delete/hide lewat status: baris tidak pernah dihapus fisik
-- oleh API, jadi laporan + audit tetap punya bukti.
CREATE TABLE posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
  image_url TEXT CHECK (
    image_url IS NULL
    OR image_url ~ '^/uploads/posts/[a-f0-9]{32}\.(jpg|png|webp)$'),
  novel_id UUID REFERENCES novels(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'hidden', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Teks boleh kosong HANYA bila ada gambar.
  CHECK (char_length(btrim(body)) > 0 OR image_url IS NOT NULL)
);
-- Feed publik: hanya status open, terbaru dulu.
CREATE INDEX idx_posts_feed
  ON posts (created_at DESC, id DESC) WHERE status = 'open';
-- Tab postingan di profil + hitung anti-spam per penulis.
CREATE INDEX idx_posts_author
  ON posts (author_id, created_at DESC);
CREATE INDEX idx_posts_novel
  ON posts (novel_id) WHERE novel_id IS NOT NULL;
-- Pencarian feed ?q= ILIKE '%...%' atas isi postingan.
CREATE INDEX idx_posts_body_trgm
  ON posts USING gin (body public.gin_trgm_ops);

CREATE TABLE post_likes (
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX idx_post_likes_user ON post_likes (user_id, created_at DESC);

CREATE TABLE post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'hidden', 'deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_post_comments_post
  ON post_comments (post_id, created_at, id) WHERE status = 'open';
CREATE INDEX idx_post_comments_author
  ON post_comments (author_id, created_at DESC);

CREATE TABLE post_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  comment_id UUID REFERENCES post_comments(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 1000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'actioned', 'dismissed')),
  resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_post_reports_queue
  ON post_reports (status, created_at DESC);
CREATE INDEX idx_post_reports_post ON post_reports (post_id);
-- Satu laporan terbuka per pelapor per target: antrean tidak bisa
-- dibanjiri laporan duplikat dari akun yang sama.
CREATE UNIQUE INDEX idx_post_reports_one_open_post
  ON post_reports (reporter_id, post_id)
  WHERE status = 'open' AND comment_id IS NULL;
CREATE UNIQUE INDEX idx_post_reports_one_open_comment
  ON post_reports (reporter_id, comment_id)
  WHERE status = 'open' AND comment_id IS NOT NULL;
