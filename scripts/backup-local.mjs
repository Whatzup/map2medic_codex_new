// Encrypted logical backup and restoration rehearsal. Only the configured local MySQL is touched.
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
const key=Buffer.from(process.env.BACKUP_KEY_BASE64??'','base64');
if(key.length!==32)throw Error('BACKUP_KEY_BASE64 must contain a 32-byte random key');
const mode=process.argv[2],file=process.argv[3];
if(!['create','verify'].includes(mode)||!file)throw Error('Use create <new encrypted file> or verify <encrypted file>');
const local=dotenv.parse(await fs.readFile('.env.mysql-local'));
const config={host:'127.0.0.1',port:3307,user:'root',password:local.LOCAL_ROOT};
const c=await mysql.createConnection(config);
const hash=value=>createHash('sha256').update(value).digest('hex');
function encode(value){
 if(Buffer.isBuffer(value))return {$buffer:value.toString('base64')};
 if(value instanceof Date)return {$date:value.toISOString()};
 return value;
}
function decode(value){return value?.$buffer?Buffer.from(value.$buffer,'base64'):value?.$date?new Date(value.$date):value;}
let clone;
try{
 if(mode==='create'){
  await c.query('USE map2medic_dev');
  const [unhandled]=await c.query("SELECT ROUTINE_NAME FROM information_schema.routines WHERE routine_schema=DATABASE() UNION SELECT TRIGGER_NAME FROM information_schema.triggers WHERE trigger_schema=DATABASE()");
  if(unhandled.length)throw Error('Backup requires explicit routine and trigger support before proceeding');
  const [views]=await c.query("SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='VIEW'");
  const [tables]=await c.query("SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE' ORDER BY table_name");
  const backup={version:1,database:'map2medic_dev',createdAt:new Date().toISOString(),tables:[],views:[],files:[]};
  await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await c.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  for(const {TABLE_NAME:name} of tables){
   const [ddl]=await c.query('SHOW CREATE TABLE ??',[name]);
   const [rows]=await c.query('SELECT * FROM ??',[name]);
   backup.tables.push({name,ddl:ddl[0]['Create Table'],rows:rows.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,encode(v)])))});
  }
  for(const {TABLE_NAME:name} of views){const [ddl]=await c.query('SHOW CREATE VIEW ??',[name]);backup.views.push({name,ddl:ddl[0]['Create View']});}
  await c.commit();
  const uploads=path.resolve('backend/uploads');
  async function walk(folder){
   for(const item of await fs.readdir(folder,{withFileTypes:true})){const full=path.join(folder,item.name);
    if(item.isSymbolicLink())throw Error('Upload symlinks must be reviewed');
    if(item.isDirectory())await walk(full);
    else if(item.isFile()){
      const data=await fs.readFile(full);if(data.length>20*1024*1024)throw Error('Oversize upload requires streaming backup');
      backup.files.push({name:path.relative(uploads,full),data:data.toString('base64'),hash:hash(data)});
    }
   }
  }
  await walk(uploads);
  const raw=gzipSync(Buffer.from(JSON.stringify(backup)));
  if(raw.length>256*1024*1024)throw Error('Use streaming backup for datasets above 256MB');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([Buffer.from('M2MBK1'),iv,cipher.update(raw),cipher.final(),cipher.getAuthTag()]);
  await fs.writeFile(file,encrypted,{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({event:'backup_created',tables:backup.tables.length,uploads:backup.files.length,bytes:encrypted.length}));
 }else{
  const stat=await fs.stat(file);if(stat.size>256*1024*1024)throw Error('Backup exceeds verification memory limit');
  const data=await fs.readFile(file);
  if(data.subarray(0,6).toString()!=='M2MBK1')throw Error('Unknown backup format');
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(6,18));decipher.setAuthTag(data.subarray(-16));
  const backup=JSON.parse(gunzipSync(Buffer.concat([decipher.update(data.subarray(18,-16)),decipher.final()]),{maxOutputLength:512*1024*1024}).toString());
  if(backup.version!==1||backup.database!=='map2medic_dev')throw Error('Unexpected backup target');
  clone='m2mrestore'+randomBytes(8).toString('hex');await c.query('CREATE DATABASE ??',[clone]);await c.query('USE ??',[clone]);
  await c.query('SET FOREIGN_KEY_CHECKS=0');
  for(const table of backup.tables){
   if(!/^[a-zA-Z0-9_]+$/.test(table.name))throw Error('Invalid table');
   await c.query(table.ddl);
   for(const row of table.rows){
    const columns=Object.keys(row);if(!columns.length)continue;
    const values=columns.map(k=>{const v=decode(row[k]);return v&&typeof v==='object'&&!(v instanceof Date)&&!Buffer.isBuffer(v)?JSON.stringify(v):v;});
    await c.query('INSERT INTO ?? ('+columns.map(()=> '??').join(',')+') VALUES('+values.map(()=>'?').join(',')+')',[table.name,...columns,...values]);
   }
   const [[count]]=await c.query('SELECT COUNT(*) n FROM ??',[table.name]);
   if(Number(count.n)!==table.rows.length)throw Error('Restored row count mismatch');
   const [restored]=await c.query('SELECT * FROM ??',[table.name]);
   const canonical=rows=>rows.map(row=>JSON.stringify(Object.entries(row).map(([k,v])=>[k,encode(v)]))).sort();
   const originalRows=table.rows.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,decode(v)])));
   if(hash(JSON.stringify(canonical(restored)))!==hash(JSON.stringify(canonical(originalRows))))throw Error('Restored data mismatch: '+table.name);
  }
  for(const view of backup.views)await c.query(view.ddl.replaceAll('`map2medic_dev`','`'+clone+'`').replace(/DEFINER=\x60[^\x60]*\x60@\x60[^\x60]*\x60/,'').replace(/SQL SECURITY DEFINER/,'SQL SECURITY INVOKER'));
  await c.query('SET FOREIGN_KEY_CHECKS=1');
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'m2m-restore-'));
  try{
    for(const upload of backup.files){
      const relative=upload.name;
      if(path.isAbsolute(relative)||relative.split(/[\\/]/).includes('..'))throw Error('Unsafe upload path');
      const target=path.join(folder,relative),bytes=Buffer.from(upload.data,'base64');
      if(hash(bytes)!==upload.hash)throw Error('Upload integrity mismatch');
      await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});await fs.writeFile(target,bytes,{mode:0o600,flag:'wx'});
      if(hash(await fs.readFile(target))!==upload.hash)throw Error('Restored upload mismatch');
    }
    console.log(JSON.stringify({event:'restore_rehearsal_passed',tables:backup.tables.length,uploads:backup.files.length}));
  }finally{await fs.rm(folder,{recursive:true,force:true});}
 }
}finally{if(clone)await c.query('DROP DATABASE ??',[clone]);await c.end();}
