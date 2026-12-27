-- 000127 down: buang lapisan publikasi AKSPEN saja. Karya di
-- novels/chapters, like, bookmark, dan komentar tidak disentuh.
DROP TABLE IF EXISTS akspen_novel_ratings;
DROP TABLE IF EXISTS akspen_chapter_publications;
DROP TABLE IF EXISTS akspen_novel_publications;
