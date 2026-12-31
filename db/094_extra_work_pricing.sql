-- Extra work tickets and the pricing rules. Two new columns, nothing existing is changed and no row is rewritten.
-- night       : the ticket says the work was done at night or after hours. A fact the GC signs, not a price. It lets the office's suggested
--               price add the estimating sheet's night/after-hours differential. Tickets written before this are standard hours.
-- price_basis : how the suggested price was worked out when the change order was created (which sheet, which rates, each line), so the
--               price can be explained later. Office only: it is never sent to the Time Clock and is not on the ticket's PDF.
ALTER TABLE extra_work_tickets ADD COLUMN IF NOT EXISTS night boolean NOT NULL DEFAULT false;
ALTER TABLE extra_work_tickets ADD COLUMN IF NOT EXISTS price_basis jsonb;
