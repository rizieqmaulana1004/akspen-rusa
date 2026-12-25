-- 000066: audit performa (2026-12-16) — indeks untuk query terpanas
-- yang sebelumnya seq-scan / sort penuh pada skala katalog besar:
--   * pencarian katalog ILIKE '%q%' atas judul/sinopsis/nama penulis
--     (listNovels) + pencarian user/moderasi di konsol: pg_trgm GIN.
--   * sort katalog "popular" atas novel publik saja: indeks parsial
--     sesuai urutan ORDER BY persis.
--   * hitung bab live per novel (total_chapters di setiap kartu):
--     indeks parsial bab terbit.
--   * inbox chat dukungan staff (kind + last_message_at).
--   * throttle notifikasi chat per href.
--   * agregat ledger per user+kind (cap harian, streak, earnings).
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE INDEX IF NOT EXISTS idx_novels_title_trgm
  ON novels USING gin (title public.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_novels_synopsis_trgm
  ON novels USING gin (synopsis public.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_users_display_name_trgm
  ON users USING gin (display_name public.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_novels_public_popular
  ON novels (reads_count DESC, rating_avg DESC, updated_at DESC)
  WHERE is_public AND deleted_at IS NULL AND takedown_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chapters_novel_live
  ON chapters (novel_id, number)
  WHERE is_published AND deleted_at IS NULL
    AND moderation_hidden_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_conv_kind_recent
  ON chat_conversations (kind, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_href_created
  ON notifications (href, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_href_created
  ON notifications (user_id, href, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_kind_created
  ON coin_ledger (user_id, kind, created_at DESC);
