# Runbook Ops Produksi AKSPEN RUSA

Status: **disiapkan lokal, belum dipasang ke live.** Tidak ada
deploy, restart, cron, atau timer yang diaktifkan dari dokumen
ini. Pemasangan di server dilakukan manual setelah persetujuan
pemilik, satu langkah sekali jalan, lalu diverifikasi di live.
Semua nilai di sini placeholder — secret asli tidak pernah
ditulis di repo, docs, atau chat.

Isi folder `ops/`:

| File | Fungsi |
|---|---|
| `ops/backup.sh` | `pg_dump` custom format + arsip uploads, checksum SHA-256, retensi, lock |
| `ops/restore.sh` | Restore dengan guard konfirmasi + verifikasi checksum |
| `ops/healthcheck.sh` | Cek Beranda, `/materi`, `/health`; alert setelah 2 gagal berurutan |
| `ops/ops.env.example` | Contoh konfigurasi placeholder |
| `ops/akspen.cron.example` | Contoh cron (pilih ini **atau** systemd) |
| `ops/Caddyfile.example` | Contoh Caddy: www redirect ke apex, /api+/uploads ke Go, sisanya Next.js |
| `ops/systemd/*.service/.timer` | Contoh systemd timer |

## 1. Persiapan di server (manual, sekali)

1. Pastikan `pg_dump`/`pg_restore` versi sama atau lebih baru
   dari PostgreSQL server, plus `curl`, `tar`, `sha256sum`,
   `flock` (util-linux), dan `rsync` bila offsite dipakai.
2. Buat user layanan khusus (contoh `akspen`), direktori
   `/var/backups/akspen-rusa` (0700, milik user itu) dan
   `/var/lib/akspen-rusa-health`.
3. Salin `ops/ops.env.example` ke `/etc/akspen/ops.env`,
   `chmod 600`, isi nilai asli **langsung di server**.
   Password DB lebih aman lewat `~/.pgpass` (0600) milik user
   layanan daripada `DATABASE_URL` (URL bisa terlihat di daftar
   proses).
4. Samakan `UPLOAD_DIR` dengan `UPLOAD_DIR` backend dan
   `HEALTH_URL` dengan route `/health` backend yang sebenarnya
   (subdomain API bila `/health` tidak diekspos di domain utama).
5. Uji manual dulu sebelum dijadwalkan:
   `set -a; . /etc/akspen/ops.env; set +a; ops/backup.sh`,
   lalu `sha256sum -c` pada hasilnya dan `ops/healthcheck.sh`.
6. Jadwalkan salah satu: cron contoh **atau** systemd timer
   (`systemctl enable --now akspen-backup.timer akspen-health.timer`
   setelah unit disalin ke `/etc/systemd/system/` dan path/user
   disesuaikan). Cek `systemctl list-timers` / log pertama.

Catatan RAM kecil: backup `pg_dump` + `tar` uploads jalan
berurutan dan ringan; jadwalkan di jam sepi (contoh 02:15).
Healthcheck tiap 5 menit hanya 3 request GET.

## 2. Backup

- Harian: `akspen-db-<UTC>.dump` + `akspen-uploads-<UTC>.tar.gz`,
  masing-masing dengan `.sha256` yang langsung diverifikasi.
- Retensi: lebih tua dari `RETENTION_DAYS` (contoh 14) dihapus,
  tapi `RETENTION_MIN` (contoh 3) terbaru selalu disimpan.
- Offsite: isi `BACKUP_RSYNC_TARGET` bila ada tujuan rsync;
  tanpa `--delete` supaya kesalahan lokal tidak menular.
  Backup yang hanya ada di VPS yang sama bukan backup penuh —
  target offsite (storage lain) tetap dianjurkan.
- Cek berkala (mingguan): file terbaru ada, ukuran masuk akal,
  `sha256sum -c` lolos, log tidak error.

## 3. Restore (drill dan darurat)

