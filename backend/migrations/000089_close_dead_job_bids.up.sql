-- 000089: tutup bid pending sisa di job marketplace yang sudah
-- filled/cancelled (audit Area B 2026-12-24). Jalur accept sudah
-- menolak bid pending lain dan cancel sekarang menolaknya dalam
-- transaksi yang sama, tapi baris lama dari cancel sebelum
-- perbaikan itu masih 'pending' selamanya: badge Penawaran
-- editor/translator tidak pernah turun dan UI menampilkannya
-- sebagai menunggu keputusan penulis. Semantiknya sama dengan
-- accept/cancel cover+audiobook: bid di job tertutup = rejected.
-- Tidak ada koin bergerak: escrow baru lahir saat bid diterima,
-- dan bid pending tidak pernah memegang escrow.
UPDATE job_bids b
   SET status = 'rejected', updated_at = now()
  FROM marketplace_jobs j
 WHERE j.id = b.job_id
   AND b.status = 'pending'
   AND j.status <> 'open';
