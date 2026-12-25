-- 000024_paywall_invariant.up.sql — paywall bypass fix (2026-12-14).
--
-- Root cause: "locked" was represented by two fields that could
-- disagree. Free chapters retained a positive unlock_cost_coins
-- (schema default 10, seed/seeddev priced every chapter, the editor
-- re-sent the author's retained price on autosave, and editChapter
-- deliberately kept the stored price on a free chapter "for later"),
-- while every entitlement predicate keyed on is_locked alone. A
-- chapter priced at e.g. 5 coins whose is_locked flag was lost (or
-- never set) was therefore served in full by the reader's infinite
-- scroll, with no unlock and no charge.
--
-- Invariant from now on, enforced here and in the write paths
-- (createChapter / editChapter / bulk publish / seeddev):
--   free chapter   => is_locked = false AND unlock_cost_coins = 0
--   locked chapter => is_locked = true  AND 1 <= price <= 1000
-- A positive price is thus an unambiguous paywall signal, and every
-- read predicate is fail-closed: paywalled = is_locked OR price > 0.
--
-- Existing rows: a priced-but-unlocked row is ambiguous (intended
-- free with a retained price vs intended locked with a lost flag);
-- it is normalized to free/price 0, matching how the reader already
-- served it and how the catalogue already displayed it ("Gratis").
-- Authors who meant such a chapter to be paid must re-lock it in
-- Studio — from this migration on, locking always persists flag and
-- price together, so it cannot silently revert.

UPDATE chapters SET unlock_cost_coins = 0
 WHERE NOT is_locked AND unlock_cost_coins <> 0;

UPDATE chapters SET unlock_cost_coins = 10
 WHERE is_locked AND (unlock_cost_coins < 1 OR unlock_cost_coins > 1000);

ALTER TABLE chapters
  ALTER COLUMN unlock_cost_coins SET DEFAULT 0;

ALTER TABLE chapters
  ADD CONSTRAINT chapters_paywall_invariant CHECK (
    (is_locked AND unlock_cost_coins BETWEEN 1 AND 1000)
    OR (NOT is_locked AND unlock_cost_coins = 0)
  );
