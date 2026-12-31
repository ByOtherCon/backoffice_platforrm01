-- Time clock PINs: a PIN the platform or the office gives is a starter. It only leads to Choose Your PIN, where the
-- person picks one the office never sees. pin_starter = "must choose their own at the next sign-in".
-- pin_default stays and keeps meaning "the starter follows the phone number". No PIN is changed here and nothing is removed:
-- PINs the office typed before this change (pin_default false) stay as they are and those people are not asked.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS pin_starter boolean NOT NULL DEFAULT false;
UPDATE employees SET pin_starter = true WHERE pin_default AND NOT pin_starter;
