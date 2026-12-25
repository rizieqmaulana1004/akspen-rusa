-- 000070 down: banner/peserta event dan hitungan bagikan adalah
-- metadata tampilan/keikutsertaan; klaim + ledger tidak menyentuh
-- kolom-kolom ini, jadi drop tidak menghilangkan riwayat uang.
ALTER TABLE posts DROP COLUMN IF EXISTS share_count;
DROP TABLE IF EXISTS coin_event_participants;
ALTER TABLE coin_events DROP COLUMN IF EXISTS banner_url;
