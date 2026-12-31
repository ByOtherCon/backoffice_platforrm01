-- Labor budget per trade, and where each trade stands against it.
--
-- project_trades
--   budget_hours         the hours of our own crew the office expects this trade to take on this job. Empty = no budget (nothing is
--                        measured against it and no alert is raised). Approved change orders add their added_hours on top.
--   percent_complete     how far along the trade is (0 to 100), typed by the office; percent_complete_at / _by say when and who.
--                        A pay application submitted after that moment is used instead (worked out when read, never stored here).
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS budget_hours numeric(9,2) CHECK (budget_hours IS NULL OR (budget_hours > 0 AND budget_hours <= 999999));
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS percent_complete numeric(5,2) CHECK (percent_complete IS NULL OR percent_complete BETWEEN 0 AND 100);
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS percent_complete_at timestamptz;
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS percent_complete_by uuid REFERENCES app_users(id) ON DELETE SET NULL;

-- change_orders.added_hours : crew hours this change order adds to its trade's budget. Counted only while the change order is Approved.
ALTER TABLE change_orders ADD COLUMN IF NOT EXISTS added_hours numeric(9,2) CHECK (added_hours IS NULL OR (added_hours >= 0 AND added_hours <= 999999));

-- labor_budget_alerts : which alerts were already raised for a trade, so each is raised once.
--   kind          '80' (80% of the budget hours used), '100' (all of it used), 'projected' (projected to finish more than 10% over)
--   active        true once raised. Set back to false (so it can be raised again) only when the budget was raised above budget_hours
--                 and the trade is back under the line.
--   round         counts how many times this alert was raised; it is part of the key that keeps one alert from being sent twice
--   budget_hours  the trade's whole budget (typed hours plus approved change order hours) when the alert was raised
CREATE TABLE IF NOT EXISTS labor_budget_alerts (
  project_trade_id uuid NOT NULL REFERENCES project_trades(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('80','100','projected')),
  round integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  budget_hours numeric(10,2) NOT NULL,
  raised_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_trade_id, kind)
);
