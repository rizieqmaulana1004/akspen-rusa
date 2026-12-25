-- Undo 000090: kembalikan default 000087. Baris yang sudah
-- terlanjur 'private' tidak diubah.
ALTER TABLE illustrator_portfolio
  ALTER COLUMN visibility SET DEFAULT 'public';
