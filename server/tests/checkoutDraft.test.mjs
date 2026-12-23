import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBooking,parseSnapshot,sameBooking} from '../services/checkoutDraft.ts';
import {invoice} from '../services/invoice.ts';
const bill=invoice([{serviceId:'s',quantity:1}],[{id:'s',name:'Fixture',price:100}]);
const original={patientName:'A',patientAddress:'Address A',patientLat:0,patientLng:0,prescriptionIds:[]};
test('saved booking allowlists fields and derives payer, prices and method on the server',()=>{
  const saved=normalizeBooking('u',{...original,patientId:'other',totalAmount:1,paymentStatus:'paid',extra:'discard'},bill,'upi',null,[]);
  assert.equal(saved.patientId,'u');assert.equal(saved.totalAmount,130);
  assert.equal(saved.paymentMethod,'upi');assert.equal(saved.patientLat,0);
  assert.equal(saved.paymentStatus,undefined);assert.equal(saved.extra,undefined);
});
test('saved visits reject recipient changes, invalid coordinates and missing assignment',()=>{
  for(const change of [{familyMemberId:'other'},{prescriptionIds:['other']},{patientLat:91},{patientLng:181},
    {patientAddress:''},{patientName:{}},{assignmentMode:'MANUAL'},{assignmentMode:'INVALID'}])
    assert.throws(()=>normalizeBooking('u',{...original,...change},bill,'upi',null,[]));
});
test('saved visit identity ignores line titles but binds address, notes and assignment',()=>{
  const saved=normalizeBooking('u',original,bill,'upi',null,[]);
  assert.ok(sameBooking(saved,{...saved,bookingItems:[]}));
  for(const change of [{patientAddress:'B'},{medicalNotes:'new'},{assignmentMode:'MANUAL'},
    {selectedProviderId:'other'},{patientLat:1},{patientPhone:'1'}]) assert.ok(!sameBooking(saved,{...saved,...change}));
  assert.deepEqual(parseSnapshot('{broken'),{});
});
