-- 000060_share_card — creator-customised "Bagikan Novel" share card.
--
-- The author picks a headline, a quote, a theme and a layout for the
-- card readers share; the frontend renders the card from these four
-- fields (exposed as novel.share_card on every novel payload).
-- Empty headline/quote means "not customised yet" — the client
-- falls back to the novel title/synopsis. Theme/layout are closed
-- enums enforced here and in PATCH /author/novels/{slug}/share-card;
-- length caps (headline 80 runes, quote 200 runes) are enforced in
-- the handler so it can answer specific 400 codes.
ALTER TABLE novels
  ADD COLUMN share_headline TEXT NOT NULL DEFAULT '',
  ADD COLUMN share_quote TEXT NOT NULL DEFAULT '',
  ADD COLUMN share_theme TEXT NOT NULL DEFAULT 'ice'
    CHECK (share_theme IN ('ice', 'graphite', 'paper', 'rose')),
  ADD COLUMN share_layout TEXT NOT NULL DEFAULT 'classic'
    CHECK (share_layout IN ('classic', 'bold', 'minimal'));
