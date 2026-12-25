-- AKSPEN RUSA: Kosakata Sastra di Tools Belajar, satu tabel
-- dengan Kamus Istilah (kind membedakan), admin tambah/edit sama.
ALTER TABLE akspen_glossary_terms
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'istilah'
  CHECK (kind IN ('istilah', 'sastra'));
DROP INDEX IF EXISTS akspen_glossary_term_key;
DROP INDEX IF EXISTS akspen_glossary_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS akspen_glossary_kind_term_key
  ON akspen_glossary_terms (kind, lower(term));
CREATE UNIQUE INDEX IF NOT EXISTS akspen_glossary_kind_slug_key
  ON akspen_glossary_terms (kind, slug);

INSERT INTO akspen_glossary_terms (kind, term, slug, category, definition, example, sort_order) VALUES
('sastra','Sendu','sendu','Emosi','Sedih yang tenang dan dalam, tidak meledak-ledak.','Senyumnya sendu, seperti orang yang sudah lama berdamai dengan kehilangan.',10),
('sastra','Pilu','pilu','Emosi','Sedih yang menusuk hati, terasa perih.','Tangis pilu itu terdengar dari balik pintu kamar.',20),
('sastra','Nestapa','nestapa','Emosi','Kesedihan dan penderitaan yang berkepanjangan.','Bertahun-tahun ia hidup dalam nestapa setelah kepergian ibunya.',30),
('sastra','Rindu','rindu','Emosi','Keinginan kuat untuk bertemu atau kembali pada yang jauh.','Rindu itu datang tiap hujan turun di kota ini.',40),
('sastra','Gundah','gundah','Emosi','Hati gelisah, tidak tenang, penuh keraguan.','Gundah, ia menatap telepon yang tak kunjung berdering.',50),
('sastra','Bahagia','bahagia','Emosi','Rasa senang dan tenteram yang penuh.','Bahagia sederhana: pulang dan disambut bau masakan ibu.',60),
('sastra','Amarah','amarah','Emosi','Kemarahan yang besar dan membara.','Amarahnya meledak setelah bertahun-tahun dipendam.',70),
('sastra','Takut','takut','Emosi','Rasa ngeri menghadapi ancaman atau yang tidak diketahui.','Takut membuat langkahnya berhenti di ambang pintu.',80),
('sastra','Senja','senja','Waktu','Waktu menjelang malam saat matahari terbenam, langit kemerahan.','Senja di pelabuhan selalu berbau garam dan perpisahan.',90),
('sastra','Fajar','fajar','Waktu','Cahaya kemerahan di langit timur sebelum matahari terbit.','Fajar menyingsing, dan ia belum juga tidur.',100),
('sastra','Purnama','purnama','Alam','Bulan penuh yang bulat dan terang.','Purnama menggantung di atas atap rumah tua itu.',110),
('sastra','Gerimis','gerimis','Alam','Hujan rintik-rintik yang halus.','Gerimis turun, membasahi jalanan yang sepi.',120),
('sastra','Samudra','samudra','Alam','Laut yang sangat luas.','Samudra di hadapannya seperti tidak punya ujung.',130),
('sastra','Cakrawala','cakrawala','Alam','Garis batas pandangan antara langit dan bumi/laut.','Kapal itu menghilang di cakrawala.',140),
('sastra','Rimba','rimba','Alam','Hutan lebat yang luas dan liar.','Ia tersesat di rimba yang tidak ada di peta mana pun.',150),
('sastra','Embun','embun','Alam','Titik air yang terbentuk di permukaan dingin pada pagi hari.','Embun masih menempel di daun ketika ia berangkat.',160),
('sastra','Jantung','jantung','Tubuh','Organ pemompa darah; dalam sastra lambang pusat rasa dan hidup.','Jantungnya berdegup lebih kencang dari langkah kakinya.',170),
('sastra','Napas','napas','Tubuh','Udara yang masuk dan keluar paru-paru; tanda kehidupan.','Napasnya tersengal setelah berlari menaiki bukit.',180),
('sastra','Air Mata','air-mata','Tubuh','Cairan dari mata saat menangis.','Air matanya jatuh tanpa suara.',190),
('sastra','Denyut','denyut','Tubuh','Gerakan berirama pada nadi atau jantung.','Denyut di pergelangan tangannya melemah.',200),
('sastra','Kenangan','kenangan','Emosi','Ingatan tentang masa lalu yang membekas.','Kenangan itu kembali setiap kali ia melewati jalan ini.',210),
('sastra','Sunyi','sunyi','Suasana','Keadaan sangat sepi, tanpa suara.','Sunyi di rumah itu terasa lebih keras dari teriakan.',220),
('sastra','Hening','hening','Suasana','Sepi dan tenang, tidak ada bunyi.','Hening sesaat sebelum pengumuman itu dibacakan.',230),
('sastra','Kelam','kelam','Suasana','Gelap dan suram, tidak bercahaya.','Masa kelam itu tidak pernah ia ceritakan pada siapa pun.',240),
('sastra','Terang','terang','Suasana','Bercahaya, jelas terlihat; juga berarti jelas maksudnya.','Pagi itu terang, seolah semalam tidak terjadi apa-apa.',250),
('sastra','Abadi','abadi','Waktu','Kekal, tidak berkesudahan, tidak berubah oleh waktu.','Cinta yang abadi tidak selalu yang paling keras suaranya.',260),
('sastra','Fana','fana','Waktu','Tidak kekal, akan rusak dan hilang.','Semua yang fana akan pergi pada waktunya.',270),
('sastra','Takdir','takdir','Hidup','Ketentuan yang sudah digariskan, nasib.','Takdir mempertemukan mereka di kota yang salah.',280),
('sastra','Nasib','nasib','Hidup','Keadaan hidup yang dialami seseorang.','Nasib membawanya jauh dari kampung halaman.',290),
('sastra','Jiwa','jiwa','Hidup','Roh atau batin manusia, sumber rasa dan kesadaran.','Jiwanya lelah, meski tubuhnya masih sanggup berjalan.',300),
('sastra','Raga','raga','Tubuh','Tubuh jasmani manusia.','Raganya di sini, pikirannya entah di mana.',310),
('sastra','Sukma','sukma','Hidup','Jiwa, roh yang menghidupkan raga.','Sukmanya seperti tertinggal di rumah lama itu.',320),
('sastra','Lara','lara','Emosi','Sakit hati, kesedihan yang dalam.','Lara yang ia simpan tidak pernah ia bagi.',330),
('sastra','Duka','duka','Emosi','Kesedihan karena kehilangan.','Duka itu masih segar meski sudah setahun berlalu.',340),
('sastra','Cinta','cinta','Emosi','Rasa sayang yang dalam pada seseorang atau sesuatu.','Cinta membuatnya berani, sekaligus takut.',350),
('sastra','Kasih','kasih','Emosi','Perasaan sayang dan peduli yang lembut.','Kasih ibu tidak pernah meminta kembali.',360),
('sastra','Benci','benci','Emosi','Rasa tidak suka yang sangat kuat.','Benci itu tumbuh dari luka yang tidak diobati.',370),
('sastra','Harap','harap','Emosi','Keinginan agar sesuatu terjadi.','Harap tinggal satu-satunya yang ia punya.',380),
('sastra','Putus Asa','putus-asa','Emosi','Hilang harapan, menyerah.','Ia hampir putus asa ketika surat itu akhirnya datang.',390),
('sastra','Berani','berani','Sifat','Tidak takut menghadapi bahaya atau kesulitan.','Berani bukan tidak takut, tapi tetap melangkah.',400),
('sastra','Bijaksana','bijaksana','Sifat','Pandai menggunakan akal dan pengalaman dengan tepat.','Orang bijaksana tahu kapan harus diam.',410),
('sastra','Angkuh','angkuh','Sifat','Sombong, merasa lebih tinggi dari orang lain.','Angkuh membuatnya kehilangan semua teman.',420),
('sastra','Rendah Hati','rendah-hati','Sifat','Tidak sombong, mau mengakui kekurangan.','Rendah hati, ia tetap mau belajar dari yang lebih muda.',430),
('sastra','Setia','setia','Sifat','Tetap berpegang pada janji dan pendirian.','Setia menunggu, meski tidak ada kepastian.',440),
('sastra','Khianat','khianat','Sifat','Melanggar kepercayaan atau janji.','Khianat dari orang terdekat paling sulit dimaafkan.',450),
('sastra','Mimpi','mimpi','Hidup','Pengalaman saat tidur; juga cita-cita yang diinginkan.','Mimpi itu selalu datang dengan wajah yang sama.',460),
('sastra','Nyata','nyata','Hidup','Benar-benar ada, bukan khayalan.','Nyata terasa lebih aneh dari mimpi semalam.',470),
('sastra','Khayal','khayal','Hidup','Bayangan dalam pikiran yang tidak nyata.','Khayalnya melayang ke kota yang belum pernah ia kunjungi.',480)
ON CONFLICT DO NOTHING;
