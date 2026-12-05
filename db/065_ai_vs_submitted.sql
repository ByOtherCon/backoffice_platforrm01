-- AI proposal vs submitted proposal: one row per submission, made when the proposal is submitted. It sets the last proposal the AI
-- wrote for the lead (and GC, on a bundled lead) next to what was actually sent, trade by trade. A submission whose PDF could not be
-- read into trade prices, or a lead the AI never wrote a proposal for, gets no row.
CREATE TABLE IF NOT EXISTS ai_submission_comparisons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
  draft_id uuid REFERENCES estimate_drafts(id) ON DELETE SET NULL,   -- the AI's proposal it was compared with
  draft_seq int NOT NULL,                                            -- its Preview number on the lead
  draft_at timestamptz NOT NULL,
  gc text NOT NULL,                                                  -- the GC the proposal was for
  ai_total numeric(14,2),                                            -- null when the AI left every trade unpriced
  submitted_total numeric(14,2) NOT NULL,
  scope_known boolean NOT NULL,                                      -- false when the submitted PDF's scope lines were not read (prices only)
  trades jsonb NOT NULL,                                             -- [{ trade, tradeId, ai, submitted, diff, pct, change, added[], removed[] }]
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_submission_comparisons_opp ON ai_submission_comparisons(opportunity_id);
