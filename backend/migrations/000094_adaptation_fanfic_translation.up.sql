-- 000094: cap adaptasi fanfic + translation (konsep Rizieq
-- 2026-12-24). Fanfic = adaptasi seperti adaptasi lain: penulis
-- asli maks 20%, platform 30%, pembuat fanfic sisanya; penawaran
-- boleh lebih kecil termasuk 0/lisensi publik, disetujui sebelum
-- kontrak. Translator juga adaptasi: penulis maks 50% (di kode
-- marketplace.go, persen translator adalah lantai 20% pada fee
-- platform 30%); tidak ada perubahan skema untuk translation
-- karena persen kontrak berjalan adalah snapshot yang tidak boleh
-- diubah retroaktif. Editor tetap kontrak kerja, tidak disentuh.
--
-- Yang di-cap di sini HANYA lisensi fanfic (tawaran untuk deal
-- BARU): baris fanfic_licenses > 20 diturunkan ke 20. Deal yang
-- sudah accepted TIDAK diubah: snapshot di
-- novels.fanfic_author_share_percent dan
-- fanfic_offers.agreed_author_share_percent tetap apa adanya.
-- Negosiasi pending/countered lama yang > 20 juga dibiarkan;
-- API menolak accept-nya (invalid_license_share) supaya para
-- pihak counter ulang di dalam 0..20, bukan diam-diam ditulis
-- ulang oleh migrasi.

UPDATE fanfic_licenses
   SET author_share_percent = 20,
       updated_at = now()
 WHERE author_share_percent > 20;

-- Kunci cap di skema: lisensi fanfic tidak bisa lagi > 20 lewat
-- jalur mana pun (API sudah memvalidasi 0..20).
ALTER TABLE fanfic_licenses
  DROP CONSTRAINT IF EXISTS fanfic_licenses_author_share_percent_check;
ALTER TABLE fanfic_licenses
  ADD CONSTRAINT fanfic_licenses_author_share_percent_check
  CHECK (author_share_percent BETWEEN 0 AND 20);

-- Sinkronkan ke tabel fondasi adaptasi (000091) bila sudah ada:
-- baris kind 'fanfic' mengikuti lisensi fanfic yang sudah di-cap.
-- Bila 000091 belum diterapkan di runtime ini, blok ini no-op dan
-- putFanficLicense menjaga sinkronisasi begitu tabelnya ada.
-- Bentuk yang diharapkan mencerminkan fanfic_licenses + kind:
-- (novel_id, kind, enabled, author_share_percent, terms,
-- updated_at). UPDATE-lalu-INSERT dipakai supaya migrasi tidak
-- bergantung pada nama unique index milik 000091.
DO $$
BEGIN
  IF to_regclass('adaptation_licenses') IS NOT NULL
     AND (SELECT COUNT(*) FROM information_schema.columns
           WHERE table_name = 'adaptation_licenses'
             AND column_name IN ('novel_id', 'kind', 'enabled',
                                 'author_share_percent', 'terms',
                                 'updated_at')) = 6 THEN
    EXECUTE $sql$
      UPDATE adaptation_licenses al
         SET enabled = fl.enabled,
             author_share_percent = LEAST(fl.author_share_percent, 20),
             terms = fl.terms,
             updated_at = now()
        FROM fanfic_licenses fl
       WHERE al.novel_id = fl.novel_id AND al.kind = 'fanfic'
    $sql$;
    EXECUTE $sql$
      INSERT INTO adaptation_licenses
        (novel_id, kind, enabled, author_share_percent, terms)
      SELECT fl.novel_id, 'fanfic', fl.enabled,
             LEAST(fl.author_share_percent, 20), fl.terms
        FROM fanfic_licenses fl
       WHERE NOT EXISTS (SELECT 1 FROM adaptation_licenses al
                          WHERE al.novel_id = fl.novel_id
                            AND al.kind = 'fanfic')
    $sql$;
    -- Baris fanfic yatim di tabel fondasi (tanpa lisensi fanfic)
    -- tetap di-cap juga.
    EXECUTE $sql$
      UPDATE adaptation_licenses
         SET author_share_percent = 20, updated_at = now()
       WHERE kind = 'fanfic' AND author_share_percent > 20
    $sql$;
  END IF;
END $$;
