-- Legacy saves used recorded_at. NULL booking IDs represent independent readings.
DELETE older FROM patient_vitals_history older
JOIN patient_vitals_history newer ON newer.booking_id = older.booking_id
 AND (newer.recorded_at > older.recorded_at
   OR (older.recorded_at IS NULL AND newer.recorded_at IS NOT NULL)
   OR ((newer.recorded_at <=> older.recorded_at) AND newer.id > older.id));

ALTER TABLE patient_vitals_history
  ADD COLUMN updated_at DATETIME(6) NULL,
  ADD UNIQUE KEY uq_vitals_booking (booking_id);
UPDATE patient_vitals_history SET updated_at = recorded_at;
