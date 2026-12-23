import type {PatientVitalRecord} from '../types/carex';

export function vitalsHistory(records:PatientVitalRecord[]) {
  // API order is newest first, including microsecond ties resolved by SQL.
  const seen=new Set<string>();
  const history=records.filter(row=>{
    if(!row.bookingId)return true;
    if(seen.has(row.bookingId))return false;
    seen.add(row.bookingId);
    return true;
  });
  const latest=history.find(row=>row.bookingId && [row.bloodPressure,row.bloodPressureSys,row.bloodPressureDia,
    row.heartRate,row.temperatureC,row.temperatureF,row.spO2,row.glucoseMgDl].some(value=>value!=null && value!==''));
  return {history,latest};
}