Drill dulu di database kosong terpisah, bukan langsung produksi:

```bash
PGDATABASE=akspen_drill DRY_RUN=1 ops/restore.sh <file.dump> <uploads.tar.gz>
PGDATABASE=akspen_drill TARGET_DB_CONFIRM=akspen_drill \
  ops/restore.sh <file.dump> <uploads.tar.gz>
# ketik persis: RESTORE-AKSPEN
```

Checklist sesudah restore: `/health` 200, Beranda dan `/materi`
tampil, login admin bisa, materi + gambar uploads tampil,
jumlah member/materi masuk akal dibanding catatan terakhir.
Restore produksi: umumkan maintenance, hentikan aplikasi,
backup kondisi terakhir dulu (walau rusak), baru restore,
verifikasi checklist yang sama, baru buka lagi.
Guard script: checksum diverifikasi, arsip uploads dengan path
absolut/`..` ditolak, konfirmasi salah = batal.

## 4. Monitoring

- `healthcheck.sh` mengecek `BASE_URL/`, `BASE_URL/materi`,
  `HEALTH_URL` (harus HTTP 200, timeout `HEALTH_TIMEOUT`).
- Alert hanya setelah `ALERT_AFTER=2` kegagalan berurutan
  (anti-noise), sekali per insiden, plus notifikasi pulih.
- Tujuan alert: `ALERT_WEBHOOK_URL` (payload JSON generik
  `{"text": ...}`) atau `ALERT_CMD` untuk format provider lain.
  URL webhook adalah secret: simpan hanya di `/etc/akspen/ops.env`.
- Uji alert: arahkan `BASE_URL` sementara ke port mati di
  lingkungan uji, jalankan 2 kali, pastikan tepat satu alert;
  kembalikan, jalankan sekali, pastikan notifikasi pulih.
- Batasannya: monitoring dari server sendiri tidak mendeteksi
  VPS/domain mati total. Pertimbangkan uptime checker eksternal
  gratis yang mengecek Beranda dari luar.

## 5. Checklist aktivasi email Cloudflare

Email dibangun tapi aktivasi belum terbukti; uji berurutan dan
catat hasilnya (tanpa menempel secret):

- [ ] Domain di Cloudflare, DNS aktif; MX Email Routing sesuai
      petunjuk Cloudflare, tidak bentrok MX lama.
- [ ] SPF, DKIM, DMARC terpasang sesuai nilai dari dashboard
      provider pengirim; tidak ada record ganda yang konflik.
- [ ] Destination address Email Routing sudah **verified**
      (klik link verifikasi di inbox tujuan).
- [ ] Rule routing (mis. alamat admin/support) mengarah ke
      destination yang benar; catch-all hanya bila disengaja.
- [ ] Worker email (bila dipakai, `docs/cloudflare-email-worker.js`)
      ter-deploy dengan binding/secret webhook yang sama dengan
      backend (`AKSPEN_EMAIL_WEBHOOK_SECRET` sinkron dua sisi).
- [ ] Token API Cloudflare untuk email terpisah dan sempit
      (lihat §6), terpasang hanya di server/panel Super User.
- [ ] Tes terima: kirim dari alamat luar (mis. Gmail pribadi)
      ke alamat domain → masuk inbox tujuan/panel Admin Email,
      tidak nyangkut spam, header SPF/DKIM/DMARC `pass`.
- [ ] Tes kirim: kirim dari panel/fitur aplikasi ke alamat luar
      → diterima, From/nama pengirim benar, balasannya masuk.
- [ ] Tes alur aplikasi: verifikasi email/reset password akun uji
      sampai tuntas (link bisa diklik, kedaluwarsa wajar).
- [ ] Catat tanggal, alamat uji, hasil tiap langkah di catatan
      ops (tanpa isi secret/token).

## 6. Rotasi dan penyempitan token/secret

