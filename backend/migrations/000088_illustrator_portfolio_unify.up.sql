-- 000088: satukan URL portofolio lama Ilustrator ke galeri
-- (Rizieq, 2026-12-24). illustrator_profiles.portfolio_urls dulu
-- selalu tampil publik tanpa pilihan visibilitas; sekarang semua
-- gambar tinggal di illustrator_portfolio (galeri Ruang Kerja)
-- dengan visibilitas per gambar. URL lama masuk sebagai 'private'
-- supaya tidak bocor publik — pemilik bisa publish sendiri dari
-- galeri. Kolom lama dikosongkan.
INSERT INTO illustrator_portfolio (user_id, title, image_url, description, visibility)
SELECT p.user_id,
       'Karya ' || u.ord,
       u.url,
       '',
       'private'
  FROM illustrator_profiles p
  CROSS JOIN LATERAL unnest(p.portfolio_urls) WITH ORDINALITY AS u(url, ord)
 WHERE u.url <> ''
   AND NOT EXISTS (
     SELECT 1 FROM illustrator_portfolio g
      WHERE g.user_id = p.user_id AND g.image_url = u.url
   );

UPDATE illustrator_profiles
   SET portfolio_urls = '{}'
 WHERE cardinality(portfolio_urls) > 0;
