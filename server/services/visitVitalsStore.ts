import {executeStmt,queryOne,type DbConnection} from '../db.ts';
import type {normalizeVitals} from './clinicalVitals.ts';
import {randomUUID} from 'node:crypto';

// Both callers hold the assigned booking lock and have checked clinicalWriteError.
export async function saveVisitVitals(conn:DbConnection, patientId:string, bookingId:string, v:ReturnType<typeof normalizeVitals>){
  await executeStmt(conn, `INSERT INTO patient_vitals_history
    (id,patient_id,booking_id,blood_pressure_sys,blood_pressure_dia,heart_rate,temperature_c,spo2,glucose_mg_dl,notes,recorded_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,NOW(6),NOW(6))
    ON DUPLICATE KEY UPDATE blood_pressure_sys=VALUES(blood_pressure_sys),
      blood_pressure_dia=VALUES(blood_pressure_dia),heart_rate=VALUES(heart_rate),
      temperature_c=VALUES(temperature_c),spo2=VALUES(spo2),glucose_mg_dl=VALUES(glucose_mg_dl),
      notes=VALUES(notes),recorded_at=NOW(6),updated_at=NOW(6)`,
    ['vit-'+randomUUID(),patientId,bookingId,v.bloodPressureSys,v.bloodPressureDia,v.heartRate,v.temperatureC,v.spO2,v.glucoseMgDl,v.notes]);
  const row=await queryOne(conn,'SELECT * FROM patient_vitals_history WHERE booking_id=? AND patient_id=?',[bookingId,patientId]);
  if(!row) throw new Error('Visit vitals patient mismatch');
  return row;
}
