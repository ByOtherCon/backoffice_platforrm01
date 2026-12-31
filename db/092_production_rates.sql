-- Real production rates: the quantity really installed per trade on a finished job, so the Time Clock hours of our own crew can be
-- turned into hours per unit and averaged across finished jobs. Hours and quantities only: no pay rate and no dollars.
--
-- project_trades
--   installed_quantity      how much of the trade was really installed on this job, asked for when the project is closed. Empty = not typed yet.
--   installed_unit          the unit of that quantity (LF, SF, SY, EA, HR, or a unit the Price Calculator uses for the trade)
--   installed_at / _by      when and who typed it last
--   rate_left_out           true = the owner left this job's trade out of the company average (an unusual job). The data stays.
--   rate_left_out_reason    why, typed by the owner; _at / _by say when and who
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS installed_quantity numeric(12,2) CHECK (installed_quantity IS NULL OR (installed_quantity > 0 AND installed_quantity <= 99999999));
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS installed_unit text CHECK (installed_unit IS NULL OR length(installed_unit) BETWEEN 1 AND 12);
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS installed_at timestamptz;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS installed_by uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS rate_left_out boolean NOT NULL DEFAULT false;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS rate_left_out_reason text;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS rate_left_out_at timestamptz;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS rate_left_out_by uuid REFERENCES app_users(id) ON DELETE SET NULL;

-- The hours of one trade on one project are added up for every rate and every Labor tab; without this each sum read the whole labor table.
CREATE INDEX IF NOT EXISTS labor_entries_project_trade ON labor_entries(project_trade_id);
