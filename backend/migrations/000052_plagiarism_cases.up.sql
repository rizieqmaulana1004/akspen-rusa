-- 000052_plagiarism_cases — plagiarism review cases + earnings redirect.
--
-- Detection (publish-time shingle similarity, manual abuse scan, or an
-- original author's claim) only ever opens a CASE for staff review —
-- never an automatic verdict and never a publish block. Staff decide
-- open/reviewing -> confirmed/rejected with a reason; every decision
-- is audit-logged by the handler in the same transaction.
--
-- On "confirmed", the plagiarist's writer-share earnings from the
-- accused novel (coin_ledger revenue_share rows for its chapters) are
-- clawed back as far as their balance allows (kind='penalty') and
-- credited to the original author as revenue_share (paid bucket, the
-- same bucket the earnings originally landed in). What the balance
-- cannot cover stays on the case as redirect_debt_coins — a recorded
-- debt/hold swept later (admin endpoint or abuse scan) from future
-- balance/earnings, never a silently negative balance. The novel is
-- taken down by default on confirmation so future unlock income stops
-- at the source; if staff keep it up, sweeps keep redirecting.
--
-- Honest limits: similarity only compares works ON this platform
-- (sampled 8-word shingles, migration 000048); a claim about an
-- off-platform original needs a logged-in claimant account (no
-- anonymous external form), and staff verify ownership from the
-- evidence the claimant supplies. There is no public-domain flag on
-- novels yet, so two uploads of the same public-domain classic will
-- open a case for staff to reject — seed/demo novels (is_dev_seed)
-- and licensed fanfic / translation pairs are excluded in code.

CREATE TABLE plagiarism_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- auto_publish: detected when the accused chapter was published.
  -- auto_scan:    detected by the staff-run abuse scan (covers
  --               publish paths without a publish hook).
  -- claim:        filed by a logged-in user claiming to be the
  --               original author (work on or off platform).
  source TEXT NOT NULL CHECK (source IN ('auto_publish', 'auto_scan', 'claim')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reviewing', 'confirmed', 'rejected')),
  accused_novel_id UUID NOT NULL REFERENCES novels(id) ON DELETE CASCADE,
  accused_chapter_id UUID REFERENCES chapters(id) ON DELETE SET NULL,
  accused_author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The allegedly copied work, when it lives on this platform.
  source_novel_id UUID REFERENCES novels(id) ON DELETE SET NULL,
  source_chapter_id UUID REFERENCES chapters(id) ON DELETE SET NULL,
  -- Redirect recipient: source novel's author (auto detection) or
  -- the claimant / a staff-verified account (claim). NULL until known;
  -- a case cannot be confirmed without one.
  original_author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  claimant_id UUID REFERENCES users(id) ON DELETE SET NULL,
  -- Sampled-shingle containment: shared / min(sampled counts).
  similarity NUMERIC(5,4) CHECK (similarity IS NULL OR similarity BETWEEN 0 AND 1),
  shared_shingles INT NOT NULL DEFAULT 0 CHECK (shared_shingles >= 0),
  -- Detector/claim evidence: chapter pair, scores, capped overlap
  -- excerpts, claimant links/quotes. Staff-only, never public.
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(evidence) = 'object'),
  decision_reason TEXT NOT NULL DEFAULT ''
    CHECK (char_length(decision_reason) <= 2000),
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  takedown_applied BOOLEAN NOT NULL DEFAULT false,
  -- Earnings redirect ledger summary (the coin_ledger rows are the
  -- source of truth; these are the case-level snapshot/staff view).
  earnings_total_coins BIGINT NOT NULL DEFAULT 0 CHECK (earnings_total_coins >= 0),
  redirected_coins BIGINT NOT NULL DEFAULT 0 CHECK (redirected_coins >= 0),
  redirect_debt_coins BIGINT NOT NULL DEFAULT 0 CHECK (redirect_debt_coins >= 0),
  redirect_sweeps INT NOT NULL DEFAULT 0 CHECK (redirect_sweeps >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (original_author_id IS NULL OR original_author_id <> accused_author_id),
  CHECK ((status IN ('confirmed', 'rejected')) = (decided_at IS NOT NULL))
);

-- One auto-detected case per chapter pair, ever: a staff rejection
-- stands for that pair (a newly copied chapter is a new pair/case),
-- and publish-hook + scan can never double-open the same pair.
CREATE UNIQUE INDEX idx_plagiarism_cases_auto_pair
  ON plagiarism_cases (accused_chapter_id, source_chapter_id)
  WHERE source IN ('auto_publish', 'auto_scan')
    AND accused_chapter_id IS NOT NULL
    AND source_chapter_id IS NOT NULL;

-- One live claim per claimant per accused novel.
CREATE UNIQUE INDEX idx_plagiarism_cases_live_claim
  ON plagiarism_cases (claimant_id, accused_novel_id)
  WHERE source = 'claim' AND status IN ('open', 'reviewing');

CREATE INDEX idx_plagiarism_cases_queue
  ON plagiarism_cases (status, created_at DESC);
CREATE INDEX idx_plagiarism_cases_accused_novel
  ON plagiarism_cases (accused_novel_id, status);
CREATE INDEX idx_plagiarism_cases_accused_author
  ON plagiarism_cases (accused_author_id, status);
-- Confirmed cases still owing a redirect (sweep candidates).
CREATE INDEX idx_plagiarism_cases_redirect_due
  ON plagiarism_cases (status, redirect_debt_coins)
  WHERE status = 'confirmed';

-- Monitoring: one row per plagiarism scan run (scheduled ticker or
-- staff-triggered), so the dashboard can show when detection last
-- ran and what it found — including runs that found nothing.
-- Publish-time checks are per-chapter and intentionally not logged
-- here; their cases carry source='auto_publish'.
CREATE TABLE plagiarism_scan_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('scheduled', 'manual')),
  cases_created INT NOT NULL DEFAULT 0 CHECK (cases_created >= 0),
  flags_created INT NOT NULL DEFAULT 0 CHECK (flags_created >= 0),
  redirects_swept INT NOT NULL DEFAULT 0 CHECK (redirects_swept >= 0),
  error TEXT NOT NULL DEFAULT '' CHECK (char_length(error) <= 500),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_plagiarism_scan_runs_finished
  ON plagiarism_scan_runs (finished_at DESC);
