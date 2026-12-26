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
| GET | `/v1/entries?q=&type=&limit=&offset=` | token bila diset | Cari/jelajah entri (`idiom`/`kosakata`/`ipa`/`konjugasi`/`bahasa-daerah`/`aksara`). |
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
| GET | `/api/v1/tools/entries?q=&type=&limit=&offset=` | publik, rate limit IP | Proxy `/v1/entries` panel (timeout 2,5 dtk) + fallback subset lokal. |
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
   panel (mis. `http://id2.lexdigitalhost.web.id:25569`), token
   yang sama, aktifkan. Cek status sampai `reachable: true`.
4. Sebelum panel diperbarui/dikonfigurasi, web utama tetap jalan
   dari fallback lokal + endpoint lama (`/api/v1/kbbi`,
   `/api/v1/akspen-glossary`, `/api/v1/english-dict`,
   `/api/v1/translate` tidak berubah).
