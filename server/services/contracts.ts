import {HttpError} from './adminAuth.ts';
export function object(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new HttpError(400,'JSON object required');return value as Record<string,unknown>;
}
export function string(value:unknown,name:string,max=255){
 if(typeof value!=='string'||!value.trim()||value.length>max)throw new HttpError(400,'Invalid '+name);return value.trim();
}
export function integer(value:unknown,name:string,min:number,max:number){
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw new HttpError(400,'Invalid '+name);return value;
}
export function choice<T extends string>(value:unknown,name:string,allowed:readonly T[]):T{
 if(typeof value!=='string'||!allowed.includes(value as T))throw new HttpError(400,'Invalid '+name);return value as T;
}
export function requestKey(value:unknown){const key=string(value,'request reference',128);if(!/^[a-zA-Z0-9_-]+$/.test(key))throw new HttpError(400,'Invalid request reference');return key;}
