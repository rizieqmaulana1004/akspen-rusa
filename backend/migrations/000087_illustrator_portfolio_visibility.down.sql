-- Undo 000087: visibilitas galeri dibuang, semua karya kembali
-- tampil seperti sebelum ada pilihan publik/pesanan/pribadi.
ALTER TABLE illustrator_portfolio
  DROP CONSTRAINT IF EXISTS illustrator_portfolio_visibility_check;
ALTER TABLE illustrator_portfolio
  DROP COLUMN IF EXISTS visibility;
