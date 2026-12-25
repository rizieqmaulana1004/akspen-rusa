# Novelovia Backend — Fase 1 + Fase 2

Go (chi/v5) + PostgreSQL 16 API for the Novelovia international serial-novel
platform. Priorities: robustness, anti-scrape, anti-coin-farming.

## Run locally

```bash
# 1. Database (from repo root): PostgreSQL 16 + Redis, local-only defaults
docker compose up -d

# 2. Configure
cp backend/.env.example backend/.env   # then set a real JWT_SECRET (>= 32 chars)
cd backend
set -a; source .env; set +a

# 3. Migrate + seed (7 authors / 7 novels / 21 chapters, chapter 3 locked)
go run ./cmd/migrate up        # or: up | down | status

# 4. Serve on :8080 (set AUTO_MIGRATE=true to migrate on boot instead)
go run ./cmd/api
```

Environment: `DATABASE_URL` and `JWT_SECRET` (≥32 chars) are required and
fail fast; `PORT` (default 8080), `CORS_ALLOWED_ORIGINS` (comma-separated
exact origins, default `http://localhost:3000`), `AUTO_MIGRATE`
(true/false). See `.env.example` (placeholders only).

### Studio subdomain (studio.<domain>) + SSO session

Entering Studio/Pekerjaan is wajib lewat `studio.<domain>` with
short URLs (`/writer`, `/editor`, `/translator`, `/illustrator`,
`/voice`, `/jobs`, gateway at `/`). Entry links on the root
domain point straight there, and `/studio/*` + `/marketplace`
(plus the short spellings) on the root domain redirect to the
equivalent short studio URL — the root no longer serves creator
pages. Same frontend process serves both hosts. Cloudflare
Tunnel: public hostname `studio.dunianaskah.my.id` ->
`http://localhost:3000` (same service as the root hostname),
root -> frontend, `api.dunianaskah.my.id` -> backend `:8080`.

Sessions are SSO across root + studio: the API sets httpOnly
domain-wide cookies (`Domain=<parent domain>`, e.g.
`dunianaskah.my.id`; access 15 min, refresh with rotation +
reuse revocation) plus a readable CSRF double-submit cookie.
Tokens are never returned in JSON or URLs. Login on either host
is login on both; logout anywhere revokes the refresh family
and clears the domain-wide cookies. CORS: the API automatically
allows `studio.<host>` for every origin in
`CORS_ALLOWED_ORIGINS` (same scheme/port) with credentials, so
`CORS_ALLOWED_ORIGINS=https://dunianaskah.my.id` is enough;
listing the studio origin explicitly also works.
`SESSION_COOKIE_DOMAIN` is optional: empty derives the parent
domain from the first CORS origin (studio./www. stripped); set
it explicitly (e.g. `SESSION_COOKIE_DOMAIN=dunianaskah.my.id`)
when the API host does not sit under that domain. Pre-SSO
localStorage sessions migrate automatically on first refresh —
no mass logout.

Locally: frontend root `http://localhost:3000`, studio
`http://studio.localhost:3000`, API `http://localhost:8080`,
`APP_ENV=dev`, CORS default `http://localhost:3000` (studio
localhost derived). Browsers reject `Domain=.localhost`, so
local cookies are host-only on the API host with
`SameSite=None; Secure` (loopback-dev only; CSRF + Origin
allowlist still enforced). Chrome/Firefox treat localhost as a
secure context so SSO works; Safari does not, so local Safari
may still need a login per host. Production domains are
unaffected.

### Payments (coin purchase, migration 000042)

Provider is **Midtrans Snap**. Keys come ONLY from `backend/.env`
(never commit real values):

