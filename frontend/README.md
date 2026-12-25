# Novelovia Frontend (Fase 1 + Fase 2)

Next.js App Router + TypeScript strict + Tailwind CSS v3.

## Run

```bash
cp .env.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:8080
npm install
npm run dev                  # http://localhost:3000
```

Scripts: `dev`, `build`, `start`, `typecheck` (`tsc --noEmit --strict`).

The UI renders without the backend: homepage and novel detail fall back to
the 7 seed novels in `lib/mock.ts` (with a visible demo-mode notice), and
the reader falls back to seeded chapter text for free chapters. Live API
data never fabricates continue-reading.

## Structure

- `app/` — `/`, `/novel/[id]`, `/novel/[id]/chapter/[number]` (ID only;
  slug URLs 404), `/login`, `/register`, `/contracts`, `/contracts/[id]`;
  creator routes (`/studio/*`, `/marketplace/*` internally) are served
  only on `studio.<domain>` with short URLs (`/writer`, `/jobs`, ...) —
  root creator paths redirect there (middleware + `lib/studioHost.ts`)
- `lib/marketplace.ts` — Fase 2 marketplace API client (jobs, bids, contracts,
  escrow milestones, retainer, ratings, earnings) via `authFetch`.
- `lib/api.ts` — API client for the snake_case contract, mock fallback,
  refresh-on-401. Session is an httpOnly domain-wide cookie set by the
  API (SSO root <-> studio.<domain>, CSRF double-submit header on
  mutations); localStorage holds only a non-sensitive profile cache
  plus pre-SSO tokens until their one-time migration refresh.
- `lib/mock.ts` — seed novels adapted to the real API shape (canonical
  English genre slugs, `language`, real `latestChapter*` fields).
- `lib/auth.tsx` — auth context (user, coin balance, check-in).
- `lib/i18n.tsx` — EN/ID UI dictionary + toggle (default ID, persisted in
  localStorage + cookie). UI language is separate from the novel-language
  filter on the homepage.
- `components/` — Header/Footer, NovelCover, HomeClient,
  NovelDetailClient, ReaderClient, AuthForm, marketplace/contract clients.
- `public/covers/` — local cover art for the 7 seed novels
  (`<slug>.jpg`, 600×800, text-free painterly illustration; title/author
  are overlay typography in `NovelCover`). Seed migration sets
  `cover_url=/covers/<slug>.jpg` (+ idempotent backfill for older DBs),
  mock data references the same paths, and `lib/api.ts` falls back to
  them when the API returns a null `cover_url`. User novels without
  covers keep the flat navy/ice placeholder.

## Design system

Light/dark modes (2026-12-13): light = white + ice blue only; dark =
graphite gray background (#111113 / #1C1C1F / #26262B) + ice blue accent
(#38BDF8 / #A5F3FC / #0369A1 / #E0F2FE). Flat colors, no gradients.
Toggle in the header (sun/moon), persisted in localStorage
`novelovia-theme` (legacy `aksara-theme` read as fallback), default from `prefers-color-scheme`, applied pre-paint
by an inline script in `app/layout.tsx` (no flash). Tailwind
`darkMode: "class"`; components carry explicit `dark:` variants.
Tokens, shadows, and animations live in `tailwind.config.ts`; shared
surfaces/controls (`.aks-card`, `.aks-input`, `.aks-btn-primary`,
`.aks-btn-secondary`, `.aks-skeleton`, …) in `app/globals.css`.
Type via `next/font/google` (self-hosted at build): Plus Jakarta Sans
for UI/headings, Newsreader for the reader column — with system/Georgia
stacks as fallbacks. Note: the first `next build` needs internet to
fetch the fonts. Layout is responsive down to 360px (scrollable mobile
nav row, stacking hero/detail, 40px+ tap targets, no horizontal
overflow); visual bar: professional but elegant — flat colors, 1px
borders, restrained shadows, no gradients.
