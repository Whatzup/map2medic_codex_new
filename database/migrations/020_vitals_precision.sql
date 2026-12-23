-- Preserve ordering of consecutive autosaves occurring within the same second.
ALTER TABLE patient_vitals_history MODIFY recorded_at DATETIME(6) NULL DEFAULT CURRENT_TIMESTAMP(6);
