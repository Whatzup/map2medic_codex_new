import { expectedMigrations } from './migrationManifest.ts';
export function verifyDigests(rows: Array<Record<string,any>>) {
  const applied = new Map(rows.map(row => [row.name,row.digest]));
  return Object.entries(expectedMigrations).every(([key,value])=>applied.get(key)===value);
}
// Zero-row probes detect missing columns even with intact migration history.
export const schemaProbes = [
  'SELECT age_years FROM patients LIMIT 0',
  'SELECT categories FROM app_feedback LIMIT 0',
  'SELECT updated_at,recorded_at,blood_pressure_sys,blood_pressure_dia,heart_rate,temperature_c,spo2,glucose_mg_dl,notes FROM patient_vitals_history LIMIT 0',
  'SELECT checkin_otp_verified_at FROM bookings LIMIT 0',
  'SELECT context_hash,requested_method FROM checkout_intents LIMIT 0',
  'SELECT is_mock,mock_outcome FROM checkout_intents LIMIT 0',
  'SELECT receipt,state FROM mock_checkout_reservations LIMIT 0',
  'SELECT location_frozen,delivery_latitude,delivery_longitude FROM bookings LIMIT 0',
  'SELECT reference_id,state FROM checkout_refunds LIMIT 0',
  'SELECT state,lease_token FROM background_jobs LIMIT 0',
  'SELECT status FROM operations_cases LIMIT 0',
  'SELECT data FROM metric_snapshots LIMIT 0',
  'SELECT revision FROM cart_items LIMIT 0',
  'SELECT package_id FROM checkout_intents LIMIT 0',
  'SELECT fingerprint_version FROM booking_intents LIMIT 0',
  'SELECT last_reconciled_at,reconciliation_code FROM checkout_intents LIMIT 0',
  'SELECT owner_uid,status,total_paise FROM care_packages LIMIT 0',
  'SELECT active_slot FROM package_redemptions LIMIT 0',
  'SELECT scheduled_start FROM bookings LIMIT 0',
  'SELECT body FROM notifications LIMIT 0',
  'SELECT prescription_notes FROM teleconsult_sessions LIMIT 0',
  'SELECT escalation_id,notified_at,acknowledged_at FROM safety_delivery LIMIT 0',
  'SELECT reference_id,state FROM finance_actions LIMIT 0',
  'SELECT user_id,snapshot,state FROM checkout_reservations LIMIT 0',
  'SELECT escalation_id,actor_uid,action FROM safety_history LIMIT 0',
];
