# Ops AKSPEN RUSA (lokal, belum dipasang live)

- `backup.sh` — pg_dump custom format + arsip `UPLOAD_DIR`,
  checksum SHA-256, retensi `RETENTION_DAYS`/`RETENTION_MIN`,
  lock anti-tumpang-tindih, rsync offsite opsional.
- `restore.sh` — restore dengan guard ketik `RESTORE-AKSPEN` +
  `TARGET_DB_CONFIRM` + verifikasi checksum; `DRY_RUN=1` aman.
- `healthcheck.sh` — cek Beranda, `/materi`, `/health`; alert
  hanya setelah 2 gagal berurutan, sekali per insiden.
- `ops.env.example` — placeholder konfigurasi (tanpa secret asli).
- `Caddyfile.example` — contoh Caddy apex + redirect www ke apex
  (belum terpasang live; sesuaikan + validate sebelum pakai).
- `akspen.cron.example`, `systemd/` — contoh jadwal, pilih salah satu.

Runbook lengkap: `docs/ops-produksi.md`. Tidak ada yang terpasang
ke live dari folder ini; pemasangan manual setelah persetujuan.
