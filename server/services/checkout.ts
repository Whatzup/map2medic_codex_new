import {mockMode,assertMockEnabled,assertPaymentScope,reservationTable,confirmMock} from './mockGateway.ts';
import {normalizeBooking,parseSnapshot,sameBooking} from './checkoutDraft.ts';
import {ACTIVE_VISIT_SQL_LIST} from './visitPolicy.ts';
import {prescriptionIds} from './invoice.ts';
import * as payu from './payu.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  executeStmt,
  queryAll,
  queryOne,
  withConnection,
  withTransaction,
  type DbConnection,
} from '../db.ts';
import { CheckoutError, invoice, signed, validateCapture } from './invoice.ts';

export async function quote(conn: DbConnection, items: any[]) {
  if (!Array.isArray(items) || !items.length || items.length > 100)
    throw new CheckoutError(400, 'Invalid cart');
  const ids = items.map((x) => String(x?.serviceId || ''));
  return invoice(
    items,
    await queryAll(
      conn,
      `SELECT id,name,price,is_price_on_request,requires_prescription FROM service_pricing
    WHERE id IN (${ids.map(() => '?').join(',')})`,
      ids,
    ),
  );
}
import {credentials,gateway} from './razorpay.ts';

function sameInvoice(hash: string,bill: ReturnType<typeof invoice>) {
  return hash === bill.hash || hash === bill.legacyHash;
}

function contextHash(body: Record<string, any>) {
  return createHash('sha256').update(JSON.stringify([
    body.familyMemberId || body.family_member_id || null, prescriptionIds(body,false).sort(),
  ])).digest('hex');
}

// Only server-verified captures can be resumed. Revalidate the invoice and
// recipient in the booking transaction, even after a successful preview.
export async function pendingCheckout(uid: string, body: Record<string, any>) {
  return withConnection(async c => {
    const rows = await queryAll(c, `SELECT receipt,gateway_order,amount_paise,invoice_hash,
      context_hash,requested_method FROM checkout_intents WHERE user_id=? AND is_mock=?
      AND payment_id IS NOT NULL AND booking_id IS NULL AND package_id IS NULL AND refunded_paise=0 ORDER BY created_at,receipt`, [uid,mockMode()?1:0]);
    if (!rows.length) return { pending: null, captures: [] };
    const bill = await quote(c,body.items);
    const captures = rows.map(row => ({
      receipt: row.receipt, amount: Number(row.amount_paise),
      orderId: row.gateway_order, method: row.requested_method,
      resumable: Boolean(row.requested_method && row.gateway_order &&
        row.context_hash === contextHash(body) && sameInvoice(row.invoice_hash,bill) &&
        Number(row.amount_paise) === bill.paise && body.amount === bill.paise),
    }));
    const pending = captures.find(item => item.resumable) ?? captures[0];
    return {pending,captures};
  });
}


export async function savedCheckouts(uid:string) {
  return withConnection(async c=>{
    const rows=await queryAll(c,`SELECT i.receipt,i.gateway_order,i.amount_paise,i.payment_id,i.created_at,
      r.state,r.snapshot FROM ${reservationTable()} r JOIN checkout_intents i ON i.receipt=r.receipt
      WHERE r.user_id=? AND i.user_id=? AND i.booking_id IS NULL AND i.refunded_paise=0 ORDER BY i.created_at,i.receipt`,[uid,uid]);
    return {gateway:mockMode()?'mock':process.env.PAYMENT_GATEWAY==='payu'?'payu':'razorpay',drafts:rows.flatMap(row=>{
      const snapshot=parseSnapshot(row.snapshot);
      if(snapshot.version!==3 || !snapshot.booking || snapshot.booking.patientId!==uid) return [];
      const b=snapshot.booking;
      return [{receipt:row.receipt,orderId:row.gateway_order,amount:Number(row.amount_paise),
        state:row.payment_id?'CAPTURED':row.state,createdAt:row.created_at,method:b.paymentMethod,
        patientName:b.patientName, familyMemberId:b.familyMemberId || null,
        address:b.patientAddress,timeSlot:b.timeSlot,assignmentMode:b.assignmentMode,
        selectedProviderId:b.selectedProviderId || null,medicalNotes:b.medicalNotes || '',
        items:b.bookingItems,purpose:snapshot.purpose||'VISIT',bookingDraft:b,canResume:Boolean(row.payment_id)}];
    })};
  });
}

