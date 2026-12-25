ALTER TABLE home_sections DROP CONSTRAINT IF EXISTS home_sections_kind_check;
ALTER TABLE home_sections ADD CONSTRAINT home_sections_kind_check
  CHECK (kind IN ('ranking','grid','editor','genre','cta','materi','badge','tanya_ai','praktik','tools'));
DELETE FROM home_sections;
INSERT INTO home_sections (kind, title_id, title_en, source_type, item_limit, sort_order) VALUES
  ('materi','Materi Terbaru','Latest Materials','none',8,10),
  ('badge','Jalur Badge','Badge Paths','none',4,20),
  ('tanya_ai','Tanya AI','Ask AI','none',1,30),
  ('praktik','Praktik','Practice','none',1,40),
  ('tools','Tools Belajar','Learning Tools','none',8,50);
