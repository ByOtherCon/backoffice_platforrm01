-- Past vendor bills brought in from vendor statements and account exports (Admin, Company, Past Vendor Bills).
ALTER TABLE supplier_invoices DROP CONSTRAINT IF EXISTS supplier_invoices_source_check;
ALTER TABLE supplier_invoices ADD CONSTRAINT supplier_invoices_source_check CHECK (source IN ('Manual','AI','QuickBooks','Import'));
