-- A supervisor is on site for the whole job, not one trade: the days they clock are not split by trade, and their labor is the
-- whole job's (shown as Whole Job, not as cost missing a trade). The choice is kept on the day itself, made when the day is
-- recorded, so a later change of Position never relabels days already worked.
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS whole_job boolean NOT NULL DEFAULT false;
ALTER TABLE labor_entries ADD COLUMN IF NOT EXISTS whole_job boolean NOT NULL DEFAULT false;
UPDATE time_entries te SET whole_job = true FROM employees e
 WHERE e.id = te.employee_id AND e.position = 'Supervisor' AND te.project_id IS NOT NULL AND NOT te.whole_job
   AND NOT EXISTS (SELECT 1 FROM time_entry_lines l WHERE l.entry_id = te.id AND (l.project_trade_id IS NOT NULL OR l.trade_id IS NOT NULL));
UPDATE labor_entries l SET whole_job = true FROM employees e
 WHERE e.id = l.employee_id AND e.position = 'Supervisor' AND l.source = 'Time clock' AND l.project_id IS NOT NULL AND l.project_trade_id IS NULL AND l.trade_id IS NULL AND NOT l.whole_job;