```dotenv
# Midtrans dashboard -> Settings -> Access Keys.
# Sandbox keys (SB-Mid-...) with MIDTRANS_IS_PRODUCTION=false,
# production keys with MIDTRANS_IS_PRODUCTION=true. Never mix.
MIDTRANS_SERVER_KEY=
MIDTRANS_CLIENT_KEY=
MIDTRANS_IS_PRODUCTION=false
# Optional: force a provider (sandbox|midtrans|xendit).
# Default: midtrans when MIDTRANS_SERVER_KEY is set, otherwise the
# clearly-labelled local sandbox (no real money; checkout page calls
# POST /api/v1/coins/orders/{id}/sandbox-pay).
PAYMENT_PROVIDER=
# Optional: frontend origin, e.g. https://novelovia.com. Prefixes
# relative checkout paths and sets the Midtrans Snap return URL to
# FRONTEND_BASE_URL/coins (finish/unfinish/error, sent per
# transaction). Empty defaults the return to
# http://localhost:3000/coins — set it in production so buyers are
# never sent to the Midtrans dashboard default (example.com).
FRONTEND_BASE_URL=
# Xendit stub only (not integrated): XENDIT_SECRET_KEY, PAYMENT_WEBHOOK_SECRET
```

In the Midtrans dashboard set the payment notification URL to
`https://<api-host>/api/v1/payments/webhook/midtrans`. Notifications
are signature-verified (SHA512) and coins are granted only on
`settlement`, or `capture` with `fraud_status=accept`; replays are
idempotent per order. Without a server key the API stays in local
sandbox mode (`provider:"sandbox"`, `mode:"sandbox"` in responses)
so the purchase flow can be tested end-to-end with no real money.

### Dynamic dashboard config (000047) + anti-abuse (000048)

Everything operational is console-managed: novel taxonomy
(genre/theme/facets/tags), coin rates (check-in/reading/referral/
streak/unlock default/event cap), coin package prices, payment
gateway, SMTP, and WhatsApp Business API. Super_admin fills
integrations in the dashboard; secrets are AES-256-GCM-encrypted
at rest (key: `PLATFORM_CONFIG_ENCRYPTION_KEY`, >= 32 chars, env
only) and masked on read. Environment variables always win field
by field (`SMTP_*`, `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`,
`MIDTRANS_*`); rates/SMTP/WhatsApp apply immediately, payment
gateway changes apply at restart (never swap the live gateway
mid-flight). Admins get granular per-admin permissions from the
super_admin; user management, ban, coin adjustment, payout
confirmation queue, content moderation, and the anti-abuse review
queue (shared device/IP signals, referral/reading farming,
scraper velocity + honeypot, plagiarism shingle similarity) are
admin+super_admin. IMEI is not available to websites — device
detection uses a fingerprint hash; only signal hashes are stored.

Scheduled detection (flags/cases for staff review only, never an
auto-ban): the plagiarism monitor and the anti-abuse monitor each
run every 6h by default under PostgreSQL advisory locks (safe
across instances and against manual scans). Tune or disable via
env: `PLAGIARISM_SCAN_INTERVAL` / `ABUSE_SCAN_INTERVAL` (Go
duration, clamped 1m–7d, `off` disables) or
`PLAGIARISM_SCAN_DISABLED=1` / `ABUSE_SCAN_DISABLED=1`. Manual
triggers stay available: `POST /admin/plagiarism/scan`,
`POST /admin/abuse/scan`.

Migrations live in `migrations/` (`000001_init` … `000004_marketplace`,
each with a `.down.sql`) and are embedded in the binary;
applied versions are tracked in `schema_migrations`, each migration runs
in its own transaction under an advisory lock. `cmd/migrate down` rolls
back one migration. The seed is idempotent.

AKSPEN RUSA seed (the only seed command; the Novelovia seedcatalog,
seeddev, and seedaudit commands were removed so no Novelovia catalog,
coin, or marketplace data is seeded): one example account per AKSPEN
role (Super User/Admin Utama/Admin/Member/Pengunjung, mapped to
backend roles — see root README), two member novels with free
chapters, and one lomba event. From `backend/` after migrating:

```bash
SEED_ALL=true APP_ENV=dev AKSPEN_SEED_PASSWORD='<pilih sendiri, min 12 char>' go run ./cmd/seedall
SEED_ALL=true APP_ENV=dev go run ./cmd/seedall -clean
```

Idempotent; seed rows are marked (emails `@seed.akspen-rusa.local`,
slugs `akspen-contoh-…`, event title `[Contoh] …`) and `-clean`
removes exactly those. The seeded Super User is a full super_admin:
always `-clean` before any real deployment. Note migration
`000002_seed` still inserts the 7 legacy Novelovia seed novels on a
fresh database (see "Sisa pekerjaan" in the root README).

