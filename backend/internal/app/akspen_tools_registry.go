package app

// Registry tools AKSPEN buat Rinara-MD: bot membaca daftar ini
// dinamis (menu + command .tool), jadi tools baru di web cukup
// ditambah di sini + frontend/lib/toolsList.ts, bot otomatis
// menampilkannya tanpa update kode bot.
// kind = cara bot menjalankan tool-nya (tidak ada lagi kind
// "web" yang cuma melempar ke tautan):
//   ai      POST /bot/analyze, extra = kind analyze-nya
//           (slug web persis, kecuali analisis-bab/dialog/
//           narasi yang extra-nya analisis/dialog/narasi)
//   entries cari dataset GET /tools/entries, extra = type-nya
//   local   dihitung bot sendiri per slug (hitung kata, cek
//           ejaan/POV/puisi, generator nama, data klasik/
//           kutipan/linimasa yang dibundel bot, dan sejenisnya)
//   session alur bertahap berkeadaan di bot/akun tertaut
//           (tes CEFR, flashcard SRS, riwayat analisis,
//           kosakata bacaan -> flashcard)
// extra kosong untuk local/session. URL tetap tautan tool web
// sebagai fallback/info, bukan jalur utama lagi.

import "net/http"

type akspenToolRegistryItem struct {
	Slug     string `json:"slug"`
	Category string `json:"category"`
	Name     string `json:"name"`
	Desc     string `json:"desc"`
	Kind     string `json:"kind"`
	Extra    string `json:"extra,omitempty"`
	URL      string `json:"url"`
}

