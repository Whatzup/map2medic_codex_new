// Invoked only by the guarded disposable MySQL regression runner.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import authRouter from '../server/routes/auth.ts';
import {withConnection, executeStmt, queryOne} from '../server/db.ts';
import {signUserToken} from '../server/utils/authHelpers.ts';
import {ageFromDob, calendarDate} from '../shared/demographics.ts';

export async function checkPatientProfiles() {
  const uid = 'family-workflow-fixture';
  await withConnection(c => executeStmt(c, "INSERT INTO users(uid,name,role) VALUES(?,'Family workflow fixture','patient')", [uid]));
  await withConnection(c => executeStmt(c, "INSERT INTO patients(id,user_id,relationship_to_user,patient_full_name,is_primary_profile) VALUES('family-self-fixture',?,'self','Profile fixture',1)", [uid]));
  const app = express(); app.use(express.json(), authRouter);
  const http = app.listen(0, '127.0.0.1'); await once(http, 'listening');
  const base = 'http://127.0.0.1:' + http.address().port;
  const token = signUserToken({uid, role:'patient'});
  const request = (path, body, method = body ? 'POST' : 'GET') => fetch(base + path, {method, headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, ...(body ? {body:JSON.stringify(body)} : {})});
  const family = '/api/patient/family-members';
  try {
    const fatherResponse = await request(family, {name:'Father fixture',relationship:'Father',gender:'Female',dateOfBirth:'1965-12-24'});
    assert.equal(fatherResponse.status,201); const father=(await fatherResponse.json()).familyMember;
    assert.equal(father.gender,'Male'); assert.equal(father.age,ageFromDob('1965-12-24'));
    assert.equal((await request(family,{name:'Duplicate father',relationship:'father'})).status,409);
    const mothers=await Promise.all([request(family,{name:'Mother A',relationship:'Mother',gender:'Male'}),request(family,{name:'Mother B',relationship:'mother'})]);
    assert.deepEqual(mothers.map(response=>response.status).sort(),[201,409]);
    const mother=(await mothers.find(response=>response.status===201).json()).familyMember;assert.equal(mother.gender,'Female');
    const childResponse=await request(family,{name:'Child fixture',relationship:'Child',gender:'Other',age:7});
    assert.equal(childResponse.status,201);const child=(await childResponse.json()).familyMember;
    assert.equal(child.dateOfBirth,null);assert.equal(child.age,7);assert.equal(child.gender,'Other');
    assert.equal((await request(family+'/'+child.id,{relationship:'Mother'},'PUT')).status,409);
    const newbornResponse=await request(family+'/'+child.id,{dateOfBirth:calendarDate(),age:99},'PUT');
    assert.equal(newbornResponse.status,200);assert.equal((await newbornResponse.json()).familyMember.age,0);
    const cleared=await request(family+'/'+child.id,{dateOfBirth:''},'PUT');assert.equal(cleared.status,200);
    const clearedMember=(await cleared.json()).familyMember;assert.equal(clearedMember.dateOfBirth,null);assert.equal(clearedMember.age,null);
    assert.equal((await request(family+'/'+father.id,{name:'Edited father',gender:'Female'},'PUT')).status,200);
    assert.equal((await request(family,{name:'Invalid DOB',relationship:'Other',dateOfBirth:'2999-01-01'})).status,400);
    assert.equal((await request(family,{name:'Invalid calendar',relationship:'Other',dateOfBirth:'2026-02-30'})).status,400);
    assert.equal((await request('/api/patient/profile',{dateOfBirth:'2000-12-24'},'PUT')).status,200);
    let profile=await (await request('/api/patient/profile')).json();assert.equal(profile.age,ageFromDob('2000-12-24'));
    assert.equal((await request('/api/patient/profile',{dateOfBirth:'',age:30},'PUT')).status,200);
    profile=await (await request('/api/patient/profile')).json();assert.equal(profile.dateOfBirth,null);assert.equal(profile.age,30);
    assert.equal((await request('/api/patient/profile',{dateOfBirth:''},'PUT')).status,200);
    profile=await (await request('/api/patient/profile')).json();assert.equal(profile.age,null);
    assert.equal((await request('/api/patient/profile',{dateOfBirth:'2999-01-01'},'PUT')).status,400);
    const saved=await withConnection(c=>queryOne(c,'SELECT gender,date_of_birth,age_years FROM patients WHERE id=?',[father.id]));assert.equal(saved.gender,'Male');
    assert.equal((await (await request(family)).json()).familyMembers.filter(member=>member.relationship==='mother').length,1);
    console.log('Patient profiles: real HTTP/MySQL gender mapping, concurrent parent uniqueness, age-only persistence, newborn/DOB calculation, clearing and future-date validation passed');
  } finally {http.closeAllConnections();await new Promise(resolve=>http.close(resolve));}
}
