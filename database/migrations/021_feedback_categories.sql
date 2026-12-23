ALTER TABLE app_feedback ADD COLUMN categories JSON NULL;
UPDATE app_feedback SET categories = JSON_ARRAY(category) WHERE categories IS NULL AND category IS NOT NULL;
