-- A trade on a project can carry a short description of its scope (what "Framing" covers on this job, or "CO 1" when a change order
-- brought the trade in), and the document it came from (a change order, a proposal or a work order read by the AI or kept by hand).
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS description text CHECK (description IS NULL OR length(description) <= 2000);
ALTER TABLE project_trades ADD COLUMN IF NOT EXISTS document_id uuid REFERENCES documents(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS project_trades_document ON project_trades(document_id) WHERE document_id IS NOT NULL;
