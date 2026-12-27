# AKSPEN RUSA

Web komunitas belajar menulis dan bahasa: **Materi, Tes
Pemahaman, Ujian Praktik, Jalur Badge, Tools Belajar**
(Tanya AI, KBBI, Tesaurus, Kamus Bahasa Dunia, analisis AI,
dll.), dan **Studio Sastra** pribadi untuk menulis tanpa
menerbitkan. Warna navy/putih, logo emblem AKSPEN RUSA,
bahasa Indonesia saja.

Live di https://akspenrusa.my.id (VPS kecil: Go :8080,
Next.js :3000, PostgreSQL, Caddy). Role: Super User, Admin
Utama, Admin, Member, Pengunjung.

Yang **tidak ada** di AKSPEN RUSA (dan tidak boleh muncul di
UI/menu): novel publik/penerbitan karya, event, koin, saldo,
pembayaran, payout, marketplace, kontrak, escrow, fanfic,
komik, audiobook, role kreator lain, Pesan, pengikut/
mengikuti. Studio Sastra hanya menulis pribadi + ekspor
PDF/DOCX/TXT/MD/EPUB.

Repo ini berawal dari clone Novelovia (Next.js + Go +
PostgreSQL) yang diadaptasi; sebagian mesin lama masih ada
sebagai dead code tidak terhubung, pintu UI/route-nya ditutup.

Menu utama: **Beranda · Materi · Tools · Nulis**
(Admin di `/admin`, tersembunyi dari user biasa; Misi dan
panel Admin pintunya di menu profil).

## Struktur

```
frontend/   Next.js (App Router), jalan di :3000
backend/    Go API (chi) + migrations PostgreSQL, jalan di :8080
docker-compose.yml   PostgreSQL 16 + Redis untuk lokal
```

## Cara jalan lokal

Butuh: Docker (atau PostgreSQL 16 lokal), Go, Node.js + npm.

```bash
# 1. Database (dari root repo)
docker compose up -d
# PostgreSQL di :5432, Redis di :6379 (Redis warisan Novelovia,
# belum tentu kepakai AKSPEN). Password default di compose hanya
# untuk lokal; ganti lewat POSTGRES_PASSWORD di .env root bila perlu.

# 2. Backend
cp backend/.env.example backend/.env
# Edit backend/.env: isi DATABASE_URL sesuai compose di atas dan
# JWT_SECRET acak minimal 32 karakter. Jangan commit file ini.
cd backend
set -a; source .env; set +a
go run ./cmd/migrate up     # atau AUTO_MIGRATE=true saat API jalan
go run ./cmd/api            # :8080

# 3. Frontend (terminal lain, dari root repo)
cp frontend/.env.example frontend/.env.local
# NEXT_PUBLIC_API_URL=http://localhost:8080 (default contoh sudah benar)
cd frontend
npm install
npm run dev                 # :3000
```

Buka `http://localhost:3000`.

### Seed login Super User, Admin, dan Member (lokal saja)

Seed membuat akun login contoh per role AKSPEN. Password semua akun
seed sama, diambil dari env `AKSPEN_SEED_PASSWORD` yang kamu pilih
sendiri (min 12 karakter, tidak pernah di-hardcode/di-commit).
Jalankan dari `backend/` setelah migrasi (`AUTO_MIGRATE=true` atau
`go run ./cmd/migrate up`). Idempotent: jalan berkali-kali tidak
dobel, dan jalan ulang dengan password baru me-reset password semua
akun seed ke password baru itu (cara ganti password seed).

Akun saja (tanpa novel/event contoh), bash:

```bash
cd backend
SEED_ALL=true APP_ENV=dev AKSPEN_SEED_PASSWORD='<pilih sendiri>' go run ./cmd/seedall -accounts
```

Akun saja, PowerShell Windows:

```powershell
cd backend
$env:SEED_ALL="true"; $env:APP_ENV="dev"; $env:AKSPEN_SEED_PASSWORD="<pilih sendiri>"
go run ./cmd/seedall -accounts
```

