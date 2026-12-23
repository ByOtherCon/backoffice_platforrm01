-- What the platform's math check found on a preview when it was made: rates the AI said came from the estimating sheet but are not on
-- the sheet that was in use then. (Line and total arithmetic is checked again whenever the preview is shown.)
ALTER TABLE estimate_drafts ADD COLUMN IF NOT EXISTS checks jsonb;
