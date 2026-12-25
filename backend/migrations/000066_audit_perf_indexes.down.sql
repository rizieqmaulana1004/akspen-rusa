-- 000066 down: drop the audit performance indexes. pg_trgm itself
-- is left installed (other objects may rely on it; dropping an
-- extension is never a safe rollback step).
DROP INDEX IF EXISTS idx_coin_ledger_user_kind_created;
DROP INDEX IF EXISTS idx_notifications_user_href_created;
DROP INDEX IF EXISTS idx_notifications_href_created;
DROP INDEX IF EXISTS idx_chat_conv_kind_recent;
DROP INDEX IF EXISTS idx_chapters_novel_live;
DROP INDEX IF EXISTS idx_novels_public_popular;
DROP INDEX IF EXISTS idx_users_display_name_trgm;
DROP INDEX IF EXISTS idx_novels_synopsis_trgm;
DROP INDEX IF EXISTS idx_novels_title_trgm;