Tanpa `-accounts` sekalian menanam 2 novel member (bab gratis) dan
1 event lomba contoh. Hapus semua seed:
`SEED_ALL=true APP_ENV=dev go run ./cmd/seedall -clean`
(PowerShell: set `$env:SEED_ALL`/`$env:APP_ENV` seperti di atas,
lalu `go run ./cmd/seedall -clean`).

| Role AKSPEN | Email login | Akses |
|---|---|---|
| Super User | `akspen_superuser@seed.akspen-rusa.local` | penuh, termasuk `/admin` dan kelola admin |
| Admin Utama | `akspen_adminutama@seed.akspen-rusa.local` | `/admin`, set izin karyawan penuh |
| Admin | `akspen_admin@seed.akspen-rusa.local` | `/admin`, izin terbatas (materi/Beranda/moderasi) |
| Member | `akspen_member1@seed.akspen-rusa.local` | menulis novel member, tidak bisa `/admin` |
| Member | `akspen_member2@seed.akspen-rusa.local` | sama seperti Member di atas |
| Pengunjung | `akspen_pengunjung@seed.akspen-rusa.local` | tampilan pembaca/pengunjung sambil login |

Login di halaman masuk web dengan email di tabel + password dari
`AKSPEN_SEED_PASSWORD` tadi. Seed menolak jalan di luar
`APP_ENV=dev/development/local/test`. Akun Super User hasil seed
adalah super_admin penuh: **selalu `-clean` sebelum deploy beneran**,
dan jangan pakai password seed yang sama dengan password akun asli.

Seed katalog Novelovia sudah tidak ada: perintah `seedcatalog`,
`seeddev`, dan `seedaudit` warisan Novelovia dihapus, `seedall` diganti
seed AKSPEN di atas. Pengecualian yang masih tersisa ada di
"Sisa pekerjaan" poin 1.

## Role AKSPEN dan pemetaan ke backend

Backend warisan hanya mengenal `users.role` =
`reader/author/admin/super_admin`, jadi role AKSPEN dipetakan begini:

| Role AKSPEN | Backend | Catatan |
|---|---|---|
| Super User | `super_admin` | Akses penuh, termasuk kelola admin. |
| Admin Utama | `admin` tanpa baris `admin_permissions` | Set izin karyawan penuh (default). |
| Admin | `admin` + `admin_permissions` terbatas | Seed memberi `overview, reports_read, reports_resolve, users_list, content_moderation, chat_manage`. Tanpa izin koin/payout/suspend. |
| Member | `author` + `account_type=creator` | Bisa menerbitkan novel member, portofolio otomatis dari aktivitas. |
| Pengunjung | tanpa akun | Hanya lihat yang publik. Akun `reader` hasil seed cuma buat mengecek tampilan ini sambil login. |

Perbedaan Admin Utama vs Admin saat ini hanya di set izin, belum ada
role backend tersendiri untuk Admin Utama. Label "Admin Utama" di UI
perlu diturunkan dari pemetaan ini (admin tanpa izin kustom), atau
nanti ditambah kolom role AKSPEN sendiri.

## Pendaftaran: persetujuan admin

Aturan produk: orang hanya bisa daftar setelah gabung grup AKSPEN
RUSA, dan akun aktif setelah **disetujui admin**. Anti-copas berlaku
di semua halaman kecuali admin (lihat di bawah).

Status implementasi jujur: **backend belum punya alur persetujuan
ini**. Registrasi warisan Novelovia langsung membuat akun aktif
(`reader`/`creator`), belum ada status pending/approved, antrean
persetujuan admin, atau gerbang "sudah gabung grup". Ini pekerjaan
backend yang masih harus dibuat (kolom status member + endpoint
approve/reject + blokir login/fitur member sebelum disetujui), dan
UI pendaftaran harus menyesuaikan. Sampai itu jadi, jangan buka
pendaftaran publik.

## Anti-copas

Aturan produk: teks materi dan novel member tidak bisa dicopas
pengunjung/member; admin dikecualikan (perlu copas untuk moderasi).
Di sisi backend sudah ada deteksi scraper/bot dan throttle akses bab
warisan Novelovia. Pemblokiran copy/select/context-menu adalah
pekerjaan frontend dan sifatnya penghalang kasual saja: teks yang
sudah terkirim ke browser pada dasarnya tetap bisa diambil orang yang
ngotot, jadi jangan dijanjikan sebagai perlindungan mutlak.

