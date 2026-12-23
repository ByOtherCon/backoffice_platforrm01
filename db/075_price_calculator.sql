-- The Price Calculator (no AI): what was entered for a lead and the prices it came to, and the PlanSwift takeoff names matched to
-- calculator boxes, kept for the whole company so the next takeoff with the same names fills in by itself.
CREATE TABLE IF NOT EXISTS estimate_calcs (
  opportunity_id uuid PRIMARY KEY REFERENCES opportunities(id) ON DELETE CASCADE,
  inputs jsonb NOT NULL DEFAULT '{}'::jsonb,     -- { job: {...}, on: [trade keys], trades: { key: {...} } }
  takeoff jsonb,                                  -- the takeoff rows last loaded: { name, rows: [{ name, quantity, unit }] }
  result jsonb,                                   -- the prices, as last worked out
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS calc_matches (
  name_key text PRIMARY KEY,                      -- the takeoff name, lower case, spaces collapsed
  name text NOT NULL,
  trade text NOT NULL,
  input text NOT NULL,
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
