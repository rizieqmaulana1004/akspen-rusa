-- 000019_draft_chapter_title.up.sql — draft-first chapter autosave
-- (P0 audit, 2026-12-13): a brand-new chapter is autosaved before
-- the author has typed a title, so chapters.title may be empty for
-- drafts. The API still requires a real title + body to PUBLISH
-- (title_required/body_required); the DB only caps the length.
-- Before this, empty-title draft saves died on
-- chapters_title_check (23514) and surfaced as "Gagal menyimpan".

ALTER TABLE chapters DROP CONSTRAINT IF EXISTS chapters_title_check;
ALTER TABLE chapters
  ADD CONSTRAINT chapters_title_check
  CHECK (char_length(title) <= 200);
