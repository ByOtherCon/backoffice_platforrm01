-- Past jobs pricing check: the size of each job in square feet, so past submitted prices can be compared per SF.
-- size_from says who gave it: the estimator on the lead form, or the AI reading the plans (kept until the estimator enters one).
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS size_sf integer CHECK (size_sf IS NULL OR size_sf > 0);
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS size_from text CHECK (size_from IS NULL OR size_from IN ('Estimator','Plans'));
