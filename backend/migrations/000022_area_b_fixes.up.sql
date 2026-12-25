-- 000022_area_b_fixes.up.sql — marketplace/fanfic/cover/comments/studio
-- audit fixes (2026-12-14).
--
-- 1. Fanfic terms snapshot: the license terms text agreed at accept
--    time is frozen onto the offer, so later license edits by the
--    original author never rewrite an existing deal (the share percent
--    was already snapshotted in 000014; the terms text was not).
ALTER TABLE fanfic_offers
  ADD COLUMN agreed_terms TEXT NOT NULL DEFAULT ''
    CHECK (char_length(agreed_terms) <= 2000);
UPDATE fanfic_offers o
   SET agreed_terms = COALESCE(fl.terms, '')
  FROM fanfic_licenses fl
 WHERE fl.novel_id = o.original_novel_id
   AND o.status = 'accepted'
   AND o.agreed_terms = '';

-- 2. Translation draft quarantine: a translated chapter delivered
--    under a contract that was then rejected/cancelled must not be
--    publishable by the writer afterwards (that would take the
--    translator's work without paying). The flag is set by the API on
--    reject/cancel and checked on every publish path; backfill the
--    rows that already exist in that state.
ALTER TABLE chapters
  ADD COLUMN is_quarantined BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE chapters c
   SET is_quarantined = TRUE
  FROM contract_milestones m
  JOIN contracts ct ON ct.id = m.contract_id
 WHERE m.translated_chapter_id = c.id
   AND NOT c.is_published
   AND (m.status IN ('rejected', 'delivered') OR ct.status = 'cancelled');

-- 3. Refresh-token rotation grace: distinguish "revoked because it was
--    rotated" from logout/password-change/reuse revocations, and allow
--    exactly one grace redemption of a just-rotated token (parallel
--    refreshes from multiple tabs/panels) without killing the family.
ALTER TABLE refresh_tokens
  ADD COLUMN revoked_reason TEXT
    CHECK (revoked_reason IS NULL OR revoked_reason IN
      ('rotated', 'logout', 'password_change', 'reuse')),
  ADD COLUMN grace_redeemed_at TIMESTAMPTZ;

-- 4. Schedule semantics normalization. Canonical state:
--      draft     = is_published false, scheduled_at NULL, published_at NULL
--      scheduled = is_published true,  scheduled_at in the future,
--                  published_at = scheduled_at (the go-live moment)
--      live      = is_published true,  scheduled_at NULL,
--                  published_at = when it went live
--    Repair rows written under the old loose semantics.
UPDATE chapters
   SET scheduled_at = NULL, published_at = NULL
 WHERE NOT is_published
   AND (scheduled_at IS NOT NULL OR published_at IS NOT NULL);
UPDATE chapters
   SET published_at = scheduled_at
 WHERE is_published AND scheduled_at IS NOT NULL AND scheduled_at > now();
UPDATE chapters
   SET published_at = COALESCE(published_at, scheduled_at),
       scheduled_at = NULL
 WHERE is_published AND scheduled_at IS NOT NULL AND scheduled_at <= now();

-- 5. A translation of an accepted fanfic inherits the fanfic linkage,
--    so the original author keeps their agreed share of the
--    translation's unlocks too. New translations copy this at
--    accept-bid time (API); backfill existing translation rows.
UPDATE novels t
   SET fanfic_of_novel_id = src.fanfic_of_novel_id,
       fanfic_status = src.fanfic_status,
       fanfic_author_share_percent = src.fanfic_author_share_percent
  FROM novels src
 WHERE t.original_novel_id = src.id
   AND src.fanfic_of_novel_id IS NOT NULL
   AND src.fanfic_status = 'accepted'
   AND t.fanfic_of_novel_id IS NULL;

-- 6. Platform fee snapshot for cover contracts (Maulana 2026-12-14:
--    fee is now 30%, was 10%). Existing contracts keep the 10% they
--    were agreed under (column default); new contracts are inserted
--    with the current fee explicitly. Marketplace contracts already
--    snapshot the fee in contracts.terms.platform_fee_percent.
ALTER TABLE cover_contracts
  ADD COLUMN platform_fee_percent INT NOT NULL DEFAULT 10
    CHECK (platform_fee_percent BETWEEN 0 AND 100);

-- 7. Cursor pagination over comments (created_at, id) per chapter.
CREATE INDEX idx_comments_chapter_cursor
  ON comments (chapter_id, paragraph_index, created_at, id);
