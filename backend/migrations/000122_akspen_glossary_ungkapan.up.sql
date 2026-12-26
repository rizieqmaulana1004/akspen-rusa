-- AKSPEN RUSA: Idiom/Peribahasa/Majas di Tools Belajar, satu
-- tabel dengan Kamus Istilah + Kosakata Sastra (kind
-- 'ungkapan'), admin tambah/edit dari panel yang sama.
-- Dataset lokal frontend tetap jadi cadangan; entri admin
-- menimpa entri lokal beristilah sama.
ALTER TABLE akspen_glossary_terms
  DROP CONSTRAINT IF EXISTS akspen_glossary_terms_kind_check;
ALTER TABLE akspen_glossary_terms
  ADD CONSTRAINT akspen_glossary_terms_kind_check
  CHECK (kind IN ('istilah', 'sastra', 'ungkapan'));
