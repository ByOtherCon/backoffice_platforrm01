-- A QuickBooks cost that matches a cost already entered (same Job Costing vendor, same number) is held as 'Possible Duplicate' until a
-- person says Same Cost or Different Cost. Until then it has no vendor invoice, so it is not in job cost. Rows already imported are untouched.
ALTER TABLE qb_costs DROP CONSTRAINT IF EXISTS qb_costs_status_check;
ALTER TABLE qb_costs ADD CONSTRAINT qb_costs_status_check CHECK (status IN ('New','Imported','Ignored','Hidden','Changed','Possible Duplicate'));
ALTER TABLE qb_costs ADD COLUMN IF NOT EXISTS dup_invoice_id uuid REFERENCES supplier_invoices(id) ON DELETE SET NULL;   -- the cost already entered that it matched
ALTER TABLE qb_costs ADD COLUMN IF NOT EXISTS dup_decision text CHECK (dup_decision IN ('Same','Different'));            -- empty: nobody decided yet
ALTER TABLE qb_costs ADD COLUMN IF NOT EXISTS dup_decided_by uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE qb_costs ADD COLUMN IF NOT EXISTS dup_decided_at timestamptz;