## Materi dan Beranda dinamis

Materi adalah artikel server-side (`akspen_materials`, migrasi
`000095`): admin menambah/edit/hapus dari `/admin` layaknya bikin
artikel (judul, tema, ringkasan, isi paragraf, gambar infografis
URL/upload, status draf/terbit/Segera). Publik membaca daftar +
detail dari `GET /api/v1/akspen-materials`, cari dan filter tema
dari server; draf tidak pernah keluar. Materi awal (POV Ruangan,
Dialog Natural, Dialog Aksi dan Dialog Tag, Deskripsi terbit;
Paragraf dan Narasi/Plot/KBBI Segera) masuk lewat migrasi
idempotent.

Konfigurasi Beranda juga server-side (`akspen_home_config`):
hero sambutan + materi/novel hero, pengumuman, event yang
ditonjolkan, materi dan novel pilihan, section yang tampil dan
urutannya, diatur dari `/admin` (`PUT /api/v1/admin/akspen-home`)
dan dibaca Beranda publik dari `GET /api/v1/akspen-home`. User
biasa tidak bisa mengubah keduanya (guard role + permission
server).

## Backend hardening (2026-12-27, lokal, belum deploy)

Batch backend Area A, migrasi `000119_akspen_backend_hardening`
(up/down). Belum dipasang ke live dari repo ini:

- **Alamat publik**: di luar `APP_ENV=dev`, tautan email/redirect
  tidak pernah memakai `localhost` sisa konfigurasi dev
  (`FRONTEND_BASE_URL`/`APP_BASE_URL` localhost diabaikan, fallback
  origin CORS publik lalu `https://akspenrusa.my.id`). Host
  `www.*` di-redirect 308 ke apex di backend; contoh Caddy untuk
  frontend ada di `ops/Caddyfile.example` (belum terpasang).
  Sitemap/robots adalah file frontend, bukan backend.
- **Tanya AI**: anggaran total satu permintaan 50 detik untuk
  utama + semua cadangan (sebelumnya 45 detik per provider);
  slot provider ber-key kosong dilewati, cadangan lengkap tetap
  melayani walau utama kosong; refund kuota saat upstream gagal
  memakai konteks segar supaya tidak ikut kedaluwarsa.
- **Popup pengumuman**: link eksternal (mis. grup WhatsApp)
  tidak lagi dikirim mentah di JSON publik
  `GET /api/v1/akspen-announcements`; `link_url` menunjuk
  `GET /api/v1/akspen-announcements/{id}/go` (rate-limit
  30/menit/IP, no-store) yang me-redirect saat diklik. Tamu
  tetap bisa gabung dari popup, scraper tidak panen link mentah.
- **Ganti email**: alamat baru jadi `pending_email` dan baru
  berlaku setelah token verifikasi ke alamat baru dipakai;
  email lama tetap aktif sampai saat itu. Respons
  `PATCH /me/email` membawa `pending_email` +
  `email_verification_required: true`; `/me` membawa
  `pending_email`.
- **Akun buatan admin** (`POST /admin/users`, `POST /admin/admins`)
  wajib ganti password awal: login/`/me` membawa
  `must_change_password`, endpoint lain menjawab 403
  `password_change_required` sampai `POST /me/change-password`
  berhasil (reset password lewat email juga membersihkannya).
- **Unggahan gambar**: registry `akspen_uploads` untuk kuota
  total per user (`UPLOAD_USER_QUOTA_MB`, default 50) dan global
  (`UPLOAD_TOTAL_QUOTA_MB`, default 2048; 0 = tanpa batas),
  cleanup oportunistik file terdaftar >7 hari yang tidak
  dirujuk lagi, dan serve gambar streaming (range/conditional,
  tanpa memuat file utuh ke memori).
- **Translate proxy** `GET /api/v1/translate` sekarang wajib
  login + rate-limit per user/IP (sebelumnya publik).
