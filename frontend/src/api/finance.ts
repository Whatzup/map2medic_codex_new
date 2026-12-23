import {requestAdminJson} from './transport';

export interface FinanceActionRequest {
  bookingId:string;reference:string;amountPaise:number;reason:string;
}
export interface FinanceException {
  receipt:string;gateway_order:string|null;payment_id:string|null;booking_id:string|null;
  amount_paise:number;reason:string;created_at:string;
}
export interface FinanceAction {
  reference_id:string;booking_id:string;kind:'REFUND'|'REMITTANCE';amount_paise:number;
  state:string;gateway_ref:string|null;reason:string;created_at:string;
}
export interface CheckoutRefund {
  reference_id:string;receipt:string;amount_paise:number;state:string;gateway_ref:string|null;reason:string;
}

export const financeApi={
  financeExceptions:(token:string,after='')=>requestAdminJson<{items:FinanceException[];nextCursor:string|null}>(
    '/admin/payments/reconciliation?after='+encodeURIComponent(after),token),
  financeActions:(token:string,after='')=>requestAdminJson<{items:FinanceAction[];nextCursor:string|null}>(
    '/admin/payments/actions?after='+encodeURIComponent(after),token),
  refundCheckout:(token:string,payload:{receipt:string;reference:string;amountPaise:number;reason:string;refundId?:string})=>
    requestAdminJson<{state:string;refundId?:string}>('/admin/payments/refunds',token,{method:'POST',body:JSON.stringify(payload)}),
  checkoutRefunds:(token:string,after='')=>requestAdminJson<{items:CheckoutRefund[];nextCursor:string|null}>(
    '/admin/payments/checkout-refunds?after='+encodeURIComponent(after),token),
  refundPayment:(token:string,payload:FinanceActionRequest & {refundId?:string})=>
    requestAdminJson<{state:string;refundId?:string}>('/admin/payments/refunds',token,{method:'POST',body:JSON.stringify(payload)}),
  recordRemittance:(token:string,payload:FinanceActionRequest & {platformReceived:boolean})=>
    requestAdminJson<{state:string}>('/admin/payments/remittances',token,{method:'POST',body:JSON.stringify(payload)}),
  reconcileOrder:(token:string,payload:{receipt:string;orderId:string})=>
    requestAdminJson<{success:boolean}>('/admin/payments/reconcile-order',token,{method:'POST',body:JSON.stringify(payload)}),
};
