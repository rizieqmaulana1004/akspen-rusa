-- 000091_adaptations.down.sql — cabut fondasi lisensi adaptasi.
-- Ledger rows yang sudah terbayar di bawah split adaptasi tetap
-- (sejarah); hanya struktur adaptasinya yang pergi. fanfic_licenses
-- lama tidak disentuh (backfill up tidak mengubahnya).

DROP TABLE IF EXISTS adaptation_unlocks;
DROP TABLE IF EXISTS adaptation_offers;
DROP TABLE IF EXISTS adaptation_chapters;
DROP TABLE IF EXISTS adaptations;
DROP TABLE IF EXISTS adaptation_licenses;