var akspenToolsRegistry = []akspenToolRegistryItem{
	{Slug: "tanya-ai", Category: "Belajar", Name: "Tanya AI", Desc: "Tanya materi kepenulisan dan bahasa.", Kind: "ai", Extra: "tanya-ai", URL: "https://akspenrusa.my.id/tools/tanya-ai"},
	{Slug: "kbbi", Category: "Bahasa Indonesia", Name: "Cek KBBI & Kata Baku", Desc: "Makna, kelas kata, dan bentuk baku.", Kind: "entries", Extra: "kosakata", URL: "https://akspenrusa.my.id/tools/kbbi"},
	{Slug: "tesaurus", Category: "Bahasa Indonesia", Name: "Tesaurus", Desc: "Sinonim dan antonim satu kata.", Kind: "entries", Extra: "kosakata", URL: "https://akspenrusa.my.id/tools/tesaurus"},
	{Slug: "kamus-bahasa", Category: "Bahasa Asing", Name: "Kamus Bahasa Dunia", Desc: "Arti, kelas kata, contoh, padanan.", Kind: "entries", Extra: "kosakata", URL: "https://akspenrusa.my.id/tools/kamus-bahasa"},
	{Slug: "translate", Category: "Bahasa Asing", Name: "Penerjemah", Desc: "Terjemahkan teks antar bahasa dunia.", Kind: "ai", Extra: "translate", URL: "https://akspenrusa.my.id/tools/translate"},
	{Slug: "kosakata-sastra", Category: "Sastra", Name: "Kosakata Sastra", Desc: "Kata sastra, makna, contoh kalimat.", Kind: "entries", Extra: "kosakata", URL: "https://akspenrusa.my.id/tools/kosakata-sastra"},
	{Slug: "kamus-istilah", Category: "Kepenulisan", Name: "Kamus Istilah Kepenulisan", Desc: "POV, dialog tag, klimaks, dan lainnya.", Kind: "entries", Extra: "istilah", URL: "https://akspenrusa.my.id/tools/kamus-istilah"},
	{Slug: "cek-ejaan", Category: "Bahasa Indonesia", Name: "Cek Ejaan PUEBI/EYD", Desc: "Kata baku, di-/ke-, kapital, tanda baca.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/cek-ejaan"},
	{Slug: "hitung-kata", Category: "Kepenulisan", Name: "Hitung Kata & Cek Kata Berulang", Desc: "Statistik draf dan kata yang berulang.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/hitung-kata"},
	{Slug: "analisis-bab", Category: "Kepenulisan", Name: "Analisis Bab", Desc: "Struktur, ritme, dan hook satu bab dinilai AI atau admin.", Kind: "ai", Extra: "analisis", URL: "https://akspenrusa.my.id/tools/analisis-bab"},
	{Slug: "analisis-dialog", Category: "Kepenulisan", Name: "Analisis Dialog", Desc: "Porsi dialog dihitung lokal, kealamian dialog dinilai AI atau admin.", Kind: "ai", Extra: "dialog", URL: "https://akspenrusa.my.id/tools/analisis-dialog"},
	{Slug: "analisis-narasi", Category: "Kepenulisan", Name: "Analisis Narasi", Desc: "POV, deskripsi, dan ritme narasi dinilai AI atau admin.", Kind: "ai", Extra: "narasi", URL: "https://akspenrusa.my.id/tools/analisis-narasi"},
	{Slug: "riwayat-analisis", Category: "Kepenulisan", Name: "Riwayat Analisis", Desc: "Status dan hasil analisis AI/admin milikmu.", Kind: "session", Extra: "", URL: "https://akspenrusa.my.id/tools/riwayat-analisis"},
	{Slug: "nama-tokoh", Category: "Kepenulisan", Name: "Generator Nama Tokoh", Desc: "Nama acak buat tokohmu.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/nama-tokoh"},
	{Slug: "prompt-latihan", Category: "Kepenulisan", Name: "Prompt Latihan", Desc: "Prompt lokal atau dibuat AI.", Kind: "ai", Extra: "prompt-latihan", URL: "https://akspenrusa.my.id/tools/prompt-latihan"},
	{Slug: "cek-kemiripan", Category: "Kepenulisan", Name: "Cek Kemiripan Teks", Desc: "Bandingkan dua teks dan frasa yang sama.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/cek-kemiripan"},
	{Slug: "konsistensi-tokoh", Category: "Kepenulisan", Name: "Konsistensi Tokoh & Timeline", Desc: "Nama, umur, dialog tag, urutan waktu.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/konsistensi-tokoh"},
	{Slug: "plot-hole", Category: "Kepenulisan", Name: "Cek Plot Hole", Desc: "Sinyal sebab-akibat yang menggantung.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/plot-hole"},
	{Slug: "show-dont-tell", Category: "Kepenulisan", Name: "Show Don't Tell", Desc: "Kata lemah, pasif, ritme, keterbacaan.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/show-dont-tell"},
	{Slug: "cek-pov", Category: "Kepenulisan", Name: "Cek POV", Desc: "Sudut pandang dan lompat kepala.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/cek-pov"},
	{Slug: "judul-blurb", Category: "Kepenulisan", Name: "Judul, Logline & Blurb", Desc: "Judul, logline, blurb, hook pembuka.", Kind: "ai", Extra: "judul-blurb", URL: "https://akspenrusa.my.id/tools/judul-blurb"},
	{Slug: "outline-beat", Category: "Kepenulisan", Name: "Outline & Beat Sheet", Desc: "Beat cerita dan arc tokoh.", Kind: "ai", Extra: "outline-beat", URL: "https://akspenrusa.my.id/tools/outline-beat"},
	{Slug: "tata-bahasa", Category: "Bahasa Indonesia", Name: "Tata Bahasa & Imbuhan", Desc: "Bedah imbuhan dan kata dasar dugaan.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/tata-bahasa"},
	{Slug: "struktur-kalimat", Category: "Bahasa Indonesia", Name: "Struktur Kalimat SPOK", Desc: "Tandai S-P-O-K plus saran perbaikan.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/struktur-kalimat"},
	{Slug: "idiom-peribahasa-majas", Category: "Sastra", Name: "Idiom, Peribahasa & Majas", Desc: "Makna dan contoh ungkapan kiasan.", Kind: "entries", Extra: "idiom", URL: "https://akspenrusa.my.id/tools/idiom-peribahasa-majas"},
	{Slug: "puisi", Category: "Sastra", Name: "Puisi, Pantun & Haiku", Desc: "Suku kata, rima, pantun a-b-a-b, haiku 5-7-5.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/puisi"},
	{Slug: "fonetik-ipa", Category: "Bahasa Asing", Name: "Fonetik IPA", Desc: "Simbol dan transkripsi bunyi IPA.", Kind: "entries", Extra: "ipa", URL: "https://akspenrusa.my.id/tools/fonetik-ipa"},
	{Slug: "konjugasi", Category: "Bahasa Asing", Name: "Konjugasi Kata Kerja", Desc: "Bentuk kata kerja bahasa populer.", Kind: "entries", Extra: "konjugasi", URL: "https://akspenrusa.my.id/tools/konjugasi"},
	{Slug: "tes-cefr", Category: "Belajar", Name: "Tes Level CEFR", Desc: "Ukur level A1 sampai C1.", Kind: "session", Extra: "", URL: "https://akspenrusa.my.id/tools/tes-cefr"},
	{Slug: "koreksi-kalimat", Category: "Bahasa Asing", Name: "Koreksi Kalimat", Desc: "Perbaikan plus penjelasan Indonesia.", Kind: "ai", Extra: "koreksi-kalimat", URL: "https://akspenrusa.my.id/tools/koreksi-kalimat"},
	{Slug: "flashcard-srs", Category: "Belajar", Name: "Flashcard SRS & Kosakata", Desc: "Ulasan terjadwal dan catatan kosakata.", Kind: "session", Extra: "", URL: "https://akspenrusa.my.id/tools/flashcard-srs"},
	{Slug: "etimologi-keluarga-kata", Category: "Bahasa Indonesia", Name: "Etimologi & Keluarga Kata", Desc: "Asal serapan dan keluarga kata Indonesia.", Kind: "entries", Extra: "istilah", URL: "https://akspenrusa.my.id/tools/etimologi-keluarga-kata"},
	{Slug: "contoh-kalimat", Category: "Bahasa Indonesia", Name: "Contoh Kalimat", Desc: "Contoh kalimat per kata dan pola.", Kind: "entries", Extra: "kosakata", URL: "https://akspenrusa.my.id/tools/contoh-kalimat"},
	{Slug: "kolokasi-frekuensi", Category: "Bahasa Indonesia", Name: "Kolokasi & Frekuensi", Desc: "Pasangan kata lazim dan frekuensi relatif lokal.", Kind: "entries", Extra: "kolokasi", URL: "https://akspenrusa.my.id/tools/kolokasi-frekuensi"},
	{Slug: "konkordansi-klasik", Category: "Sastra", Name: "Konkordansi Klasik", Desc: "Cari kata dalam cuplikan sastra klasik.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/konkordansi-klasik"},
	{Slug: "perpustakaan-klasik", Category: "Sastra", Name: "Perpustakaan Klasik", Desc: "Karya domain publik dan cuplikan bacanya.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/perpustakaan-klasik"},
	{Slug: "gaya-penulis-klasik", Category: "Sastra", Name: "Gaya Penulis Klasik", Desc: "Statistik gaya penulis klasik vs teksmu.", Kind: "ai", Extra: "gaya-penulis-klasik", URL: "https://akspenrusa.my.id/tools/gaya-penulis-klasik"},
	{Slug: "bank-kutipan", Category: "Sastra", Name: "Bank Kutipan", Desc: "Kutipan domain publik siap salin.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/bank-kutipan"},
	{Slug: "pacing-cliffhanger", Category: "Kepenulisan", Name: "Pacing & Cliffhanger", Desc: "Tempo bab dan kekuatan akhir menggantung.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/pacing-cliffhanger"},
	{Slug: "suara-tokoh-dialog", Category: "Kepenulisan", Name: "Suara Tokoh & Dialog Tag", Desc: "Profil suara tokoh dan bank dialog tag.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/suara-tokoh-dialog"},
	{Slug: "sinopsis-pitch-query", Category: "Kepenulisan", Name: "Sinopsis, Pitch & Query", Desc: "Sinopsis, pitch, dan query letter siap sunting.", Kind: "ai", Extra: "sinopsis-pitch-query", URL: "https://akspenrusa.my.id/tools/sinopsis-pitch-query"},
	{Slug: "riset-sitasi-pustaka", Category: "Belajar", Name: "Riset, Sitasi & Pustaka", Desc: "Sitasi APA, MLA, Chicago dan daftar pustaka.", Kind: "ai", Extra: "riset-sitasi-pustaka", URL: "https://akspenrusa.my.id/tools/riset-sitasi-pustaka"},
	{Slug: "kosakata-bacaan-flashcard", Category: "Belajar", Name: "Kosakata dari Bacaan", Desc: "Ambil kata sulit dari teks ke flashcard.", Kind: "session", Extra: "", URL: "https://akspenrusa.my.id/tools/kosakata-bacaan-flashcard"},
	{Slug: "kuis-pemahaman-teks", Category: "Belajar", Name: "Kuis Pemahaman Teks", Desc: "Soal pemahaman dari teks bacaan.", Kind: "ai", Extra: "kuis-pemahaman-teks", URL: "https://akspenrusa.my.id/tools/kuis-pemahaman-teks"},
	{Slug: "false-friends-phrasal-irregular", Category: "Bahasa Asing", Name: "False Friends & Phrasal Verbs", Desc: "Jebakan kata, phrasal, irregular verbs.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/false-friends-phrasal-irregular"},
	{Slug: "alfabet-aksara-transliterasi", Category: "Bahasa Asing", Name: "Alfabet, Aksara & Transliterasi", Desc: "Huruf dunia dan alih aksara teks.", Kind: "entries", Extra: "aksara", URL: "https://akspenrusa.my.id/tools/alfabet-aksara-transliterasi"},
	{Slug: "linimasa-sastra", Category: "Sastra", Name: "Linimasa Sastra", Desc: "Peristiwa sastra Indonesia dan dunia.", Kind: "local", Extra: "", URL: "https://akspenrusa.my.id/tools/linimasa-sastra"},
	{Slug: "close-reading-klasik", Category: "Sastra", Name: "Close Reading Klasik", Desc: "Anotasi diksi, citraan, majas, tema.", Kind: "ai", Extra: "close-reading-klasik", URL: "https://akspenrusa.my.id/tools/close-reading-klasik"},
}

func (s *server) listToolsRegistry(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"tools": akspenToolsRegistry})
}
