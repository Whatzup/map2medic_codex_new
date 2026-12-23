import test from 'node:test';
import {after} from 'node:test';
import {closePool} from '../db.ts';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptDocument,decryptDocument} from '../services/documentStorage.ts';
import {validateProductionConfig} from '../productionConfig.ts';
after(closePool);
test('private document encryption detects tampering, supports rotation and preserves legacy files',()=>{
 const saved={...process.env};
 try{
  process.env.FILE_ENCRYPTION_KEY_BASE64=randomBytes(32).toString('base64');process.env.FILE_KEY_ID='one';
  const plain=Buffer.from('%PDF-synthetic'),encrypted=encryptDocument(plain);
  assert.ok(!encrypted.includes(plain));assert.deepEqual(decryptDocument(encrypted),plain);
  process.env.FILE_DECRYPT_KEYS=JSON.stringify({one:process.env.FILE_ENCRYPTION_KEY_BASE64});
  process.env.FILE_KEY_ID='two';process.env.FILE_ENCRYPTION_KEY_BASE64=randomBytes(32).toString('base64');
  assert.deepEqual(decryptDocument(encrypted),plain);
  const corrupt=Buffer.from(encrypted);corrupt[corrupt.length-1]^=1;assert.throws(()=>decryptDocument(corrupt));
  assert.deepEqual(decryptDocument(plain),plain);
 }finally{for(const key of ['FILE_ENCRYPTION_KEY_BASE64','FILE_KEY_ID','FILE_DECRYPT_KEYS']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});
test('direct production startup rejects ephemeral or shared secrets',()=>{
 assert.throws(()=>validateProductionConfig({NODE_ENV:'production'}));
 assert.throws(()=>validateProductionConfig({NODE_ENV:'production',JWT_SECRET:'x'.repeat(32),ADMIN_JWT_SECRET:'x'.repeat(32),APP_URL:'https://example.com'}));
 assert.doesNotThrow(()=>validateProductionConfig({NODE_ENV:'production',JWT_SECRET:'x'.repeat(32),ADMIN_JWT_SECRET:'y'.repeat(32),APP_URL:'https://example.com'}));
});