export async function bookingFromSavedCheckout(uid:string,receipt:unknown) {
  if(typeof receipt!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(receipt))
    throw new CheckoutError(400,'Invalid checkout reference');
  return withConnection(async c=>{
    const row=await queryOne(c,`SELECT i.booking_id,i.gateway_order,i.payment_id,i.refunded_paise,i.is_mock,r.snapshot
      FROM checkout_intents i LEFT JOIN ${reservationTable()} r ON r.receipt=i.receipt
      WHERE i.receipt=? AND i.user_id=?`,[receipt,uid]);
    if(!row) throw new CheckoutError(404,'Checkout unavailable');
    assertPaymentScope(row.is_mock);
    if(row.booking_id) return {bookingId:String(row.booking_id),payload:null};
    const snapshot=parseSnapshot(row.snapshot);
    if(Number(row.refunded_paise)>0||!row.payment_id||snapshot.version!==3||snapshot.booking?.patientId!==uid)
      throw new CheckoutError(409,'No verified payment and saved visit to resume');
    if(await queryOne(c,"SELECT reference_id FROM checkout_refunds WHERE receipt=? AND state<>'FAILED' LIMIT 1",[receipt]))
      throw new CheckoutError(409,'This payment is in refund processing');
    const payload={...snapshot.booking,patientId:uid,requestKey:receipt,gatewayOrderId:row.gateway_order};
    if(payload.addressId && !await queryOne(c,'SELECT id FROM user_addresses WHERE id=? AND user_id=?',[payload.addressId,uid]))
      throw new CheckoutError(409,'Saved address is no longer available. Contact support to review your payment.');
    return {bookingId:null,payload};
  });
}

