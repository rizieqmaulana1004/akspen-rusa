# API Tools Panel — Route & Arsitektur

Panel Node ringan terpisah (Pterodactyl) untuk dataset bahasa +
kepenulisan/sastra non-sensitif (kamus, korpus/contoh kalimat,
konjugasi, sastra domain publik, bahasa daerah & aksara). Web utama tidak bergantung padanya: panel mati =
backend jatuh ke subset lokal, endpoint lama tetap jalan.

## Arsitektur (wajib)

- **VPS utama lokal**: API penting — AI, auth, analisis admin,
  data member. Tidak pernah pindah ke panel.
- **Panel**: hanya kamus, dataset bahasa, indeks pencarian,
  cache data publik/dataset, worker berat non-sensitif.
- Tidak ada API key AI / data member di panel, tidak ada
  endpoint yang menerima naskah pribadi. Backend hanya mengirim
  `q`/`type`/`limit`/`offset` ke panel.
- Token panel hanya kredensial backend utama → panel
  (`API_TOKEN` di panel = token di config admin), bukan secret AI.
  Di backend token write-only, tersimpan terenkripsi di
  `akspen_settings` key `tools_api`, tidak pernah dikembalikan API.

## Konvensi route

Versioned (`/v1` panel, `/api/v1` backend existing), resource
plural, tanpa verb acak di path. Health boleh `/health` +
`/v1/health`.

Pola error:

- Panel: `{ "ok": false, "error": { "code": "...", "message": "..." } }`
- Backend utama: pola existing
  `{ "error": "<code>", "message": "<Indonesia>" }`
  (field tambahan boleh menyusul, mis. `suggestions`, `source`).
- Sukses keduanya `{ "ok": true, ... }` untuk route tools baru;
  respons backend tools menyertakan `source: "panel"` atau
  `source: "local_fallback"`.

## Route panel (`id2.lexdigitalhost.web.id:25569`)

| Method | Route | Auth | Keterangan |
| --- | --- | --- | --- |
| GET | `/health` | publik | Alias cek panel. |
| GET | `/v1/health` | publik | Health kanonis + jumlah dataset. |
| GET | `/v1/entries?q=&type=&limit=&offset=` | token bila diset | Cari/jelajah entri (`idiom`/`kosakata`/`istilah`/`kolokasi`/`aksara`/`bahasa-daerah`/`ipa`/`konjugasi`). |
| GET | `/v1/sources?q=&category=&status=&limit=&offset=` | token bila diset | Registry sumber bahasa/sastra (lisensi/atribusi); URL audit admin saja, backend saring sebelum member. |
| GET | `/v1/sources/{id}` | token bila diset | Satu sumber; tidak ketemu `404 source_not_found` + `suggestions`. |
| GET | `/v1/entries/{type}/{term}` | token bila diset | Lookup persis; `404 entry_not_found` + `suggestions`. |
| GET | `/v1/cache-entries/{key}` | token bila diset | Baca cache publik; `404 cache_entry_not_found`. |
| PUT | `/v1/cache-entries/{key}` | token bila diset | Tulis cache `{value, ttl_seconds?}`, key namespace dataset saja. |
| DELETE | `/v1/cache-entries/{key}` | token bila diset | Hapus cache. |

Route lama `/api/search`, `/api/kamus`, `/api/cache` tidak ada (404).

## Route backend utama baru (`/api/v1`)

| Method | Route | Guard | Keterangan |
| --- | --- | --- | --- |
| GET | `/api/v1/tools/entries?q=&type=&limit=&offset=` | publik, rate limit IP | Proxy `/v1/entries` panel (timeout 2,5 dtk, `limit` maks 100) + fallback subset lokal. |
| GET | `/api/v1/tools/entries/{type}/{term}` | publik, rate limit IP | Proxy lookup panel + fallback lokal; miss total `404 entry_not_found`. |
| GET | `/api/v1/admin/tools-api/config` | Super User / Admin Utama | `{enabled, base_url, token_configured, timeout_ms}` — token tidak tampil. |
| PUT | `/api/v1/admin/tools-api/config` | Super User / Admin Utama | `{enabled, base_url, token?, clear_token?}`; token kosong = pertahankan. |
| GET | `/api/v1/admin/tools-api/status` | Super User / Admin Utama | Probe `/v1/health` panel: reachable, latency, version, datasets. |

Admin biasa (custom permission set) ditolak `403` untuk
config/status. Base URL wajib host publik http/https
(localhost/IP privat/metadata ditolak, anti-SSRF).

## Cara config

1. Upload/extract zip panel (atau auto-update Git, lihat README
   panel), startup `node index.js`, cek `/health`.
2. Opsional tapi disarankan: isi env `API_TOKEN` di panel dengan
   nilai acak panjang buatan sendiri.
3. Di panel admin AKSPEN (Super User/Admin Utama): isi base URL
   panel, token yang sama, aktifkan. Cek status sampai
   `reachable: true`.
4. Sebelum panel diperbarui/dikonfigurasi, web utama tetap jalan
   dari fallback lokal + endpoint lama (`/api/v1/kbbi`,
   `/api/v1/akspen-glossary`, `/api/v1/english-dict`,
   `/api/v1/translate` tidak berubah).

