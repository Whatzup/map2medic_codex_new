import {canEditVisitVitals} from '../../frontend/src/utils/visitPermissions.ts';
import {clinicalWriteError} from '../services/visitPolicy.ts';
import test,{after} from 'node:test';
import {closePool} from '../db.ts';
after(()=>closePool());
import assert from 'node:assert/strict';
import {normalizeVitals} from '../services/clinicalVitals.ts';
import {parseProviderRoute,buildProviderPath} from '../../frontend/src/navigation/providerRoutes.ts';
test('provider legacy routes resolve to one visits and one profile destination',()=>{
 for(const path of ['/provider/active-visit','/provider/active-visit/','/provider/visits'])assert.deepEqual(parseProviderRoute(path),{tab:'provider-visits',subView:null});
 for(const path of ['/provider/profile','/provider/my-profile'])assert.deepEqual(parseProviderRoute(path),{tab:'provider-portal',subView:null});
 assert.equal(buildProviderPath('provider-active-visit',null),'/provider/visits');
 for(const sub of ['credentials','services','availability','bank-details','feedback']){
  assert.deepEqual(parseProviderRoute('/provider/my-profile/'+sub),{tab:'provider-portal',subView:sub});
  assert.equal(buildProviderPath('provider-portal',sub),'/provider/profile/'+sub);
 }
 assert.equal(parseProviderRoute('/provider-unrelated'),null);
});
test('clinical snapshots and numeric API fields normalize to the same database values',()=>{
 const expected={bloodPressureSys:120,bloodPressureDia:80,heartRate:72,temperatureC:37,spO2:98,glucoseMgDl:103,notes:'Recorded by provider'};
 assert.deepEqual(normalizeVitals({bloodPressure:'120/80 mmHg',pulseRate:'72 bpm',temperature:'98.6 °F',spO2:'98%',bloodSugar:'103 mg/dL',nurseNotes:expected.notes}),expected);
 assert.deepEqual(normalizeVitals({bp_systolic:120,bp_diastolic:80,pulse:72,temperature_c:37,spo2:98,blood_sugar:103,notes:expected.notes}),expected);
});
test('invalid clinical input returns explicit field errors rather than null or partial values',()=>{
 for(const data of [{},{bloodPressure:'abc'},{pulse:'72abc'},{pulse:{}},{spo2:101},{notes:42},{temperatureC:'unknown'},{blood_sugar:'123x'}])assert.throws(()=>normalizeVitals(data),error=>error.statusCode===400&&error.code==='INVALID_VITALS'&&Boolean(error.field));
});
test('empty edited fields are preserved and legacy glucose notes remain compatible',()=>{
 assert.deepEqual(normalizeVitals({bloodPressure:'',nurseNotes:''}),{bloodPressureSys:null,bloodPressureDia:null,heartRate:null,temperatureC:null,spO2:null,glucoseMgDl:null,notes:''});
 assert.equal(normalizeVitals({nurseNotes:'Original note (Glucose: 105 mg/dL)'}).glucoseMgDl,105);
});

test('provider confirmation keeps vitals editable until the independent patient confirmation',()=>{
 const row={status:'awaiting_completion_confirmation',checkin_otp_verified_at:'verified',is_completed_by_patient:0};
 assert.equal(clinicalWriteError(row),null);
 assert.match(clinicalWriteError({...row,is_completed_by_patient:1}),/read-only/);
 const booking={status:'awaiting_completion_confirmation',checkinOtpVerifiedAt:'verified',isCompletedByProvider:true,isCompletedByPatient:false};
 assert.equal(canEditVisitVitals(booking),true);
 assert.equal(canEditVisitVitals({...booking,isCompletedByPatient:true}),false);
 assert.equal(canEditVisitVitals({...booking,status:'completed',isCompletedByPatient:true}),false);
});
