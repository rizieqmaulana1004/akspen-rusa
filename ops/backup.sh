#!/usr/bin/env bash
# Backup AKSPEN RUSA: pg_dump (custom format) + arsip uploads,
# checksum SHA-256, retensi. LOKAL/contoh — belum dipasang live.
# Konfigurasi lewat environment (lihat ops/ops.env.example).
# Password DB jangan ditulis di script: pakai ~/.pgpass (0600)
# atau PGPASSWORD dari file env 0600 di server.
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/akspen-rusa}"
UPLOAD_DIR="${UPLOAD_DIR:-}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
RETENTION_MIN="${RETENTION_MIN:-3}"
BACKUP_RSYNC_TARGET="${BACKUP_RSYNC_TARGET:-}"
DATABASE_URL="${DATABASE_URL:-}"

log() { printf '[backup] %s\n' "$*"; }
die() { printf '[backup] ERROR: %s\n' "$*" >&2; exit 1; }

command -v pg_dump >/dev/null 2>&1 || die "pg_dump tidak ditemukan"
command -v sha256sum >/dev/null 2>&1 || die "sha256sum tidak ditemukan"
case "$RETENTION_DAYS" in ''|*[!0-9]*) die "RETENTION_DAYS harus angka";; esac
case "$RETENTION_MIN" in ''|*[!0-9]*) die "RETENTION_MIN harus angka";; esac

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

# Satu backup saja dalam satu waktu.
exec 9>"$BACKUP_DIR/.backup.lock"
if command -v flock >/dev/null 2>&1; then
  flock -n 9 || die "backup lain sedang berjalan"
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
db_file="$BACKUP_DIR/akspen-db-$stamp.dump"
tmp_file="$db_file.tmp"
trap 'rm -f "$tmp_file"' EXIT

log "pg_dump -> $db_file"
if [ -n "$DATABASE_URL" ]; then
  # Catatan: URL bisa terlihat di daftar proses; di produksi
  # lebih aman PG* + .pgpass. DATABASE_URL hanya fallback.
  pg_dump --format=custom --no-owner --no-privileges \
    --dbname="$DATABASE_URL" --file="$tmp_file"
else
  : "${PGDATABASE:?PGDATABASE wajib diisi (atau DATABASE_URL)}"
  pg_dump --format=custom --no-owner --no-privileges --file="$tmp_file"
fi
[ -s "$tmp_file" ] || die "hasil pg_dump kosong"
mv "$tmp_file" "$db_file"
trap - EXIT

files=("$db_file")
if [ -n "$UPLOAD_DIR" ]; then
  [ -d "$UPLOAD_DIR" ] || die "UPLOAD_DIR tidak ada: $UPLOAD_DIR"
  uploads_file="$BACKUP_DIR/akspen-uploads-$stamp.tar.gz"
  log "uploads -> $uploads_file"
  tar -czf "$uploads_file.tmp" -C "$(dirname "$UPLOAD_DIR")" \
    "$(basename "$UPLOAD_DIR")"
  mv "$uploads_file.tmp" "$uploads_file"
  files+=("$uploads_file")
else
  log "UPLOAD_DIR kosong: uploads dilewati (isi di ops.env bila ada)"
fi

# Checksum per file + verifikasi langsung setelah ditulis.
for f in "${files[@]}"; do
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$f")" > "$(basename "$f").sha256")
  (cd "$BACKUP_DIR" && sha256sum -c "$(basename "$f").sha256" >/dev/null) \
    || die "checksum gagal: $f"
  log "ok $(basename "$f") ($(du -h "$f" | cut -f1))"
done

# Retensi: hapus pasangan backup+checksum lebih tua dari
# RETENTION_DAYS, tapi selalu sisakan RETENTION_MIN terbaru.
prune() {
  local pattern="$1"
  local -a all=()
  local f count i
  while IFS= read -r f; do all+=("$f"); done < <(
    find "$BACKUP_DIR" -maxdepth 1 -type f -name "$pattern" \
      ! -name '*.sha256' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-
  )
  count="${#all[@]}"
  for ((i = 0; i < count; i++)); do
    if [ "$i" -ge "$RETENTION_MIN" ] && \
       [ -n "$(find "${all[$i]}" -mtime +"$RETENTION_DAYS" -print)" ]; then
      log "retensi: hapus ${all[$i]}"
      rm -f "${all[$i]}" "${all[$i]}.sha256"
    fi
  done
}
prune 'akspen-db-*.dump'
prune 'akspen-uploads-*.tar.gz'

# Offsite opsional (placeholder): rsync tanpa --delete supaya
# kesalahan retensi lokal tidak ikut menghapus salinan jauh.
if [ -n "$BACKUP_RSYNC_TARGET" ]; then
  command -v rsync >/dev/null 2>&1 || die "rsync tidak ditemukan"
  log "rsync -> $BACKUP_RSYNC_TARGET"
  rsync -a "$BACKUP_DIR"/akspen-* "$BACKUP_RSYNC_TARGET"/
fi

log "selesai $stamp"
