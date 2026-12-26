#!/usr/bin/env bash
# Restore AKSPEN RUSA dari backup ops/backup.sh.
# BERBAHAYA: menimpa database target. Guard berlapis:
#   1) wajib ketik persis RESTORE-AKSPEN (atau env RESTORE_CONFIRM)
#   2) TARGET_DB_CONFIRM harus sama dengan nama DB target
#   3) checksum .sha256 diverifikasi bila ada
# DRY_RUN=1 hanya mencetak rencana, tidak menjalankan apa pun.
set -euo pipefail
umask 077

BACKUP_FILE="${1:-}"
UPLOADS_FILE="${2:-}"
UPLOAD_DIR="${UPLOAD_DIR:-}"
DRY_RUN="${DRY_RUN:-0}"

die() { printf '[restore] ERROR: %s\n' "$*" >&2; exit 1; }
[ -n "$BACKUP_FILE" ] || die "pakai: restore.sh <akspen-db-*.dump> [akspen-uploads-*.tar.gz]"
[ -f "$BACKUP_FILE" ] || die "file backup tidak ada: $BACKUP_FILE"

target_db="${PGDATABASE:-}"
if [ -z "$target_db" ] && [ -n "${DATABASE_URL:-}" ]; then
  target_db="(dari DATABASE_URL)"
fi
[ -n "$target_db" ] || die "PGDATABASE wajib diisi (atau DATABASE_URL)"

verify_checksum() {
  local f="$1"
  if [ -f "$f.sha256" ]; then
    (cd "$(dirname "$f")" && sha256sum -c "$(basename "$f").sha256") \
      || die "checksum tidak cocok: $f"
  else
    printf '[restore] PERINGATAN: %s.sha256 tidak ada\n' "$f" >&2
  fi
}
verify_checksum "$BACKUP_FILE"
if [ -n "$UPLOADS_FILE" ]; then
  [ -f "$UPLOADS_FILE" ] || die "arsip uploads tidak ada: $UPLOADS_FILE"
  [ -n "$UPLOAD_DIR" ] || die "UPLOAD_DIR wajib diisi untuk restore uploads"
  verify_checksum "$UPLOADS_FILE"
  # Tolak path absolut / traversal di dalam arsip.
  if tar -tzf "$UPLOADS_FILE" | grep -Eq '^/|(^|/)\.\.(/|$)'; then
    die "arsip uploads mengandung path berbahaya, berhenti"
  fi
fi

printf '[restore] Target DB : %s\n' "$target_db"
printf '[restore] Backup    : %s\n' "$BACKUP_FILE"
[ -n "$UPLOADS_FILE" ] && printf '[restore] Uploads   : %s -> %s\n' \
  "$UPLOADS_FILE" "$UPLOAD_DIR"
printf '[restore] Pastikan aplikasi berhenti / maintenance dulu.\n'

if [ "$DRY_RUN" = "1" ]; then
  printf '[restore] DRY_RUN: tidak ada yang dijalankan.\n'
  exit 0
fi

# Guard 1+2: konfirmasi eksplisit, tidak cukup sekadar "y".
confirm="${RESTORE_CONFIRM:-}"
if [ -z "$confirm" ]; then
  printf 'Ketik RESTORE-AKSPEN untuk lanjut: '
  read -r confirm
fi
[ "$confirm" = "RESTORE-AKSPEN" ] || die "konfirmasi salah, batal"
command -v pg_restore >/dev/null 2>&1 || die "pg_restore tidak ditemukan"
[ "${TARGET_DB_CONFIRM:-}" = "$target_db" ] \
  || die "TARGET_DB_CONFIRM harus sama persis dengan DB target ($target_db)"

if [ -n "${DATABASE_URL:-}" ] && [ -z "${PGDATABASE:-}" ]; then
  pg_restore --clean --if-exists --no-owner --no-privileges \
    --dbname="$DATABASE_URL" "$BACKUP_FILE"
else
  pg_restore --clean --if-exists --no-owner --no-privileges \
    --dbname="$PGDATABASE" "$BACKUP_FILE"
fi
printf '[restore] database selesai\n'

if [ -n "$UPLOADS_FILE" ]; then
  parent="$(dirname "$UPLOAD_DIR")"
  mkdir -p "$parent"
  tar -xzf "$UPLOADS_FILE" -C "$parent"
  printf '[restore] uploads selesai -> %s\n' "$UPLOAD_DIR"
fi
printf '[restore] Verifikasi manual: /health, Beranda, /materi, login admin.\n'
