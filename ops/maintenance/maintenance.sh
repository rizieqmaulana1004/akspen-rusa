#!/usr/bin/env bash
# AKSPEN RUSA maintenance toggle (jalankan di VPS sebagai root).
#   maintenance.sh on|off|status|install
# "on"  : semua path -> halaman maintenance (HTTP 503, Retry-After 120)
# "off" : routing normal (API/uploads -> Go, sisanya -> Next.js)
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
PAGE_DIR=/var/www/akspen-maintenance
ROUTES=/etc/caddy/akspen-routes.caddy
install_files() {
  install -d -m 755 "$PAGE_DIR"
  install -m 644 "$SRC/maintenance.html" "$PAGE_DIR/maintenance.html"
  install -m 644 "$SRC/routes.normal" /etc/caddy/akspen-routes.normal
  install -m 644 "$SRC/routes.maintenance" /etc/caddy/akspen-routes.maintenance
  [ -f "$ROUTES" ] || install -m 644 "$SRC/routes.normal" "$ROUTES"
}
apply() { caddy validate --config /etc/caddy/Caddyfile >/dev/null && systemctl reload caddy; }
case "${1:-status}" in
  install) install_files; echo "maintenance: terpasang (mode tidak diubah)" ;;
  on)  install_files; install -m 644 /etc/caddy/akspen-routes.maintenance "$ROUTES"; apply; echo "maintenance: ON" ;;
  off) install_files; install -m 644 /etc/caddy/akspen-routes.normal "$ROUTES"; apply; echo "maintenance: OFF" ;;
  status) if cmp -s "$ROUTES" /etc/caddy/akspen-routes.maintenance 2>/dev/null; then echo ON; else echo OFF; fi ;;
  *) echo "pakai: $0 on|off|status|install" >&2; exit 2 ;;
esac