export async function order(uid: string, body: any) {
  if(process.env.PAYMENT_ENABLED==='false')throw new CheckoutError(503,'Online checkout is disabled');
  const useMock=mockMode();if(useMock)assertMockEnabled();
  const usePayu = process.env.PAYMENT_GATEWAY === 'payu';
  const {key}=useMock?{key:''}:usePayu?payu.sandbox():credentials();
  const method = body.method ?? null;
  if (method !== null && !['upi','card','wallet','net_banking'].includes(method))
    throw new CheckoutError(400,'Invalid checkout method');
  const packagePurchase=body.purchaseType==='PACKAGE';
  if(packagePurchase&&(!Array.isArray(body.items)||body.items.length!==1||body.items[0]?.pack!=='pack3'||body.items[0]?.quantity!==3))
    throw new CheckoutError(400,'Select one three-visit service package');
  if (Array.isArray(body.items) && body.items.some((item:any)=>item?.pack==='pack3') && !(packagePurchase&&body.items.length===1&&body.items[0].quantity===3))
    throw new CheckoutError(409,'Multi-visit packages are currently unavailable.');
  const context = contextHash(body);
  const receipt = String(body.receipt || '');
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(receipt))
    throw new CheckoutError(400, 'Invalid checkout reference');
  const bill = await withConnection((c) => quote(c, body.items));
  if (body.amount !== bill.paise) throw new CheckoutError(409, 'Cart price changed. Refresh the cart.');
  const existing = await withTransaction(async (c) => {
    // The user row serializes retries without holding a transaction during a gateway call.
    const owner = await queryOne(c, 'SELECT uid FROM users WHERE uid=? FOR UPDATE', [uid]);
    if (!owner) throw new CheckoutError(403, 'Account unavailable');
    const captured = await queryOne(c, `SELECT receipt FROM checkout_intents WHERE user_id=? AND is_mock=?
      AND booking_id IS NULL AND package_id IS NULL AND payment_id IS NOT NULL AND refunded_paise<amount_paise LIMIT 1 FOR UPDATE`, [uid,useMock?1:0]);
    if (captured) throw new CheckoutError(409,'Payment already received. Reopen checkout to recover your booking.');
    const active = await queryOne(c, `SELECT id FROM bookings WHERE patient_id IN
      (SELECT id FROM patients WHERE user_id=?) AND status IN (${ACTIVE_VISIT_SQL_LIST}) LIMIT 1`, [uid]);
    if (active) throw new CheckoutError(409, 'An active visit already exists');
    const ids = prescriptionIds(body, bill.requiresPrescription);
    if (ids.length || body.familyMemberId) {
      const patient = body.familyMemberId
        ? await queryOne(c, 'SELECT id FROM patients WHERE user_id=? AND id=?', [uid, body.familyMemberId])
        : await queryOne(c, `SELECT id FROM patients WHERE user_id=? ORDER BY is_primary_profile DESC,
            CASE WHEN relationship_to_user='self' THEN 0 ELSE 1 END, created_at LIMIT 1`, [uid]);
      if (!patient) throw new CheckoutError(404, 'Patient unavailable');
      if (ids.length) {
        const files = await queryAll(c, `SELECT id FROM prescriptions WHERE patient_id=? AND booking_id IS NULL
          AND NULLIF(TRIM(file_url),'') IS NOT NULL AND id IN (${ids.map(()=>'?').join(',')})`, [patient.id,...ids]);
        if (files.length !== ids.length) throw new CheckoutError(409, 'Prescription unavailable');
      }
    }
    const booking = normalizeBooking(uid,body.bookingDraft,bill,method,body.familyMemberId || null,ids);
    if(booking){
      const cart=await queryAll(c,'SELECT service_id,quantity,revision FROM cart_items WHERE user_id=?',[uid]);
      booking.cartVersions=cart.filter(item=>bill.lines.some(line=>line.serviceId===item.service_id&&line.quantity===Number(item.quantity)))
        .map(item=>({serviceId:item.service_id,revision:Number(item.revision)}));
    }
    if(booking?.addressId && !await queryOne(c,'SELECT id FROM user_addresses WHERE id=? AND user_id=?',[booking.addressId,uid]))
      throw new CheckoutError(404,'Selected address is unavailable');
    // The user lock covers different receipts too. Reuse a ready order on refresh.
    const reservation = await queryOne(c,
      `SELECT receipt,snapshot FROM ${reservationTable()} WHERE user_id=? FOR UPDATE`,[uid]);
    if (!reservation && await queryOne(c,`SELECT receipt FROM checkout_intents
      WHERE user_id=? AND is_mock=? AND booking_id IS NULL AND payment_id IS NULL AND receipt<>?
      AND (mock_outcome IS NULL OR mock_outcome<>'CANCEL') LIMIT 1`,[uid,useMock?1:0,receipt]))
      throw new CheckoutError(409,'An earlier order needs reconciliation. Contact support before paying.');
    const prior = await queryOne(c, 'SELECT * FROM checkout_intents WHERE receipt=? FOR UPDATE', [
      reservation?.receipt ?? receipt,
    ]);
    if (prior) {
      if(useMock&&prior.mock_outcome==='CANCEL')throw new CheckoutError(409,'Start a new mock checkout after cancellation');
      if (
        prior.user_id !== uid || Number(prior.is_mock)!==(useMock?1:0) ||
        !sameInvoice(prior.invoice_hash,bill) || prior.booking_id ||
        (prior.context_hash && prior.context_hash !== context) ||
        (prior.requested_method && prior.requested_method !== method) ||
        !prior.gateway_order ||
        prior.payment_id
      )
        throw new CheckoutError(409, 'Check the previous payment before retrying.');
      const original=parseSnapshot(reservation?.snapshot).booking;
      if(reservation&&parseSnapshot(reservation.snapshot).purpose==='PACKAGE'!==packagePurchase)throw new CheckoutError(409,'Checkout purpose changed');
      if(original && (!booking || !sameBooking(original,booking)))
        throw new CheckoutError(409,'Your previous checkout has different visit details. Review the saved visit first.');
      return {orderId:prior.gateway_order,receipt:prior.receipt};
    }
    await executeStmt(
      c,
      'INSERT INTO checkout_intents(receipt,user_id,invoice_hash,amount_paise,context_hash,requested_method,is_mock) VALUES(?,?,?,?,?,?,?)',
      [receipt, uid, bill.hash, bill.paise, context, method,useMock?1:0],
    );
    await executeStmt(c,`INSERT INTO ${reservationTable()}(user_id,receipt,snapshot,state)
      VALUES(?,?,?,'CREATING')`,[uid,receipt,JSON.stringify({
        version:3,purpose:packagePurchase?'PACKAGE':'VISIT',booking,lines:bill.lines,amount:bill.paise,method,context,
        familyMemberId:body.familyMemberId ?? null,prescriptionIds:ids,
      })]);
    if(packagePurchase&&!booking)throw new CheckoutError(400,'Package recipient and visit details required');
    if(usePayu||useMock) {
      const orderId=(useMock?'mock_':'pu')+randomBytes(9).toString('hex');
      await executeStmt(c,'UPDATE checkout_intents SET gateway_order=? WHERE receipt=?',[orderId,receipt]);
      await executeStmt(c,`UPDATE ${reservationTable()} SET state='READY' WHERE receipt=?`,[receipt]);
      return {orderId, receipt};
    }
    return null;
  });
  let orderId = existing?.orderId;
  if (!existing) {
    try {
    const result = await gateway('orders', { amount: bill.paise, currency: 'INR', receipt });
    if (
      !/^order_\w+$/.test(result.id) ||
      result.amount !== bill.paise ||
      result.currency !== 'INR' ||
      result.receipt !== receipt
    )
      throw new CheckoutError(502, 'Invalid gateway order');
    orderId = result.id;
    await withTransaction(async c=>{
      await executeStmt(c,'UPDATE checkout_intents SET gateway_order=? WHERE receipt=?',[orderId,receipt]);
      await executeStmt(c,`UPDATE ${reservationTable()} SET state='READY' WHERE receipt=?`,[receipt]);
    });
    } catch {
      await withConnection(c=>executeStmt(c,
        `UPDATE ${reservationTable()} SET state='UNCERTAIN' WHERE receipt=? AND state='CREATING'`,[receipt]));
      throw new CheckoutError(502,'Order outcome uncertain. Do not pay again. Contact support with receipt '+receipt);
    }
  }
  if(useMock!==orderId.startsWith('mock_')||usePayu!==orderId.startsWith('pu')) throw new CheckoutError(409,'Existing order uses a different gateway.');
  return { success:true, key,mock:useMock,purpose:packagePurchase?'PACKAGE':'VISIT', payu:usePayu?payu.hostedFields(orderId,bill.paise):undefined, receipt:existing?.receipt ?? receipt, orderId, amount:bill.paise, currency:'INR' };
}
async function capture(payment: any, uid?: string) {
  if (typeof payment?.order_id !== 'string') throw new CheckoutError(400, 'Missing order');
  return withTransaction(async (c) => {
    const row = await queryOne(c, 'SELECT * FROM checkout_intents WHERE gateway_order=? FOR UPDATE', [
      payment.order_id,
    ]);
    if (!row || (uid && row.user_id !== uid)) throw new CheckoutError(404, 'Unknown order');
    validateCapture(payment, row.gateway_order, Number(row.amount_paise));
    if (row.payment_id && row.payment_id !== payment.id)
      throw new CheckoutError(409, 'Payment conflict');
    if (!row.payment_id)
      await executeStmt(c, 'UPDATE checkout_intents SET payment_id=? WHERE receipt=?', [
        payment.id,
        row.receipt,
      ]);
    await executeStmt(c,`UPDATE ${reservationTable(Number(row.is_mock)===1)} SET state='CAPTURED' WHERE receipt=?`,[row.receipt]);
    return { success: true, orderId: row.gateway_order };
  });
}
export async function verify(uid: string, b: any) {
  const row = await withConnection((c) =>
    queryOne(c, 'SELECT gateway_order,amount_paise,payment_id,is_mock FROM checkout_intents WHERE gateway_order=? AND user_id=?', [
      String(b.orderId),
      uid,
    ]),
  );
  if(Number(row?.is_mock))return confirmMock(uid,b);
  if(mockMode()&&!row)throw new CheckoutError(404,'Mock checkout unavailable');
  if(mockMode())throw new CheckoutError(409,'Sandbox payments remain paused while mock testing is active.');
  if(row?.gateway_order.startsWith('pu')){
    if(row.payment_id) return {success:true,orderId:row.gateway_order};
    return capture(await payu.verifiedPayment(row.gateway_order,Number(row.amount_paise)),uid);
  }
  const {secret}=credentials();
  if (
    !row ||
    !/^pay_\w+$/.test(b.paymentId) ||
    !signed(row.gateway_order + '|' + b.paymentId, String(b.signature), secret)
  )
    throw new CheckoutError(400, 'Payment signature rejected');
  const p = await gateway('payments/' + encodeURIComponent(b.paymentId));
  if (p.id !== b.paymentId || p.order_id !== row.gateway_order)
    throw new CheckoutError(409, 'Payment mismatch');
  return capture(p, uid);
}
export async function webhook(bytes: Buffer, sig: string) {
  credentials();
  if (!Buffer.isBuffer(bytes) || !signed(bytes, sig, process.env.RAZORPAY_WEBHOOK_SECRET))
    throw new CheckoutError(400, 'Webhook signature rejected');
  let event;
  try {
    event = JSON.parse(bytes.toString());
  } catch {
    throw new CheckoutError(400, 'Invalid event');
  }
  if (event.event !== 'payment.captured') return { ignored: true };
  if(!/^order_\w+$/.test(event.payload?.payment?.entity?.order_id))
    throw new CheckoutError(400,'Unexpected gateway order');
  return capture(event.payload?.payment?.entity);
}
export async function bindPayment(
  c: DbConnection,
  uid: string,
  booking: string,
  orderId: string,
  bill: ReturnType<typeof invoice>,
  method: string,
  payload: Record<string, any>,
) {
  const row = await queryOne(
    c,
    'SELECT * FROM checkout_intents WHERE gateway_order=? AND user_id=? FOR UPDATE',
    [orderId, uid],
  );
  if (
    !row?.payment_id || row.package_id || Number(row.refunded_paise)>0 ||
    row.booking_id ||
    (row.context_hash && row.context_hash !== contextHash(payload)) ||
    (row.requested_method && row.requested_method !== method) ||
    !sameInvoice(row.invoice_hash,bill) ||
    Number(row.amount_paise) !== bill.paise
  )
    throw new CheckoutError(409, 'No matching unused capture');
  if(await queryOne(c,"SELECT reference_id FROM checkout_refunds WHERE receipt=? AND state<>'FAILED' LIMIT 1 FOR UPDATE",[row.receipt]))
    throw new CheckoutError(409,'Payment is reserved for refund');
  assertPaymentScope(row.is_mock);
  const reservation=await queryOne(c,`SELECT snapshot FROM ${reservationTable()} WHERE receipt=? FOR UPDATE`,[row.receipt]);
  const snapshot=parseSnapshot(reservation?.snapshot);
  if(snapshot.purpose==='PACKAGE')throw new CheckoutError(409,'Finalize the care package before redeeming a visit');
  if(snapshot.booking){
    const current=normalizeBooking(uid,payload,bill,method,payload.familyMemberId||null,prescriptionIds(payload,false));
    if(!current || !sameBooking(snapshot.booking,current))
      throw new CheckoutError(409,'Confirm the original saved visit before using this payment.');
  }
  await executeStmt(c, 'UPDATE checkout_intents SET booking_id=? WHERE receipt=?', [
    booking,
    row.receipt,
  ]);
  await executeStmt(
    c,
    `INSERT INTO payment_transactions
    (id,booking_id,user_id,gateway_name,gateway_order_id,gateway_payment_id,payment_method,amount_inr,status)
    VALUES(?,?,?,?,?,?,?,?,'captured')`,
    [
      randomUUID(),
      booking,
      uid,
      Number(row.is_mock)?'mock':orderId.startsWith('pu')?'payu':'razorpay',
      orderId,
      row.payment_id,
      method === 'net_banking' ? 'netbanking' : method,
      bill.total,
    ],
  );
  await executeStmt(c,`DELETE FROM ${reservationTable()} WHERE receipt=?`,[row.receipt]);
  await executeStmt(c, "UPDATE bookings SET payment_status='paid' WHERE id=?", [booking]);
}