- **Quiz**: respons submit tidak lagi membawa `correct_count`
  (oracle tebakan kunci), maks 20 attempt/materi/24 jam, satu
  sesi aktif per member+materi, sesi kedaluwarsa dibersihkan.
- **Audit log**: mutasi admin AKSPEN (materi, tipe, kamus, quiz/
  praktik, badge, pengumuman/bank, Beranda, tools/AI config,
  kamus custom, email kirim/routing) tercatat di
  `admin_audit_log`.
- **Notifikasi**: komentar/balasan materi dan kiriman/hasil
  penilaian praktik membuat notifikasi in-app (kategori
  `materi`/`praktik`).
- **Warisan dimatikan 410**: extras editor/translator/
  illustrator/voice (`/me/editor|translator|illustrator|voice/*`,
  `/author/editor-dashboard`), reading list novel, like novel,
  portfolio publik + serve portfolio/komik.

## Sisa pekerjaan (jujur, per 2026-12-27)

1. **Migration `000002_seed` masih menanam 7 novel katalog Novelovia**
   (bab 3 terkunci koin) di database fresh. Belum dihapus karena
   banyak test integrasi backend bergantung pada slug seed itu.
   Perlu migration purge baru + fixture test AKSPEN, atau keputusan
   sadar untuk mempertahankannya selama masa adaptasi. Seed AKSPEN
   (`seedall -clean`) tidak menghapus baris warisan ini.
2. **Pendaftaran persetujuan admin belum ada** (lihat di atas).
3. **Mesin Novelovia masih ada di backend sebagai dead code**:
   tabel/handler koin, marketplace, kontrak, payout, adaptasi,
   pembayaran, extras role kreator, reading list, dan like novel
   tidak ter-route lagi (rute warisannya menjawab 410
   `feature_removed`). Pencabutan total tabel/kode adalah
   pekerjaan besar (migration + test) dan belum dijadwalkan.
4. **Nama warisan tinggal internal**: branding yang tampil ke user
   (UI, title/meta/OG, email, error, log prefix, hero slide dan nama
   platform di DB lewat migration `000100_akspen_rebrand`) sudah
   AKSPEN RUSA. Yang masih bernama lama hanya yang tidak tampil:
   module Go `novelovia/backend`, cookie/storage key `novelovia_*`,
   nama container/volume compose `aksara-*`, dan package frontend
   `novelovia-frontend`. Rename internal itu aman dilakukan
   bertahap, jangan asal sed (sesi/draft user bisa ikut hilang).
5. **Event lomba memakai tabel warisan `coin_events`**
   (`category='lomba'`, `audience='creator'`). Kolom `reward_coins`
   wajib > 0 menurut schema, jadi seed mengisinya 1 sebagai
   placeholder: itu **bukan** hadiah koin dan UI tidak boleh
   menampilkannya sebagai hadiah.
6. Materi Paragraf dan Narasi, Plot, KBBI masih ditahan.
7. Domain produksi `akspenrusa.my.id` di VPS kecil (Caddy +
   Go + Next.js + PostgreSQL); `docker-compose.yml` hanya lokal.
   Caddyfile live tidak disimpan di repo, contohnya di
   `ops/Caddyfile.example`.

## Email (Resend, fallback Cloudflare)

Pengiriman email verifikasi + lupa password memakai Resend bila
`RESEND_API_KEY` terisi (key send-only cukup; `RESEND_FROM`
pengirim, kosong = `EMAIL_FROM`). Resend menolak (domain belum
terverifikasi/kuota) → fallback Cloudflare Email Sending API,
lalu SMTP lama (`SMTP_*`). Domain pengirim harus terverifikasi
di Resend (DKIM/SPF/MX di DNS Cloudflare) sebelum bisa kirim ke
member umum.

Langkah di Cloudflare (domain `akspenrusa.my.id`):

1. Dashboard Cloudflare → Compute → Email Service → **Email
   Sending** → **Onboard Domain** → pilih `akspenrusa.my.id`.
   Cloudflare menambahkan record DNS pengiriman (SPF, DKIM, dan
   DMARC bila diminta) — setujui/aktifkan, tunggu status domain
   siap kirim.
