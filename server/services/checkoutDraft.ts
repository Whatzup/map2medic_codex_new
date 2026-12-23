import {CheckoutError, prescriptionIds, type invoice} from './invoice.ts';

type Invoice = ReturnType<typeof invoice>;
export type SavedBooking = Record<string, any> & {patientId:string; bookingItems:Invoice['lines']};
export function parseSnapshot(value:unknown): Record<string, any> {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return parsed && typeof parsed==='object' && !Array.isArray(parsed) ? parsed as Record<string,any> : {};
  } catch { return {}; }
}

// Accept operational fields only. Totals, ownership, payment proof and service
// prices always come from the server's invoice and authenticated session.
export function normalizeBooking(uid:string, input:unknown, bill:Invoice, method:string|null,
  recipient:string|null, prescriptions:string[]): SavedBooking | undefined {
  if(input===undefined) return;
  if(!input || typeof input!=='object' || Array.isArray(input)) throw new CheckoutError(400,'Invalid booking draft');
  const draft=input as Record<string,unknown>;
  const text=(key:string,max:number,required=false)=>{
    const value=draft[key];
    if(value==null && !required) return undefined;
    if(typeof value!=='string'||value.length>max||(required&&!value.trim()))
      throw new CheckoutError(400,'Invalid draft '+key);
    return value.trim();
  };
  const family=text('familyMemberId',255) || null;
  if(family!==recipient || JSON.stringify(prescriptionIds(draft,false).sort())!==JSON.stringify([...prescriptions].sort()))
    throw new CheckoutError(409,'Draft recipient or prescriptions changed');
  const assignmentMode=draft.assignmentMode ?? 'AUTO';
  if(!['AUTO','MANUAL'].includes(String(assignmentMode))) throw new CheckoutError(400,'Invalid assignment mode');
  const provider=text('selectedProviderId',255);
  if(assignmentMode==='MANUAL'&&!provider) throw new CheckoutError(400,'Select a provider');
  const coordinate=(key:string,max:number)=>{
    const value=draft[key];
    if(value==null) return null;
    if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>max) throw new CheckoutError(400,'Invalid draft coordinates');
    return value;
  };
  const address=text('patientAddress',2000,true)!;
  if(!method) throw new CheckoutError(400,'Select a payment method');
  return {
    cartVersions:Array.isArray(draft.cartVersions)?draft.cartVersions.filter(v=>v&&typeof v.serviceId==='string'&&Number.isSafeInteger(v.revision)).slice(0,100):[],
    patientId:uid, familyMemberId:family || undefined,
    patientName:text('patientName',255,true), patientPhone:text('patientPhone',50),
    patientAddress:address,addressId:text('addressId',255),
    patientLat:coordinate('patientLat',90),patientLng:coordinate('patientLng',180),
    landmark:text('landmark',255), timeSlot:text('timeSlot',100) || 'Immediate (15-30 Mins)',
    assignmentMode, selectedProviderId:assignmentMode==='MANUAL'?provider:undefined,
    medicalNotes:text('medicalNotes',5000), prescriptionIds:[...prescriptions],
    paymentMethod:method,totalAmount:bill.total,bookingItems:bill.lines,
  };
}

export function sameBooking(a:Record<string,any>,b:Record<string,any>) {
  const fields=['patientId','familyMemberId','patientName','patientPhone','patientAddress',
    'addressId','patientLat','patientLng','landmark','timeSlot','assignmentMode','selectedProviderId',
    'medicalNotes','paymentMethod'];
  return JSON.stringify(fields.map(key=>a[key]??null))===JSON.stringify(fields.map(key=>b[key]??null));
}
