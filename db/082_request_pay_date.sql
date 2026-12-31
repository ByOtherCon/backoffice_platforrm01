-- A request to pay with no invoice is often made after the money has gone (cash or Zelle on site). The day it was paid is typed on the
-- request; it is kept here and offered as the date when the payment is recorded, so it lands in the right year for the 1099 totals.
ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS pay_date date;
