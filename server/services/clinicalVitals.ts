import {HttpError} from './adminAuth.ts';
type Input=Record<string,unknown>;
const own=(data:Input,key:string)=>Object.prototype.hasOwnProperty.call(data,key);
function invalid(field:string,message:string):never{throw Object.assign(new HttpError(400,message),{code:'INVALID_VITALS',field});}
function first(data:Input,keys:string[]){return keys.find(key=>own(data,key)&&data[key]!==undefined);}
function numeric(raw:unknown,field:string,unit:string,integer=true):number|null{
 if(raw===undefined||raw===null||raw==='')return null;
 if(typeof raw!=='number'&&typeof raw!=='string')invalid(field,`${field} must be numeric`);
 const text=String(raw).trim().replace(new RegExp('\\s*(?:'+unit+')$','i'),'').trim();
 if(!/^-?\d+(?:\.\d+)?$/.test(text))invalid(field,`${field} must be numeric`);
 const value=Number(text);
 if(!Number.isFinite(value)||(integer&&!Number.isInteger(value)))invalid(field,`${field} must be ${integer?'a whole number':'numeric'}`);
 if(integer&&(value<0||value>2147483647))invalid(field,`${field} is outside the supported database range`);
 return value;
}
export function normalizeVitals(data:Input){
 const aliases={systolic:['bloodPressureSys','blood_pressure_sys','bp_systolic','systolic'],diastolic:['bloodPressureDia','blood_pressure_dia','bp_diastolic','diastolic'],pulse:['heartRate','heart_rate','pulseRate','pulse'],oxygen:['spO2','spo2'],glucose:['glucoseMgDl','glucose_mg_dl','bloodSugar','blood_sugar'],notes:['notes','nurseNotes']};
 const value=(keys:string[])=>{const key=first(data,keys);return key?data[key]:undefined;};
 const recognized=[...Object.values(aliases).flat(),'bloodPressure','temperatureC','temperature_c','temperatureF','temperature_f','temperature'];
 if(!recognized.some(key=>own(data,key)))invalid('vitals','Enter at least one vital or clinical note');
 let sys=value(aliases.systolic),dia=value(aliases.diastolic);
 if(data.bloodPressure!==undefined&&data.bloodPressure!==null&&data.bloodPressure!==''){
  if(typeof data.bloodPressure!=='string')invalid('bloodPressure','Blood pressure must use systolic/diastolic format');
  const bp=String(data.bloodPressure).trim().match(/^(\d+)(?:\s*\/\s*(\d+))?(?:\s*mmHg)?$/i);
  if(!bp)invalid('bloodPressure','Blood pressure must use systolic/diastolic format');
  if(sys===undefined)sys=bp[1];if(dia===undefined)dia=bp[2];
 }
 const notesValue=value(aliases.notes);
 if(notesValue!==undefined&&notesValue!==null&&typeof notesValue!=='string')invalid('notes','Clinical notes must be text');
 const notes=notesValue==null?'':String(notesValue);
 if(notes.length>10000)invalid('notes','Clinical notes exceed 10000 characters');
 const tempKey=first(data,['temperatureC','temperature_c','temperatureF','temperature_f','temperature']);
 let temperatureC=tempKey?numeric(data[tempKey],'temperature','°?[CF]',false):null;
 if(temperatureC!==null&&(tempKey==='temperatureF'||tempKey==='temperature_f'||(tempKey==='temperature'&&/F\s*$/i.test(String(data[tempKey])))))temperatureC=(temperatureC-32)*5/9;
 if(temperatureC!==null){temperatureC=Math.round(temperatureC*10)/10;if(Math.abs(temperatureC)>999.9)invalid('temperature','Temperature is outside the supported database range');}
 const spO2=numeric(value(aliases.oxygen),'spO2','%');if(spO2!==null&&spO2>100)invalid('spO2','SpO2 must be between 0 and 100');
 let glucose=value(aliases.glucose);if(glucose===undefined)glucose=notes.match(/Glucose:\s*(\d+)/i)?.[1];
 return {bloodPressureSys:numeric(sys,'systolic','mmHg'),bloodPressureDia:numeric(dia,'diastolic','mmHg'),heartRate:numeric(value(aliases.pulse),'pulse','bpm'),temperatureC,spO2,glucoseMgDl:numeric(glucose,'blood sugar','mg/dL'),notes};
}
