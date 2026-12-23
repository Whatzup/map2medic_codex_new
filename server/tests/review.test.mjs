import test from 'node:test';
import assert from 'node:assert/strict';
import {canProgress, validVisitCode} from '../services/visitPolicy.ts';
import {publicProvider, withoutVisitCodes} from '../services/responsePolicy.ts';
import {invoice, prescriptionIds} from '../services/invoice.ts';
import {mapBookingRow, redactBookingForPreAcceptanceProvider as project} from '../services/dispatchService.ts';

test('provider response strips nested visit codes without changing the patient event', () => {
  const booking = {start_otp:'1234', completeServiceOtp:'4321', otpCode:'1234', status:'accepted'};
  assert.deepEqual(withoutVisitCodes({items:[booking]}), {items:[{status:'accepted'}]});
  assert.equal(booking.start_otp,'1234');
  for (const status of ['assigned','accepted','arrived','in_progress','awaiting_completion_confirmation']) {
    const row = mapBookingRow({status,start_service_otp:'1234',complete_service_otp:'4321'});
    assert.doesNotMatch(JSON.stringify(project(row)), /1234|4321/);
  }
});
test('pre-acceptance offers exclude clinical notes, patient IDs and coordinates', () => {
  const offer = project({status:'requested',patientId:'private',medicalNotes:'private',
    patientLat:45,items:[{title:'Visit',notes:'private'}]});
  assert.equal(offer.patientRedacted,true);
  assert.doesNotMatch(JSON.stringify(offer),/private|patientLat/);
});
test('directory exposes public data only', () => {
  const user = publicProvider({id:'p', name:'A', phone:'x',email:'x',userId:'x',
    liveLat:10,baseAddress:'x',skills:['care',{phone:'x'}],extra:'x'});
  assert.deepEqual(user,{id:'p',name:'A',skills:['care'],badges:[]});
});
test('generic transitions cannot skip arrival, OTP, completion or reopen a visit', () => {
  assert.ok(canProgress('assigned','en_route'));
  assert.ok(canProgress('on_the_way','arrived'));
  assert.ok(canProgress('arriving','arrived'));
  assert.ok(canProgress('awaiting_completion_confirmation','awaiting_completion_confirmation'));
  for (const [a,b] of [['accepted','arrived'],['arrived','in_progress'],['arrived','accepted'],
    ['in_progress','completed'],['cancelled','accepted'],['completed','completed'],['requested','accepted']])
    assert.equal(canProgress(a,b),false);
});
test('missing or malformed visit codes fail closed', () => {
  assert.ok(validVisitCode('1234','1234'));
  for (const code of [undefined,null,'','123','abcd','12345','1234 ',1234])
    assert.equal(validVisitCode(code,code),false);
  assert.equal(validVisitCode(null,'1234'),false);
});
test('catalog determines prescription requirement even for mixed orders', () => {
  const services = [{id:'a',price:20},{id:'b',price:10,requires_prescription:1}];
  const items = [{serviceId:'a'},{serviceId:'b',requiresPrescription:false}];
  assert.equal(invoice(items,services).requiresPrescription,true);
  assert.equal(invoice(items.slice(0,1),services).requiresPrescription,false);
  assert.throws(()=>prescriptionIds({},true),/attach/);
  assert.throws(()=>prescriptionIds({prescriptionIds:[{}]},true),/Invalid/);
  assert.deepEqual(prescriptionIds({rxPrescriptionId:'rx',prescriptionIds:['rx','b']},true),['rx','b']);
});

import {after} from 'node:test';
import {closePool} from '../db.ts';
after(closePool);

import {withinShift,coversSkills} from '../services/eligibility.ts';
test('dispatch requires every verified skill, minimum proficiency and required license',()=>{
  const required=[{skill_id:'one',minimum_proficiency:'experienced',requires_license_verification:1},
    {skill_id:'two',minimum_proficiency:'junior'}];
  const skills=[{skill_id:'one',proficiency_level:'specialist',is_verified:1},
    {skill_id:'two',proficiency_level:'junior',is_verified:1}];
  assert.equal(coversSkills(required,skills,true),true);
  assert.equal(coversSkills(required,skills,false),false);
  assert.equal(coversSkills(required,skills.slice(0,1),true),false);
  assert.equal(coversSkills(required,[skills[0],{...skills[1],is_verified:0}],true),false);
  assert.equal(coversSkills(required,[{...skills[0],proficiency_level:'junior'},skills[1]],true),false);
});
test('IST shifts cover overnight work and exclude end times, breaks and days off',()=>{
  const shifts=[{day_of_week:0,is_active:1,start_time:'22:00:00',end_time:'06:00:00'}];
  assert.ok(withinShift(shifts,new Date('2026-01-05T16:30:00Z')));
  assert.ok(withinShift(shifts,new Date('2026-01-05T23:00:00Z')));
  assert.equal(withinShift(shifts,new Date('2026-01-06T00:30:00Z')),false);
  assert.equal(withinShift(shifts,new Date('2026-01-06T16:30:00Z')),false);
  assert.equal(withinShift([{...shifts[0],is_active:0}],new Date('2026-01-05T16:30:00Z')),false);
});
