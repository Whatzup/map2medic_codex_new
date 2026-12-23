import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {spawn} from 'node:child_process';
import {HttpError} from './adminAuth.ts';
const MAGIC=Buffer.from('M2MFILE1');
function fileKey(id:string){
 const ring=JSON.parse(process.env.FILE_DECRYPT_KEYS||'{}');
 const active=process.env.FILE_KEY_ID||'primary';
 const raw=id===active?process.env.FILE_ENCRYPTION_KEY_BASE64:ring[id];
 const key=Buffer.from(raw||'','base64');if(key.length!==32)throw new HttpError(503,'Document encryption key unavailable');return key;
}
export function encryptDocument(bytes:Buffer){
 if(!process.env.FILE_ENCRYPTION_KEY_BASE64){
  if(process.env.FILE_ENCRYPTION_REQUIRED==='1')throw new HttpError(503,'Private document storage is not configured');
  return bytes;
 }
 const id=Buffer.from(process.env.FILE_KEY_ID||'primary');if(id.length>32)throw Error('Invalid file key identifier');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',fileKey(id.toString()),iv);
 const content=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return Buffer.concat([MAGIC,Buffer.from([id.length]),id,iv,cipher.getAuthTag(),content]);
}
export function decryptDocument(bytes:Buffer){
 if(!bytes.subarray(0,8).equals(MAGIC))return bytes;
 const length=bytes[8];if(!length||length>32||bytes.length<9+length+28)throw new HttpError(503,'Document integrity check failed');
 const id=bytes.subarray(9,9+length).toString(),offset=9+length;
 const decipher=createDecipheriv('aes-256-gcm',fileKey(id),bytes.subarray(offset,offset+12));
 decipher.setAuthTag(bytes.subarray(offset+12,offset+28));
 try{return Buffer.concat([decipher.update(bytes.subarray(offset+28)),decipher.final()])}
 catch{throw new HttpError(503,'Document integrity check failed')}
}
export async function scanDocument(bytes:Buffer){
 const command=process.env.FILE_SCANNER_PATH;
 if(!command){if(process.env.FILE_SCAN_REQUIRED==='1')throw new HttpError(503,'Document scanner unavailable');return 'UNSCANNED';}
 if(!path.isAbsolute(command))throw new HttpError(503,'Scanner configuration invalid');
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'m2m-scan-'));
 try{
  const input=path.join(folder,'document');await fs.writeFile(input,bytes,{mode:0o600,flag:'wx'});
  const code=await new Promise<number|null>((resolve,reject)=>{
   const child=spawn(command,['--no-summary','--',input],{stdio:'ignore',timeout:15000});
   child.once('error',reject);child.once('close',resolve);
  }).catch(()=>null);
  if(code===1)throw new HttpError(400,'Document rejected by malware scan');
  if(code!==0)throw new HttpError(503,'Document scanner unavailable');return 'SCANNED';
 }finally{await fs.rm(folder,{recursive:true,force:true});}
}
export async function writeDocument(target:string,bytes:Buffer){
 const scan=await scanDocument(bytes);
 await fs.writeFile(target,encryptDocument(bytes),{flag:'wx',mode:0o600});
 return {scan,encrypted:Boolean(process.env.FILE_ENCRYPTION_KEY_BASE64)};
}
export async function readDocument(target:string){
 const stat=await fs.lstat(target);if(!stat.isFile()||stat.size>20*1024*1024)throw new HttpError(404,'Document unavailable');
 return decryptDocument(await fs.readFile(target));
}
