import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {closePool} from '../db.ts';
import {validateMockEnvironment} from '../services/mockGateway.ts';
import {validateProductionConfig} from '../productionConfig.ts';
import {credentials} from '../services/razorpay.ts';
import {sandboxCredentials} from '../services/payu.ts';
after(closePool);
test('mock gateway requires explicit local or disposable test database and is forbidden in production',()=>{
 const env={PAYMENT_GATEWAY:'mock',PAYMENT_MODE:'mock',NODE_ENV:'development',M2M_LOCAL_DB:'1'};
 const target={host:'127.0.0.1',port:3307,database:'map2medic_dev',user:'map2medic_dev'};
 assert.doesNotThrow(()=>validateMockEnvironment(env,target));
 for(const change of [{NODE_ENV:'production'},{M2M_LOCAL_DB:'0'},{PAYMENT_MODE:'sandbox'},{MAP2MEDIC_PROD:'1'}])
  assert.throws(()=>validateMockEnvironment({...env,...change},target));
 for(const change of [{host:'remote.example'},{port:3306},{database:'production'},{user:'root'}])
  assert.throws(()=>validateMockEnvironment(env,{...target,...change}));
 assert.doesNotThrow(()=>validateMockEnvironment({...env,NODE_ENV:'test',MIGRATION_ENV:'test'},
  {host:'127.0.0.1',port:3306,database:'m2m_ci',user:'m2m_ci'}));
 assert.throws(()=>validateProductionConfig({NODE_ENV:'production',PAYMENT_GATEWAY:'mock'}));
});
test('selecting mock disables external gateway credentials even if sandbox secrets are retained',()=>{
 const previous=process.env.PAYMENT_GATEWAY;
 try{process.env.PAYMENT_GATEWAY='mock';assert.throws(credentials);}
 finally{if(previous===undefined)delete process.env.PAYMENT_GATEWAY;else process.env.PAYMENT_GATEWAY=previous;}
 assert.throws(()=>sandboxCredentials({PAYMENT_GATEWAY:'mock',PAYMENT_MODE:'mock',PAYU_MERCHANT_KEY:'fixture',PAYU_MERCHANT_SALT:'fixture'}),{code:'PAYU_PAUSED'});
});
test('explicit ALLOW_REMOTE_MOCK_PAYMENTS=1 allows mock mode on remote/production targets while keeping default blocked',()=>{
 const remoteTarget={host:'srv.hstgr.io',port:3306,database:'u123_map2medic',user:'u123_app'};
 const mockEnv={PAYMENT_GATEWAY:'mock',PAYMENT_MODE:'mock',NODE_ENV:'production',MAP2MEDIC_PROD:'1',JWT_SECRET:'a'.repeat(32),ADMIN_JWT_SECRET:'b'.repeat(32),APP_URL:'https://map2medic.com'};
 assert.throws(()=>validateMockEnvironment(mockEnv,remoteTarget));
 assert.throws(()=>validateProductionConfig(mockEnv));
 assert.doesNotThrow(()=>validateMockEnvironment({...mockEnv,ALLOW_REMOTE_MOCK_PAYMENTS:'1'},remoteTarget));
 assert.doesNotThrow(()=>validateProductionConfig({...mockEnv,ALLOW_REMOTE_MOCK_PAYMENTS:'1'}));
 assert.throws(()=>validateMockEnvironment({...mockEnv,PAYMENT_MODE:'sandbox',ALLOW_REMOTE_MOCK_PAYMENTS:'1'},remoteTarget));
});
