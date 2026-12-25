-- 000020_audit_fixes.up.sql — backend audit fixes (2026-12-13).
--
-- 1. novel_reads: one row per (reader, novel) so novels.reads_count can
--    finally move. Until now reads_count was only ever written by seed
--    data: new novels stayed at 0 forever, which made the likes/reads
--    rating permanently null and popularity ordering static. A read is
--    counted once per reader per novel (first chapter content served to
--    a non-author, non-staff reader), matching the rating definition
--    "percent of readers who liked it".
CREATE TABLE novel_reads (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_id   UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, novel_id)
);
CREATE INDEX idx_novel_reads_novel ON novel_reads (novel_id);

-- 2. The ledger must never record a negative balance_after. The spend
--    path already guards this in code; make it a schema invariant too
--    so no future writer can mint coins by inserting a bogus row.
ALTER TABLE coin_ledger
  ADD CONSTRAINT coin_ledger_balance_after_nonneg CHECK (balance_after >= 0);

-- Clean Go fmt EXTRA-arg artifacts leaked into dev-seed synopses by a
-- template/arg mismatch (fixed in cmd/seeddev); existing rows keep
-- the "%!(EXTRA string=...)" tail until cleaned here.
UPDATE novels
   SET synopsis = trim(regexp_replace(synopsis, '\s*%!\(EXTRA.*$', ''))
 WHERE synopsis LIKE '%!(EXTRA%';
UPDATE hero_slides
   SET title_id = trim(regexp_replace(title_id, '\s*%!\(EXTRA.*$', '')),
       title_en = trim(regexp_replace(title_en, '\s*%!\(EXTRA.*$', '')),
       body_id = trim(regexp_replace(body_id, '\s*%!\(EXTRA.*$', '')),
       body_en = trim(regexp_replace(body_en, '\s*%!\(EXTRA.*$', ''))
 WHERE title_id LIKE '%!(EXTRA%' OR title_en LIKE '%!(EXTRA%'
    OR body_id LIKE '%!(EXTRA%' OR body_en LIKE '%!(EXTRA%';
