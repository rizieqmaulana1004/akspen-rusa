-- 000014_fanfic_licensing.up.sql — Fase 3 start: fanfic licensing
-- (Maulana, 2026-12-13).
--
-- Rules:
--   * A novel may open fanfic licensing only after it reaches 20
--     PUBLISHED chapters (enforced in the API; the threshold is a
--     product rule, not a schema invariant, so it is not a CHECK).
--   * The original author sets author_share_percent: the percent of
--     each fanfic chapter-unlock gross that goes to the original
--     author (platform fee 10% still applies; the fanfic writer keeps
--     the remainder after translator/editor shares, if any).
--   * A fanfic creator may accept the listed split immediately, or
--     counter-offer a different author share. Negotiation state lives
--     in fanfic_offers; the AGREED split is snapshotted onto the
--     fanfic novel (fanfic_author_share_percent) so later license
--     edits never rewrite existing deals.
--   * A fanfic novel whose offer is not accepted may hold drafts but
--     cannot publish chapters (enforced in the API).

CREATE TABLE fanfic_licenses (
  novel_id             UUID PRIMARY KEY REFERENCES novels(id) ON DELETE CASCADE,
  enabled              BOOLEAN NOT NULL DEFAULT FALSE,
  author_share_percent INT NOT NULL DEFAULT 20
    CHECK (author_share_percent BETWEEN 0 AND 80),
  terms                TEXT NOT NULL DEFAULT ''
    CHECK (char_length(terms) <= 2000),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE novels
  ADD COLUMN fanfic_of_novel_id UUID REFERENCES novels(id) ON DELETE SET NULL,
  ADD COLUMN fanfic_license_offer_id UUID,
  ADD COLUMN fanfic_status TEXT NOT NULL DEFAULT 'none'
    CHECK (fanfic_status IN ('none', 'pending', 'countered', 'accepted', 'rejected')),
  ADD COLUMN fanfic_author_share_percent INT
    CHECK (fanfic_author_share_percent IS NULL
           OR fanfic_author_share_percent BETWEEN 0 AND 80);

CREATE INDEX idx_novels_fanfic_of ON novels (fanfic_of_novel_id)
  WHERE fanfic_of_novel_id IS NOT NULL;

CREATE TABLE fanfic_offers (
  id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_novel_id               UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  fanfic_novel_id                 UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  fanfic_author_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  proposed_author_share_percent   INT NOT NULL
    CHECK (proposed_author_share_percent BETWEEN 0 AND 80),
  counter_author_share_percent    INT
    CHECK (counter_author_share_percent IS NULL
           OR counter_author_share_percent BETWEEN 0 AND 80),
  agreed_author_share_percent     INT
    CHECK (agreed_author_share_percent IS NULL
           OR agreed_author_share_percent BETWEEN 0 AND 80),
  message                         TEXT NOT NULL DEFAULT ''
    CHECK (char_length(message) <= 2000),
  status                          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'countered', 'accepted', 'rejected')),
  created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- One live negotiation per fanfic novel.
  UNIQUE (fanfic_novel_id)
);

CREATE INDEX idx_fanfic_offers_original
  ON fanfic_offers (original_novel_id, status, created_at DESC);
CREATE INDEX idx_fanfic_offers_author
  ON fanfic_offers (fanfic_author_id, status, created_at DESC);

ALTER TABLE novels
  ADD CONSTRAINT novels_fanfic_offer_fk
  FOREIGN KEY (fanfic_license_offer_id)
  REFERENCES fanfic_offers(id) ON DELETE SET NULL;