Prinsip umum: buat kredensial baru → pasang → uji → cabut yang
lama. Jangan cabut dulu baru pasang (downtime), jangan simpan
nilai di chat/repo/docs, satu token satu keperluan, masa
berlaku sependek yang praktis.

- **Token Cloudflare**: buat token custom, bukan Global API Key.
  Scope hanya zone domain AKSPEN, permission seminimal tugasnya
  (DNS edit hanya bila perlu; Email Routing/Workers hanya yang
  dipakai), batasi IP server bila memungkinkan, beri expiry.
  Token lama yang pernah dibagikan luas: buat pengganti sempit,
  pasang, uji, lalu revoke token lama di dashboard.
- **Kunci AI (Gemini/SumoPod/Groq)**: rotasi dari dashboard
  provider, pasang lewat panel admin (Super User), uji Tanya AI
  sekali, revoke kunci lama. Kunci yang pernah lewat chat
  dianggap terekspos: rotasi, bukan sekadar dipindah.
- **Password database**: ganti di PostgreSQL + env server +
  `.pgpass` dalam satu jendela maintenance singkat; uji
  `/health` dan login sesudahnya.
- **`JWT_SECRET`**: rotasi membuat semua sesi/token lama tidak
  valid (semua user login ulang). Jadwalkan, umumkan, jangan
  digabung perubahan besar lain.
- **`AKSPEN_EMAIL_WEBHOOK_SECRET`**: ganti serentak di Worker
  dan backend; uji kirim/terima (§5) sesudahnya.
- **`PLATFORM_CONFIG_ENCRYPTION_KEY`**: **jangan** dirotasi
  sembarangan — data terenkripsi lama (mis. kredensial provider
  di panel) bisa tidak terbaca. Rotasi hanya dengan rencana
  re-encrypt/migrasi yang teruji di salinan data.
- **Password Super User/admin**: ganti berkala, unik, tidak
  dipakai di layanan lain; simpan di password manager/Secure
  Vault, bukan chat.
- **Kredensial lain warisan Novelovia** (Midtrans, Google OAuth,
  SMTP, WhatsApp, Xendit) yang tidak dipakai AKSPEN: kosongkan
  dari env produksi AKSPEN; rotasi/cabut di provider bila pernah
  terekspos.

Checklist tiap rotasi: [ ] nilai baru dibuat, [ ] terpasang di
tempat yang benar (0600), [ ] fitur terkait teruji, [ ] nilai
lama dicabut, [ ] tanggal + penanggung jawab dicatat tanpa
menulis nilainya.

## 7. Insiden singkat

1. Alert masuk → cek manual Beranda, `/materi`, `/health` dari
   luar; bedakan gangguan jaringan sesaat vs aplikasi mati.
2. Cek log aplikasi + `journalctl`/log cron, disk penuh
   (`df -h`), memori, status PostgreSQL.
3. Rollback deploy terakhir bila insiden mulai tepat sesudahnya.
4. Restore hanya bila data rusak/hilang — ikuti §3.
5. Sesudah pulih: catat penyebab, durasi, tindakan; perbaiki
   runbook ini bila ada langkah yang meleset.

## 8. Halaman maintenance saat deploy

Halaman statis `ops/maintenance/maintenance.html` (salinan sama di
`frontend/public/maintenance.html`) dilayani Caddy langsung, jadi
tetap tampil walau frontend/backend sedang restart. Toggle di VPS:

```bash
sudo ops/maintenance/maintenance.sh on     # semua path -> 503 + halaman maintenance
# ... deploy ...
sudo ops/maintenance/maintenance.sh off    # routing normal lagi
sudo ops/maintenance/maintenance.sh status
```

Caddyfile live meng-`import /etc/caddy/akspen-routes.caddy`;
script menukar isi file itu antara `routes.normal` dan
`routes.maintenance`, lalu `caddy validate` + reload. Selalu
backup dulu sebelum deploy, dan pastikan `off` sesudahnya
(cek Beranda 200 dari luar).
