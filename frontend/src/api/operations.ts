import {requestJson,requestAdminJson} from './transport';
export interface SupportCase {id:string;owner_uid:string;receipt:string|null;category:string;subject:string;status:string;assigned_uid:string|null;created_at:string}
export const supportApi={
 list:()=>requestJson<{items:SupportCase[]}>('/support/cases',{noCache:true}),
 open:(payload:{category:string;subject:string;receipt?:string})=>requestJson<{id:string}>('/support/cases',{method:'POST',body:JSON.stringify(payload)}),
 timeline:(id:string)=>requestJson<{item:SupportCase;events:Array<{action:string;note:string|null;created_at:string}>}>('/support/cases/'+encodeURIComponent(id),{noCache:true}),
};
export const operationsApi={
 status:(token:string)=>requestAdminJson<any>('/admin/operations',token),
 jobs:(token:string)=>requestAdminJson<any>('/admin/operations/jobs',token),
 cases:(token:string)=>requestAdminJson<{items:SupportCase[]}>('/admin/support/cases',token),
 updateCase:(token:string,id:string,payload:{status:string;note:string;assignedUid?:string})=>requestAdminJson('/admin/support/cases/'+encodeURIComponent(id),token,{method:'PATCH',body:JSON.stringify(payload)}),
 roster:(token:string)=>requestAdminJson<{items:Array<{uid:string;name:string;available_until:string|null;priority:number|null}>}>('/admin/safety/roster',token),
 duty:(token:string,payload:{uid:string;hours:number;priority:number})=>requestAdminJson('/admin/safety/roster',token,{method:'POST',body:JSON.stringify(payload)}),
 changeSafety:(token:string,id:number,payload:{action:string;uid?:string;note:string})=>requestAdminJson('/admin/safety/escalations/'+id,token,{method:'PATCH',body:JSON.stringify(payload)}),
};