## Kontrak entri + wiring frontend

Entri: `{type, term, meaning, example, detail, source, license,
source_id}`; respons `{total, count, results, has_more,
next_offset, source}`. `detail` memuat `kategori: …` dan/atau
`bahasa: …` (segmen dipisah `;`), sisa segmen bebas tampil di
popup. Frontend (`lib/toolsEntries.ts` +
`components/PanelEntries.tsx`) memakai `q` server-side,
pagination `offset` saat scroll, dan `total` panel sebagai
count tool. Respons `source: "local_fallback"` (panel mati)
diabaikan frontend: tiap tool menampilkan dataset
lokal/admin-nya sendiri yang lebih kaya.

| Type panel | Tool frontend | Fallback lokal/admin |
| --- | --- | --- |
| `idiom` | Idiom, Peribahasa & Majas | `ungkapanData.ts` (72) + glossary admin kind `ungkapan` |
| `kosakata` | Kosakata Sastra | glossary admin kind `sastra` |
| `istilah` | Kamus Istilah Kepenulisan | glossary admin kind `istilah` |
| `kolokasi` | Kolokasi & Frekuensi | subset lokal `areaG.ts` + frekuensi korpus lokal |
| `aksara` + `bahasa-daerah` | Alfabet, Aksara & Transliterasi (kartu Bahasa Daerah & Aksara Nusantara) | entri aksara lokal `areaH.ts` |

Entri admin/lokal menimpa entri panel beristilah sama.
Atribusi `source`/`license` per entri tampil sebagai teks di
popup detail (tanpa link sumber asli di UI member).

### Source_id dataset panel v2.1.0 (asli)

Panel v2.1.0 (repo `rizieqmaulana1004/akspen-api-panel`
commit `522bc48`) melaporkan source_id asli berikut; sama
persis dengan `PANEL_SOURCE_ID_ASSUMPTIONS` di
`lib/toolsEntries.ts` dan entry registry di
`frontend/lib/sourceRegistry.ts` (halaman Kredit dan Lisensi
otomatis memuatnya). Kill switch backend bekerja per
`source_id` ini (plus `panel-dataset` untuk mematikan proxy
panel seluruhnya).

| Type | Source_id | Lisensi | Entri ingest lokal v2.1.0 |
| --- | --- | --- | --- |
| `idiom` | `kaikki-sastra`, `wikipedia-id-ungkapan` | CC BY-SA 4.0 | 4.174 |
| `kosakata` | `kaikki-sastra`, `wikisumber-kosakata-klasik` | CC BY-SA 4.0; karya Wikisumber domain publik (penulis wafat <=1955), gloss CC BY-SA 4.0 | 3.964 |
| `istilah` | `kaikki-sastra`, `wikipedia-id-ungkapan` | CC BY-SA 4.0 | 1.165 |
| `kolokasi` | `korpus-kolokasi` | Tatoeba CC BY 2.0 FR + UD Indonesian GSD CC BY-SA 4.0 (per record) | 5.244 |
| `aksara` | `unicode-aksara`, `kaikki-bahasa-daerah` | Unicode License v3; Kaikki CC BY-SA 4.0 | 782 |
| `bahasa-daerah` | `kaikki-bahasa-daerah` | CC BY-SA 4.0 | 33.528 |

Angka entri = hasil ingest lokal panel v2.1.0; panel live
baru menyajikannya setelah zip v2.1.0 di-upload/restart di
panel (sebelum itu total live bisa masih kecil/fallback).
URL audit admin per sumber ada di registry (tidak tampil di
UI member).


## HTTPS panel + health (audit 2026-12-27)

- **Target: base URL panel wajib https.** Token panel dikirim
  backend utama sebagai `Authorization: Bearer …`; lewat http
  polos (panel Pterodactyl di port khusus) token melintas teks
  terang dan bisa dibaca siapa pun di jalur jaringan. Backend
  tetap menerima http supaya panel live tidak putus, tapi
  config/status admin menandai `transport_secure: false` +
  `transport_warning` selama masih http.
- Cara https tanpa mengubah panel: taruh reverse proxy/tunnel
  TLS di depan panel (mis. Cloudflare Tunnel / Caddy di host
  yang bisa menjangkau panel), lalu isi base URL `https://…`
  hasil proxy itu di admin. Backend sudah mendukung https
  penuh (validasi sertifikat bawaan Go, anti-SSRF tetap jalan).
- **Setelah pindah ke https, ganti token panel** (`API_TOKEN`
  di panel + token di admin) karena token lama pernah melintas
  http; jangan kirim token baru lewat chat.
- Health panel (`/health`, `/v1/health`) publik di panel itu
  sendiri: idealnya hanya `{ok:true}` tanpa versi/hitungan
  dataset/path. Dari sisi web utama, detail health (versi,
  datasets, latency, base_url) hanya keluar lewat
  `/api/v1/admin/tools-api/status|test` (Super User/Admin
  Utama); respons publik `/api/v1/tools/entries*` disaring
  allowlist field kontrak, field internal panel tidak
  diteruskan ke publik.