Forgot the super_admin (or any) password? There is no default
password; set a new one from the server terminal:
`go run ./cmd/resetpassword -email <email>` prompts for
the new password on stdin (never a flag/argument, never printed),
hashes it with bcrypt cost 12 like login, and revokes every refresh
session of that account in the same transaction.

## API (snake_case JSON, errors are `{"error": "<code>"}`)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | – | `{status:"ok"}` |
| POST | `/api/v1/auth/register` | – | role `reader`/`author` only; admin is never self-assignable |
| POST | `/api/v1/auth/login` | – | generic `invalid_credentials` |
| POST | `/api/v1/auth/refresh` | – | rotates; reuse of a rotated token revokes the family |
| POST | `/api/v1/auth/logout` | – | 204, idempotent |
| GET | `/api/v1/me` | Bearer | |
| GET | `/api/v1/novels?language=&genre=&sort=popular\|updated&q=&limit=&offset=` | – | latest chapter = highest published number + real title |
| GET | `/api/v1/novels/{slug}` | – | |
| GET | `/api/v1/novels/{slug}/chapters` | – | published metadata only, no bodies |
| GET | `/api/v1/novels/{slug}/chapters/{number}` | Bearer | paragraph `chunks`, `Cache-Control: no-store`; locked+not unlocked → 403 `chapter_locked` with zero content |
| POST | `/api/v1/author/novels` | author/admin | author = token user; slug auto-generated if omitted |
| POST | `/api/v1/author/novels/{slug}/chapters` | author/admin (own novel) | `is_published` defaults to **false** (draft); unlock price is server-side (10) |
| PATCH | `/api/v1/author/novels/{slug}/share-card` | author (own novel) | partial `{headline≤80, quote≤200, theme: ice\|graphite\|paper\|rose, layout: classic\|bold\|minimal}`; returns `{"novel": …}`; every novel payload carries `share_card` |
| POST | `/api/v1/coins/check-in` | Bearer | +10/day (WIB), idempotent |
| GET | `/api/v1/me/coins` | Bearer | balance + own ledger |
| POST | `/api/v1/reading/heartbeat` | Bearer | access-checked; ≥25s gap, monotonic scroll |
| POST | `/api/v1/reading/complete` | Bearer | access-checked; reward +5, cap 50/day |
| POST | `/api/v1/chapters/{id}/unlock` | Bearer | −10; entitlement + spend atomic; free/already-unlocked = no charge |

Genres are international canonical slugs: `romance|mystery|historical|
contemporary|fantasy|science-fiction|thriller|horror|comedy|drama`.
Novel `language` is a lowercase language tag (`id`, `en`, `ja`, …);
`preferred_language` at register is `id` or `en`.

## Security notes

- **Coins:** no endpoint accepts a client-supplied amount (strict JSON,
  unknown fields rejected). Balance is derived from the `coin_ledger`;
  every movement is one transaction with an idempotency key and a locked
  balance row (`internal/coins`, reused from the tested aksara-coin pack).
  Unlock inserts the `chapter_unlocks` entitlement in the same transaction
  as the spend. Heartbeat/complete verify chapter access before creating
  or crediting a reading session.
- **Auth:** bcrypt (cost 12); JWT HS256 access tokens (15 min, alg pinned,
  exp/iss verified); refresh tokens are opaque, stored only as SHA-256
  hashes, rotated on every use, with family-wide revocation on reuse.
- **Anti-scrape:** chapter bodies are served only to authenticated users
  as paragraph chunks (no single full-body field), `no-store`, locked
  chapters leak nothing, catalogue endpoints return metadata only.
- **Rate limiting** is in-memory fixed-window (per-IP on auth, per-user on
  coin/author routes, per-user+IP on chapter content). Fase 1 single
  instance only: counters reset on restart and multiply per replica —
  move to Redis (already in `docker-compose.yml`) before scaling out.
  `X-Forwarded-For` is not trusted; keys use the TCP peer IP.
- Strict CORS allowlist, security headers, body size limits, request
  timeouts, generic error messages (DB errors are logged, never returned).

