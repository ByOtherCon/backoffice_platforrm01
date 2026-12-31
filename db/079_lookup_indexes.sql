-- Lookups the screens make on every load had no index, so the database read the whole table each time (payments by the bill they pay,
-- time lines by their day, leads by their project). The tables are small today; these keep the pages quick as the years add up.
CREATE INDEX IF NOT EXISTS supplier_payments_invoice ON supplier_payments(supplier_invoice_id);
CREATE INDEX IF NOT EXISTS client_payments_invoice ON client_payments(client_invoice_id);
CREATE INDEX IF NOT EXISTS sub_payments_invoice ON sub_payments(sub_invoice_id);
CREATE INDEX IF NOT EXISTS supplier_allocations_invoice ON supplier_allocations(supplier_invoice_id);
CREATE INDEX IF NOT EXISTS time_entry_lines_entry ON time_entry_lines(entry_id);
CREATE INDEX IF NOT EXISTS time_corrections_entry ON time_corrections(entry_id);
CREATE INDEX IF NOT EXISTS labor_entries_employee_date ON labor_entries(employee_id, work_date);
CREATE INDEX IF NOT EXISTS opportunities_project ON opportunities(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS communications_opportunity ON communications(opportunity_id);
CREATE INDEX IF NOT EXISTS estimate_messages_working ON estimate_messages(status) WHERE status = 'working';
