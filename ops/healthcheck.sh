#!/usr/bin/env bash
# Monitoring AKSPEN RUSA: cek Beranda, /materi, dan /health.
# Alert HANYA setelah ALERT_AFTER (default 2) kegagalan
# berurutan, sekali per insiden; pulih = alert pemulihan.
# Tanpa ALERT_WEBHOOK_URL/ALERT_CMD, alert ditulis ke stderr
# + logger (syslog) saja. Belum dipasang live.
set -euo pipefail

BASE_URL="${BASE_URL:-https://akspenrusa.my.id}"
HEALTH_URL="${HEALTH_URL:-$BASE_URL/health}"
STATE_DIR="${STATE_DIR:-/var/lib/akspen-rusa-health}"
ALERT_AFTER="${ALERT_AFTER:-2}"
TIMEOUT="${HEALTH_TIMEOUT:-10}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
ALERT_CMD="${ALERT_CMD:-}"

case "$ALERT_AFTER" in ''|*[!0-9]*) echo "ALERT_AFTER harus angka" >&2; exit 2;; esac
mkdir -p "$STATE_DIR"
count_file="$STATE_DIR/fail_count"
alerted_file="$STATE_DIR/alerted"
fail_count=0
[ -f "$count_file" ] && fail_count="$(cat "$count_file")"
case "$fail_count" in ''|*[!0-9]*) fail_count=0;; esac

check() {
  local name="$1" url="$2" code
  code="$(curl -sS -o /dev/null -w '%{http_code}' \
    --max-time "$TIMEOUT" "$url" 2>/dev/null || true)"
  [ -n "$code" ] || code="000"
  if [ "$code" = "200" ]; then
    printf '[health] ok   %s %s\n' "$name" "$url"
    return 0
  fi
  printf '[health] GAGAL %s %s (HTTP %s)\n' "$name" "$url" "$code" >&2
  return 1
}

send_alert() {
  local msg="$1"
  printf '[health] ALERT: %s\n' "$msg" >&2
  logger -t akspen-health "$msg" 2>/dev/null || true
  if [ -n "$ALERT_WEBHOOK_URL" ]; then
    # Payload generik; sesuaikan format provider di ALERT_CMD
    # bila perlu. URL webhook = secret, simpan di file env 0600.
    curl -sS --max-time "$TIMEOUT" -X POST \
      -H 'Content-Type: application/json' \
      --data "{\"text\":\"$msg\"}" "$ALERT_WEBHOOK_URL" >/dev/null || true
  fi
  if [ -n "$ALERT_CMD" ]; then
    # ALERT_CMD dari konfigurasi server sendiri (bukan input luar).
    AKSPEN_ALERT_MSG="$msg" bash -c "$ALERT_CMD" || true
  fi
}

failed=0
check "beranda" "$BASE_URL/" || failed=1
check "materi" "$BASE_URL/materi" || failed=1
check "health" "$HEALTH_URL" || failed=1

if [ "$failed" -eq 0 ]; then
  if [ -f "$alerted_file" ]; then
    send_alert "AKSPEN RUSA pulih: Beranda, /materi, /health kembali 200."
    rm -f "$alerted_file"
  fi
  printf '0\n' > "$count_file"
  exit 0
fi

fail_count=$((fail_count + 1))
printf '%s\n' "$fail_count" > "$count_file"
printf '[health] gagal berurutan: %s/%s\n' "$fail_count" "$ALERT_AFTER" >&2
if [ "$fail_count" -ge "$ALERT_AFTER" ] && [ ! -f "$alerted_file" ]; then
  send_alert "AKSPEN RUSA bermasalah: cek Beranda, /materi, /health gagal $fail_count kali berurutan ($BASE_URL)."
  : > "$alerted_file"
fi
exit 1