## Economy + admin (000042)

Coin packages/orders (Midtrans Snap or local sandbox), coin events,
referrals, daily streaks, and the admin dashboard/moderation queues
(`internal/app/economy.go`, `internal/app/payments.go`). Amounts are
always server-chosen; every grant is a `coin_ledger` row +
`coin_balances` update in one transaction with a deterministic
idempotency key. Platform fee stays 30%.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/v1/coins/packages` | – | active IDR packages + provider/mode (+ Midtrans client key) |
| POST | `/api/v1/coins/orders` | Bearer | `{package_id, idempotency_key?}` → order + `checkout_url`/`snap_token` |
| POST | `/api/v1/coins/orders/{id}/sandbox-pay` | Bearer | local sandbox mode only, owner only, idempotent |
| POST | `/api/v1/payments/webhook/{provider}` | signature | Midtrans SHA512-verified; grant only settlement / capture+accept |
| GET | `/api/v1/me/coin-orders` | Bearer | own purchase history |
| GET | `/api/v1/coins/events` | Bearer | live events + own progress/claimed |
| POST | `/api/v1/coins/events/{id}/claim` | Bearer | progress recomputed server-side; once per user |
| GET | `/api/v1/me/referral` | Bearer | code/link/stats/history; lazy qualification |
| POST | `/api/v1/auth/register` | – | optional `referral_code` (pending until referee qualifies) |
| GET | `/api/v1/me/streak` | Bearer | streak + 35-day calendar + next bonus (own timezone) |
| POST | `/api/v1/me/streak/check-in` | Bearer | daily check-in + streak bonus (day 7: +20, ×30: +100) |
| PATCH | `/api/v1/me/timezone` | Bearer | `{timezone}` IANA name |
| GET | `/api/v1/admin/dashboard` | admin+ | totals, 14-day series, newest queues |
| GET/POST/PATCH | `/api/v1/admin/coin-events[/{id}]` | admin+ | event CRUD, audited |
| GET | `/api/v1/admin/coin-orders` | admin+ | `?status=&user_id=` |
| POST | `/api/v1/admin/coin-orders/{id}/refund` | super_admin | clawback only if balance covers it, audited |
| GET | `/api/v1/admin/coin-ledger` | super_admin | `?user_id=&kind=`; the read itself is audited |
| GET | `/api/v1/admin/novels` | admin+ | `?q=&status=` (ongoing/completed/hiatus/public/private/taken_down) |
| POST | `/api/v1/admin/novels/{slug}/takedown` · `/restore` | admin+ | sticky takedown + undo, audited |
| GET | `/api/v1/admin/comments` | admin+ | `?q=&hidden=` |
| DELETE | `/api/v1/admin/comments/{id}` | admin+ | soft-hide, audited |

Referral rewards: inviter +30 / friend +20, paid once the friend's
email is verified, the account is ≥24h old, and they finished ≥3
chapters or checked in on ≥2 days; inviter caps 5/day and 50 total
(over-cap qualifications are marked `capped`, neither side paid).

## Tests

Integration tests need a real PostgreSQL and are gated on
`TEST_DATABASE_URL` (they skip with a clear message without it; the app
package uses its own schema so packages can run in parallel on one DB):

```bash
TEST_DATABASE_URL='postgres://novelovia:aksara-local-dev-only@localhost:5432/aksara_test?sslmode=disable' \
  go test -race -count=1 ./...
```

Note: the app package takes ~1 minute under `-race` because bcrypt cost 12
is slow under the race detector. That is a test-only cost; production
hashing is ~250 ms.

## Not in Fase 1

Library/reading-progress endpoints (tables exist), translator/editor
marketplace, fanfic licensing, publisher/adaptation bridges (later phases).

## Fase 2 marketplace

Translator + editor marketplace in `internal/app/marketplace.go`
(jobs, bids, contracts, escrow milestones, retainers, ratings,
earnings) with multi-party unlock revenue splits in
`internal/coins/split.go`. Canonical 8-role model: reader, author,
editor, translator, voice_over, partner, admin, super_admin — see the
root README for the full description, assumptions (30% platform fee
constant, coins-only payments), and endpoint list.
