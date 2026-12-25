-- 000087: visibilitas galeri Ruang Kerja Ilustrator (Rizieq
-- 2026-12-24). Ilustrator menentukan sendiri mana gambar yang
-- publish/publik (tampil di profil publik), mana pesanan
-- (commission, tidak tampil di profil publik), dan mana pribadi
-- (hanya pemilik). Baris lama jadi 'public' karena sebelumnya
-- memang tampil di profil publik.
ALTER TABLE illustrator_portfolio
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'illustrator_portfolio_visibility_check'
  ) THEN
    ALTER TABLE illustrator_portfolio
      ADD CONSTRAINT illustrator_portfolio_visibility_check
      CHECK (visibility IN ('public', 'commission', 'private'));
  END IF;
END $$;
