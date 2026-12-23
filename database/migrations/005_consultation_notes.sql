-- Preserve clinician-entered notes separately from directives and visit completion.
ALTER TABLE teleconsult_sessions ADD COLUMN prescription_notes TEXT NULL;
