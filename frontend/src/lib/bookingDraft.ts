import type {PatientUser,SavedAddress,PaymentMethod} from '../types/carex';
import type {FlowCartItem} from '../types/flowTypes';

export function buildBookingDraft({patientUser,selectedAddress,deliveryAddress,cartItems,customMeta,method,receipt,orderId}:{
  patientUser:PatientUser; selectedAddress?:SavedAddress|null; deliveryAddress?:string;
  cartItems:FlowCartItem[]; customMeta?:Record<string,any>|null;
  method:PaymentMethod;receipt?:string;orderId?:string;
}) {
  const meta=customMeta ?? {};
  const primary=cartItems[0]?.service;
  const assignmentMode=meta.careAssignmentMode==='manual'||meta.assignmentMode==='MANUAL'||meta.assignment_mode==='manual'?'MANUAL':'AUTO';
  const selectedProviderId=assignmentMode==='MANUAL' ? meta.selectedNurseId||meta.provider_id||meta.selectedProviderId : undefined;
  const bookingItems=meta.bookingItems||meta.customBookingItems||cartItems.map((item,index)=>({
    id:'item-'+(index+1),serviceId:item.service.id,title:item.service.title,
    quantity:item.quantity,status:'pending',price:item.service.price,
  }));
  const subtotal=meta.basePrice??meta.customBasePrice??cartItems.reduce((sum,item)=>sum+item.service.price*item.quantity,0);
  return {
    cartVersions:cartItems.filter(item=>Number.isSafeInteger(item.revision)).map(item=>({serviceId:item.service.id,revision:item.revision})),
    requestKey:receipt,gatewayOrderId:orderId,patientId:patientUser.id,
    patientName:meta.patientName||patientUser.name||'Patient',
    patientPhone:patientUser.phone||'',familyMemberId:meta.familyMemberId||undefined,
    serviceId:primary?.id,serviceName:primary?.title,category:primary?.category,
    patientAddress:deliveryAddress||patientUser.address||'',addressId:selectedAddress?.id||undefined,
    patientLat:selectedAddress?.latitude??patientUser.latitude??null,
    patientLng:selectedAddress?.longitude??patientUser.longitude??null,
    timeSlot:meta.timeSlot||'Immediate (15-30 Mins)',assignmentMode,selectedProviderId,
    medicalNotes:meta.medicalNotes||cartItems.map(item=>`${item.service.title} (x${item.quantity})`).join(', '),
    prescriptionIds:meta.prescriptionIds??(meta.rxPrescriptionId?[meta.rxPrescriptionId]:[]),
    rxPrescriptionId:meta.rxPrescriptionId,paymentMethod:method,
    totalAmount:meta.totalAmount??meta.customTotalAmount??subtotal+(cartItems.length?30:0),
    bookingItems,
  };
}