2. Alamat pengirim admin memakai subdomain, misalnya
   `rizz@admin.akspenrusa.my.id`. Pastikan subdomain `admin`
   ikut terkonfigurasi pengiriman di Email Sending (onboard
   subdomain bila diminta dashboard).
3. **Email Routing** buat alamat admin yang sama, teruskan ke
   Gmail admin, supaya balasan ke `rizz@admin.akspenrusa.my.id`
   masuk ke Gmail. Email Routing hanya menerima/meneruskan,
   pengiriman tetap lewat Email Sending.
4. Buat API token Cloudflare dengan permission **Email Sending:
   Edit** (account token, batasi ke akun ini saja).
5. Isi `backend/.env` di VPS (jangan commit token ke repo):

   ```env
   CLOUDFLARE_ACCOUNT_ID=<account id Cloudflare>
   CLOUDFLARE_EMAIL_API_TOKEN=<api token email sending>
   EMAIL_FROM=rizz@admin.akspenrusa.my.id
   EMAIL_FROM_NAME=AKSPEN RUSA
   APP_BASE_URL=https://akspenrusa.my.id
   ```

6. Restart backend, lalu uji daftar akun baru / lupa password dan
   cek Activity log Email Sending di dashboard.

Catatan: plan gratis Cloudflare bisa membatasi penerima hanya ke
alamat tujuan terverifikasi; bila email ke member umum ditolak
`recipient_plan_restricted`, naikkan plan atau pakai fallback
SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_FROM`).

## Panel Admin Email (kirim, inbox, penerusan)

Section **Email** di `/admin` (hanya admin):

- **Kirim**: compose dari `EMAIL_FROM` lewat Cloudflare Email
  Sending, riwayat kirim tersimpan.
- **Inbox**: email masuk lewat Cloudflare Email Worker contoh di
  `docs/cloudflare-email-worker.js`. Pasang worker itu sebagai
  action routing rule alamat admin, isi vars `WEBHOOK_URL`
  (`https://akspenrusa.my.id/api/v1/webhooks/akspen-email`),
  `WEBHOOK_SECRET`, dan opsional `FORWARD_TO` Gmail admin.
- **Penerusan**: CRUD aturan Email Routing + destination address
  lewat API Cloudflare dari panel admin. Destination baru harus
  klik link verifikasi di inbox tujuan sebelum bisa dipakai.

Env tambahan di `backend/.env` VPS (jangan commit token):

```env
CLOUDFLARE_ZONE_ID=<zone id akspenrusa.my.id>
CLOUDFLARE_EMAIL_ROUTING_TOKEN=<token Email Routing Rules/Addresses Edit>
AKSPEN_EMAIL_WEBHOOK_SECRET=<secret acak panjang, sama dengan worker>
```

## Aturan repo

- Jangan commit `.env`/secret apa pun; hanya `*.env.example` berisi
  placeholder. `.gitignore` root sudah menutup env, `node_modules/`,
  `.next/`, `uploads/`, dan `data/`.
- Jangan push tanpa persetujuan pemilik repo.
- Perubahan frontend dan backend diuji terpisah: backend
  `go vet ./...` + `go test ./...` dari `backend/` (test integrasi
  butuh `TEST_DATABASE_URL`, tanpa itu mereka skip), frontend
  `npm run typecheck` + `npm run build` dari `frontend/`.

## Aset biner (.b64)

Snapshot push GitHub hanya menerima teks UTF-8, jadi aset biner
baru disimpan sebagai base64 di samping nama aslinya:
`frontend/public/hero-akspen.webp.b64`,
`frontend/public/karakter-hero.webp.b64`,
`frontend/public/karakter-unduh.webp.b64`, dan
`frontend/public/unduh/akspen-rusa.apk.b64`.
Sesudah clone/pull, pulihkan file aslinya:

```bash
for f in frontend/public/*.webp.b64 frontend/public/unduh/*.apk.b64; do
  base64 -d "$f" > "${f%.b64}"
done
```
