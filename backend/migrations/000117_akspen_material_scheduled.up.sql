-- Jadwal publish materi (Rizieq, 2026-12-26): admin bisa
-- menjadwalkan materi terbit tanggal/jam tertentu. NULL =
-- langsung terbit; sebelum scheduled_at materi belum tampil
-- publik (daftar, detail, komentar, ujian, praktik, badge,
-- rekomendasi AI), admin tetap melihatnya.
ALTER TABLE akspen_materials
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
