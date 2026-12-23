-- Preserve an explicitly supplied age without inventing a date of birth.
ALTER TABLE patients ADD COLUMN age_years SMALLINT UNSIGNED NULL;
