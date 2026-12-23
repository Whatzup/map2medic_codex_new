import {requestJson} from './transport';
import type {Booking} from '../types/carex';
export interface CarePackage {id:string;receipt:string;serviceId:string;patientName:string;status:string;remaining:number;totalPaise:number;unusedPaise:number;
 redemptions:Array<{id:string;slot_number:number;booking_id:string|null;status:string;allocated_paise:number}>}
export const packagesApi={
 packages:()=>requestJson<{items:CarePackage[]}>('/packages',{noCache:true}),
 purchasePackage:(receipt:string)=>requestJson<{id:string}>('/packages/purchase',{method:'POST',body:JSON.stringify({receipt})}),
 redeemPackage:(id:string,payload:{requestKey:string;addressId?:string;prescriptionIds?:string[];scheduledAt?:string})=>requestJson<Booking>('/packages/'+encodeURIComponent(id)+'/redeem',{method:'POST',body:JSON.stringify(payload)}),
};
