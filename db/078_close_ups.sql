-- Sheet zoom: a close-up picture of a plan sheet, made by the platform for the estimating AI, is marked as one. It is not a file of the
-- estimator's: when the AI service cannot read one, or loses one, it is named and handled as a close-up whatever its name is.
ALTER TABLE ai_files ADD COLUMN IF NOT EXISTS close_up boolean NOT NULL DEFAULT false;
