import {overrideBookingStatusAdmin} from '../server/services/adminService.ts';
import {providerCancelBooking,cancelBookingInDb} from '../server/services/bookingService.ts';
import {once} from 'node:events';
import express from 'express';
import adminRouter from '../server/routes/admin.ts';
import bookingsRouter from '../server/routes/bookings.ts';
import {createAdminAccessToken} from '../server/services/adminAuth.ts';
import {getAppConfig,deletePrescription,LinkedPrescriptionError} from '../server/services/catalogService.ts';
import {getOrCreateTeleconsultSession,getTeleconsultSessionByBooking,startTeleconsultSession,completeTeleconsultSession} from '../server/services/teleconsultService.ts';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { MYSQL_CONFIG } from '../server/config.ts';
import { withConnection, executeStmt, queryOne, closePool } from '../server/db.ts';
import { verifyOtpRecord } from '../server/services/authService.ts';
import {
  addCartItem,
  getCart,
  updateCartItemQuantity,
  removeCartItem,
  createPrescription,
  getPrescriptions,
} from '../server/services/catalogService.ts';
import {
  completeBookingByPatient,
  completeBookingByProvider,
  createBooking,
  getVisibleBooking,
} from '../server/services/bookingService.ts';
import { signUserToken } from '../server/utils/authHelpers.ts';
import { sessionActor } from '../server/middleware/rbac.ts';
import {savedCheckouts,bookingFromSavedCheckout, webhook, order, pendingCheckout, verify as verifyGateway } from '../server/services/checkout.ts';
import { createHmac } from 'node:crypto';
if (
  (MYSQL_CONFIG.database !== 'm2m_ci' && !(MYSQL_CONFIG.port === 3307 && /^m2mtest[a-f0-9]{16}$/.test(MYSQL_CONFIG.database) && MYSQL_CONFIG.user === MYSQL_CONFIG.database)) ||
  MYSQL_CONFIG.host !== '127.0.0.1' ||
  process.env.MIGRATION_ENV !== 'test'
)
  throw Error('Requires a fresh isolated local m2m_ci database');
try {
  await withConnection(async (c) => {
    await executeStmt(c, "INSERT INTO users(uid,name) VALUES ('ua','Fixture A'),('ub','Fixture B')");
    await executeStmt(
      c,
      "INSERT INTO patients(id,user_id,patient_full_name) VALUES ('pa','ua','A'),('pb','ub','B')",
    );
    await executeStmt(
      c,
      "INSERT INTO service_categories(id,category_code,sub_category_name) VALUES (1,'fixture','fixture')",
    );
    await executeStmt(
      c,
      "INSERT INTO service_pricing(id,category_id,name,price,base_amount_label,duration,service_type,description) VALUES ('s',1,'Fixture',100,'test','30','fixture','fixture')",
    );
    await executeStmt(
      c,
      "INSERT INTO auth_otps(id,identifier,channel,otp_hash,expires_at) VALUES('otp','fixture@example.org','email',?,DATE_ADD(NOW(),INTERVAL 3 MINUTE))",
      [bcrypt.hashSync('654321', 4)],
    );
  });
  const cart = await addCartItem({ userId: 'ua', serviceId: 's', quantity: 1 });
  assert.equal((await getCart('ub')).length, 0);
  await updateCartItemQuantity(cart.id, { userId: 'ua', quantity: 2 });
  assert.equal((await getCart('ua'))[0].quantity, 2);
  await removeCartItem(cart.id, 'ua');
  assert.equal((await getCart('ua')).length, 0);
  await createPrescription({ patientId: 'ua', medicationName: 'Fixture only' });
  assert.equal((await getPrescriptions('ua')).length, 1);
  assert.equal((await getPrescriptions('ub')).length, 0);
  const verify = () => verifyOtpRecord('fixture@example.org', '654321', 'email');
  assert.equal((await Promise.all([verify(), verify()])).filter((x) => x.ok).length, 1);
  const token = signUserToken({ role: 'patient', uid: 'ua' });
  assert.equal((await sessionActor(token)).uid, 'ua');
  await withConnection((c) =>
    executeStmt(c, 'INSERT INTO revoked_sessions(digest) VALUES(UNHEX(SHA2(?,256)))', [token]),
  );
  assert.equal(await sessionActor(token), null);
  const payload = {
    patientId: 'ua',
    patientAddress: 'Test',
    requestKey: 'once',
    bookingItems: [{ serviceId: 's', quantity: 1 }],
    paymentMethod: 'cash',
    paymentStatus: 'paid',
    totalAmount: 130,
  };
  const [a, b] = await Promise.all([createBooking(payload), createBooking(payload)]);
  assert.equal(a.id, b.id);
  assert.equal(await getVisibleBooking(a.id, { uid: 'ub', role: 'patient' }), null);
  await withConnection(async (c) => {
    const row = await queryOne(c, 'SELECT COUNT(*) AS n, MIN(payment_status) AS state FROM bookings');
    assert.equal(Number(row.n), 1);
    assert.equal(row.state, 'pending');
    assert.equal(Number((await queryOne(c, 'SELECT COUNT(*) AS n FROM booking_items')).n), 1);
    await executeStmt(
      c,
      "INSERT INTO checkout_intents(receipt,user_id,invoice_hash,amount_paise,gateway_order) VALUES('fixture','ua','fake',13000,'order_abc')",
    );
  });
  await withConnection((c) =>
    executeStmt(c, "UPDATE bookings SET status='in_progress' WHERE id=?", [a.id]),
  );
  await withConnection(async c => {
    await executeStmt(c, "INSERT INTO users(uid,name,role,admin_role) VALUES ('staff','Test Admin','admin','super_admin'),('doctor','Test Doctor','provider',NULL)");
    await executeStmt(c, "INSERT INTO providers(id,user_id,title,verification_status,license_expires_at) VALUES ('doc','doctor','Doctor','approved',DATE_ADD(CURRENT_DATE,INTERVAL 1 DAY))");
    await executeStmt(c, "INSERT INTO app_config(config_key,config_value) VALUES ('privateFixture','hidden'),('maintenanceMode','true')");
    await executeStmt(c, "UPDATE prescriptions SET booking_id=? WHERE patient_id='pa'",[a.id]);
    await executeStmt(c, "INSERT INTO auth_otps(id,identifier,channel,otp_hash,expires_at) VALUES('expired','old@example.org','email',?,DATE_SUB(NOW(),INTERVAL 1 MINUTE))", [bcrypt.hashSync('654321',4)]);
  });
  assert.equal((await verifyOtpRecord('old@example.org','654321','email')).ok,false);
  const rx = await withConnection(c => queryOne(c,"SELECT id FROM prescriptions WHERE patient_id='pa'"));
  await assert.rejects(deletePrescription(rx.id,'ua'), LinkedPrescriptionError);
  assert.deepEqual(await getAppConfig(), {maintenanceMode:true});
  const adminToken = createAdminAccessToken({uid:'staff',admin_role:'super_admin'});
  const app = express();
  app.use('/api/admin',adminRouter);
  const http = app.listen(0,'127.0.0.1');
  await once(http,'listening');
  try {
    const adminRequest = path => fetch('http://127.0.0.1:'+http.address().port+'/api/admin/auth/'+path,
      {method:path==='logout'?'POST':'GET', headers:{Authorization:'Bearer '+adminToken}});
    assert.equal((await adminRequest('me')).status,200);
    const base='http://127.0.0.1:'+http.address().port+'/api/admin/payments/';
    const headers={Authorization:'Bearer '+adminToken};
    for(const name of ['refunds','remittances','reconcile-order']){
      assert.equal((await fetch(base+name,{method:'POST'})).status,401);
      assert.equal((await fetch(base+name,{method:'POST',headers})).status,400);
    }
    assert.equal((await fetch(base+'reconciliation',{headers})).status,200);
    assert.equal((await fetch(base+'actions')).status,401);
    assert.equal((await fetch(base+'actions',{headers})).status,200);
    assert.equal((await fetch(base+'actions?after=bad%20cursor',{headers})).status,400);
    await withConnection(c=>executeStmt(c,"UPDATE users SET admin_role='clinical_verifier' WHERE uid='staff'"));
    assert.equal((await fetch(base+'actions',{headers})).status,403);
    assert.equal((await fetch(base+'reconciliation',{headers})).status,403);
    assert.equal((await fetch(base+'refunds',{method:'POST',headers})).status,403);
    await withConnection(c=>executeStmt(c,"UPDATE users SET admin_role='super_admin' WHERE uid='staff'"));
    const opsURL='http://127.0.0.1:'+http.address().port+'/api/admin/operations';
    assert.equal((await fetch(opsURL)).status,401);
    const metrics=await fetch(opsURL,{headers:{Authorization:'Bearer '+adminToken}});
    assert.equal(metrics.status,200);
    assert.equal(Number((await metrics.json()).counts.openAlerts),0);
    assert.equal((await adminRequest('logout')).status,200);
    assert.equal((await adminRequest('me')).status,401);
    assert.equal((await fetch(opsURL,{headers:{Authorization:'Bearer '+adminToken}})).status,401);
  } finally { http.close(); }
  process.env.TELECONSULT_DOCTOR_ID='doc';
  const patient = {uid:'ua',role:'patient'};
  assert.equal(await getTeleconsultSessionByBooking(a.id),null);
  await assert.rejects(getOrCreateTeleconsultSession(a.id,{uid:'ub',role:'patient'}), {statusCode:404});
  const consults = await Promise.all([1,2].map(()=>getOrCreateTeleconsultSession(a.id,patient)));
  const id = consults[0].id;
  assert.equal(id,consults[1].id);
  await assert.rejects(completeTeleconsultSession(id,'doc'),{statusCode:409});
  await assert.rejects(startTeleconsultSession(id,'other'),{statusCode:404});
  await startTeleconsultSession(id,'doc');
  const finish = () => completeTeleconsultSession(id,'doc','fixture directive','fixture notes');
  await Promise.all([finish(),finish()]);
  assert.equal((await getTeleconsultSessionByBooking(a.id)).prescription_notes,'fixture notes');
  await assert.rejects(completeTeleconsultSession(id,'doc','different'),{statusCode:409});
  await assert.rejects(startTeleconsultSession(id,'doc'),{statusCode:409});
  const visit = await withConnection(c=>queryOne(c,'SELECT status,is_completed_by_provider FROM bookings WHERE id=?',[a.id]));
  assert.equal(visit.status,'in_progress');
  assert.equal(Number(visit.is_completed_by_provider),0);
  console.log('Admin logout, config, prescription locking, expiry and concurrent teleconsultations passed');
  await assert.rejects(completeBookingByPatient(a.id),{statusCode:409});
  await completeBookingByProvider(a.id);
  const completed = await completeBookingByPatient(a.id);
  assert.equal(completed.status, 'completed');
  await assert.rejects(completeBookingByProvider('absent'), { statusCode: 404 });
  Object.assign(process.env, {
    RAZORPAY_KEY_ID: 'rzp_test_demo',
    RAZORPAY_KEY_SECRET: 'fixture',
    RAZORPAY_WEBHOOK_SECRET: 'fixture',
  });
  const bytes = Buffer.from(
    JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test',
            order_id: 'order_abc',
            amount: 13000,
            currency: 'INR',
            captured: true,
            status: 'captured',
          },
        },
      },
    }),
  );
  const sig = createHmac('sha256', 'fixture').update(bytes).digest('hex');
  await Promise.all([webhook(bytes, sig), webhook(bytes, sig)]);
  assert.equal(
    (
      await withConnection((c) =>
        queryOne(c, "SELECT payment_id FROM checkout_intents WHERE receipt='fixture'"),
      )
    ).payment_id,
    'pay_test',
  );
  await withConnection(c=>executeStmt(c,"DELETE FROM checkout_intents WHERE receipt='fixture'"));
  const actor = {uid:'doctor',role:'provider',providerId:'doc'};
  const admin = {uid:'staff',adminRole:'super_admin',permissions:new Set(),ipAddress:'127.0.0.1',userAgent:'fixture'};
  const override = (bookingId,newStatus) => overrideBookingStatusAdmin({admin,bookingId,newStatus,reason:'fixture'});
  await assert.rejects(override(a.id,'requested'),{statusCode:409});
  const second = await createBooking({...payload, requestKey:'release'});
  await withConnection(c=>executeStmt(c,"UPDATE bookings SET status='accepted',provider_id='doc',payment_status='paid' WHERE id=?",[second.id]));
  await assert.rejects(providerCancelBooking(second.id,{...actor,uid:'other'},'test'),{statusCode:404});
  const withdrawals = await Promise.allSettled([1,2].map(()=>providerCancelBooking(second.id,actor,'fixture')));
  if (withdrawals.every(r=>r.status==='rejected')) throw withdrawals[0].reason;
  assert.equal(withdrawals.filter(r=>r.status==='fulfilled').length,1);
  await override(second.id,'cancelled');
  const cancelled = await withConnection(c=>queryOne(c,'SELECT status,payment_status FROM bookings WHERE id=?',[second.id]));
  assert.equal(cancelled.status,'cancelled');
  assert.equal(cancelled.payment_status,'refund_pending');
  const third = await createBooking({...payload,requestKey:'patient-cancel'});
  assert.equal((await cancelBookingInDb(third.id,'ub')).httpStatus,404);
  assert.equal((await cancelBookingInDb(third.id,'ua','fixture')).success,true);
  const fourth = await createBooking({...payload,requestKey:'already-started'});
  await withConnection(c=>executeStmt(c,"UPDATE bookings SET status='in_progress',provider_id='doc' WHERE id=?",[fourth.id]));
  await assert.rejects(providerCancelBooking(fourth.id,actor,'late'),{statusCode:409});
  const {requestBookingAddon,respondToBookingAddon,triggerLoneWorkerSos,escalateVisitToDoctor}=await import('../server/services/visitSafetyService.ts');
  const {deliverNextSafety,acknowledgeSafety,resolveSafety}=await import('../server/services/notificationService.ts');
  const {respondToVisitOfferInDb}=await import('../server/services/dispatchService.ts');
  const {getProviderEarningsSummary,postVisitSettlementLedgerInConn}=await import('../server/services/providerEarningsService.ts');
  const {withTransaction}=await import('../server/db.ts');
  const run=(sql,args=[])=>withConnection(c=>executeStmt(c,sql,args));
  const read=(sql,args=[])=>withConnection(c=>queryOne(c,sql,args));
  assert.equal((await respondToVisitOfferInDb(null,fourth.id,'ACCEPT','doc')).success,false);
  const sos=await triggerLoneWorkerSos(fourth.id,'doctor','provider',{note:'fixture'});
  await escalateVisitToDoctor(fourth.id,'doctor','provider',{reason:'fixture',note:'fixture'});
  assert.equal(Number((await read('SELECT COUNT(*) n FROM visit_escalations')).n),2);
  await run("UPDATE users SET account_status='suspended' WHERE uid='staff'");
  await deliverNextSafety();
  assert.equal(Number((await read('SELECT COUNT(*) n FROM safety_delivery WHERE notified_at IS NULL')).n),2);
  await run("UPDATE users SET account_status='active' WHERE uid='staff'");
  await run('UPDATE safety_delivery SET next_attempt_at=NOW()');
  await Promise.all([deliverNextSafety(),deliverNextSafety()]);
  await deliverNextSafety();
  assert.equal(Number((await read("SELECT COUNT(*) n FROM notifications WHERE type IN ('doctor_escalation','lone_worker_sos')")).n),2);
  await run('UPDATE safety_delivery SET next_attempt_at=NOW() WHERE escalation_id=?',[sos.escalation.id]);
  assert.equal((await deliverNextSafety()).delivered,true);
  assert.equal(Number((await read("SELECT COUNT(*) n FROM notifications WHERE type='lone_worker_sos'")).n),2);
  await assert.rejects(resolveSafety(sos.escalation.id,'staff',true),{statusCode:409});
  await acknowledgeSafety(sos.escalation.id,'staff');
  assert.equal((await read('SELECT status FROM visit_escalations WHERE id=?',[sos.escalation.id])).status,'ACKNOWLEDGED');
  await assert.rejects(resolveSafety(sos.escalation.id,'other',false),{statusCode:403});
  await Promise.all([resolveSafety(sos.escalation.id,'staff',false),resolveSafety(sos.escalation.id,'staff',false)]);
  assert.equal(Number((await read('SELECT COUNT(*) n FROM safety_history WHERE escalation_id=?',[sos.escalation.id])).n),2);
  const {changeSafety,setDuty}=await import('../server/services/safetyOperations.ts');
  await assert.rejects(changeSafety(sos.escalation.id,{uid:'other',adminRole:'staff'},{action:'REOPEN',note:'Fixture'}),{statusCode:403});
  await changeSafety(sos.escalation.id,admin,{action:'REOPEN',note:'Response needs follow-up'});
  await changeSafety(sos.escalation.id,admin,{action:'REASSIGN',uid:'staff',note:'Duty handover'});
  await acknowledgeSafety(sos.escalation.id,'staff');
  await resolveSafety(sos.escalation.id,'staff',false,'Response completed');
  assert.equal((await read("SELECT note FROM safety_history WHERE escalation_id=? AND action='RESOLVED' ORDER BY id DESC LIMIT 1",[sos.escalation.id])).note,'Response completed');
  await setDuty(admin,{uid:'staff',hours:8,priority:1});
  const addon=()=>requestBookingAddon(fourth.id,'doctor','provider',{serviceId:'s',quantity:1});
  await run("INSERT INTO clinical_skills(id,skill_name) VALUES('skill','Fixture skill')");
  await run("INSERT INTO service_required_skills(service_id,skill_id,minimum_proficiency) VALUES('s','skill','experienced')");
  await run("INSERT INTO provider_skills(provider_id,skill_id,proficiency_level,is_verified) VALUES('doc','skill','experienced',0)");
  await assert.rejects(addon(),{statusCode:409});
  await run("UPDATE provider_skills SET is_verified=1 WHERE provider_id='doc'");
  await run("UPDATE service_pricing SET requires_prescription=1 WHERE id='s'");
  await assert.rejects(addon(),{statusCode:409});
  await run("UPDATE service_pricing SET requires_prescription=0 WHERE id='s'");
  const one=await addon();
  const approve=id=>respondToBookingAddon(fourth.id,id,'ua','patient','APPROVED');
  await approve(one.addon.id);
  const late=await addon();
  await assert.rejects(override(fourth.id,'completed'),{statusCode:409});
  await run("UPDATE bookings SET status='arrived' WHERE id=?",[fourth.id]);
  const {verifyOtpAndStartService:startFourth}=await import('../server/services/bookingService.ts');
  const fourthOtp=(await read('SELECT start_service_otp FROM bookings WHERE id=?',[fourth.id])).start_service_otp;
  assert.equal((await startFourth(fourth.id,fourthOtp,'doc')).success,true);
  await completeBookingByProvider(fourth.id);await completeBookingByPatient(fourth.id);
  await assert.rejects(approve(late.addon.id),{statusCode:409});
  const settle=()=>withTransaction(c=>postVisitSettlementLedgerInConn(c,fourth.id));
  await settle();
  assert.equal(Number((await read('SELECT final_total_amount FROM bookings WHERE id=?',[fourth.id])).final_total_amount),230);
  const balance=async()=> (await getProviderEarningsSummary('doc')).availableBalance;
  assert.equal(await balance(),0);
  await run("UPDATE bookings SET payment_status='paid' WHERE id=?",[fourth.id]);
  await run("INSERT INTO payment_transactions(id,booking_id,user_id,amount_inr,status) VALUES('first',?,'ua',130,'captured')",[fourth.id]);
  await settle();
  assert.equal(await balance(),0);
  const {remit,refund}=await import('../server/services/finance.ts');
  const remittance={bookingId:fourth.id,reference:'cash-test-1',amountPaise:10000,reason:'fixture',platformReceived:true};
  await assert.rejects(remit({...remittance,amountPaise:9000},admin),{statusCode:409});
  await Promise.all([remit(remittance,admin),remit(remittance,admin)]);
  await settle();
  assert.equal(await balance(),195.5);
  await run("UPDATE bookings SET payment_status='refund_pending' WHERE id=?",[fourth.id]);
  assert.equal(await balance(),0);
  console.log('Emergency queue retry, acknowledgement, skills, frozen billing and payout eligibility passed');

  const flags = await withConnection(c=>queryOne(c,'SELECT is_completed_by_provider,is_completed_by_patient FROM bookings WHERE id=?',[fourth.id]));
  assert.equal(Number(flags.is_completed_by_provider)+Number(flags.is_completed_by_patient),2);
  console.log('Cancellation ownership, concurrent provider withdrawal, refund status and admin overrides passed');
  await run("UPDATE providers SET is_available=1,is_dispatch_eligible=1,pause_new_requests=0 WHERE id='doc'");
  const nextVisit=await createBooking({...payload,requestKey:'offers'});
  assert.ok(nextVisit.id);
  const offer=await read("SELECT id FROM visit_dispatch_attempts WHERE visit_id=? AND provider_id='doc' AND outcome='pending'",[nextVisit.id]);
  assert.ok(offer,'expected matching offer');
  const answer=()=>respondToVisitOfferInDb(offer.id,nextVisit.id,'ACCEPT','doc');
  await run("UPDATE provider_skills SET is_verified=0 WHERE provider_id='doc'");
  assert.equal((await answer()).success,false);
  await run("UPDATE provider_skills SET is_verified=1 WHERE provider_id='doc'");
  assert.equal((await answer()).success,true);
  assert.equal((await answer()).success,false);
  await cancelBookingInDb(nextVisit.id,'ua','fixture');
  const stale=await createBooking({...payload,requestKey:'stale-offer'});
  await run("UPDATE visit_dispatch_attempts SET outcome='timed_out',expires_at=NOW() WHERE visit_id=?",[stale.id]);
  await run("UPDATE booking_requests SET expires_at=NOW() WHERE booking_id=?",[stale.id]);
  await run("UPDATE providers SET is_available=0 WHERE id='doc'");
  await run("UPDATE bookings SET created_at=DATE_SUB(NOW(),INTERVAL 2 MINUTE),status='requested',provider_id=NULL WHERE id=?",[stale.id]);
  const {processExpiredDispatches}=await import('../server/services/dispatchService.ts');
  await processExpiredDispatches(0);
  assert.equal((await read('SELECT status FROM bookings WHERE id=?',[stale.id])).status,'no_provider_available');
  const draft = {receipt:crypto.randomUUID(), items:payload.bookingItems, amount:13000, method:'upi'};
  const savedFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (_,opts) => {
      calls++;
      return Response.json({id:'order_recover',amount:13000,currency:'INR',receipt:JSON.parse(opts.body).receipt});
    };
    const first=order('ub',draft);
    const other=order('ub',{...draft,receipt:crypto.randomUUID()});
    const results=await Promise.allSettled([first,other]);
    assert.ok(results.some(r=>r.status==='fulfilled'));
    for(const result of results) if(result.status==='rejected') assert.equal(result.reason.status,409);
    const retry=await order('ub',draft);
    draft.receipt=retry.receipt;
    assert.equal(calls,1);
    assert.equal((await order('ub',{...draft,receipt:crypto.randomUUID()})).receipt,retry.receipt);
    assert.equal((await pendingCheckout('ub',draft)).pending,null);
    const event = Buffer.from(bytes.toString().replace('order_abc','order_recover').replace('pay_test','pay_recover'));
    await webhook(event,createHmac('sha256','fixture').update(event).digest('hex'));
    const recovered = (await pendingCheckout('ub',draft)).pending;
    assert.equal(recovered.resumable,true);
    assert.equal(recovered.receipt,draft.receipt);
    assert.notEqual((await pendingCheckout('ua',draft)).pending?.receipt,draft.receipt);
    for(const changes of [{familyMemberId:'pb'},{prescriptionIds:['other']},{amount:1},
      {items:[{serviceId:'s',quantity:2}]}])
      assert.equal((await pendingCheckout('ub',{...draft,...changes})).pending.resumable,false);
    await assert.rejects(order('ub',{...draft,receipt:crypto.randomUUID()}),{status:409});
    assert.equal(calls,1);
    await assert.rejects(createBooking({...payload,patientId:'ub',requestKey:'cash-bypass'}),{statusCode:409});
    const resume = {...payload,patientId:'ub',requestKey:recovered.receipt,
      gatewayOrderId:recovered.orderId,paymentMethod:recovered.method};
    await assert.rejects(createBooking({...resume,familyMemberId:'pb'}),{status:409});
    await run("DELETE FROM cart_items WHERE user_id='ub'");
    await run("INSERT INTO cart_items(id,user_id,service_id,quantity) VALUES('test-recovery','ub','s',1)");
    resume.cartVersions=[{serviceId:'s',revision:1}];
    // An edit that returns to the same quantity must keep the newer cart line.
    await run("UPDATE cart_items SET revision=2 WHERE user_id='ub' AND service_id='s'");
    const paid = await createBooking(resume);
    assert.equal(Number((await read("SELECT COUNT(*) n FROM cart_items WHERE user_id='ub'")).n),1);
    assert.equal((await createBooking(resume)).id,paid.id);
    assert.equal((await pendingCheckout('ub',draft)).pending,null);
    assert.equal((await read('SELECT payment_status FROM bookings WHERE id=?',[paid.id])).payment_status,'paid');
    await run("UPDATE bookings SET status='cancelled', payment_status='refund_pending' WHERE id=?",[paid.id]);
    const action={bookingId:paid.id,reference:'refund-test-1',amountPaise:3000,reason:'fixture'};
    let submissions=0;
    globalThis.fetch=async(url,opts)=>{
      submissions++;
      const data=JSON.parse(opts.body);
      return Response.json({...data,id:'rfnd_'+submissions,payment_id:'pay_recover',currency:'INR',status:'processed'});
    };
    await Promise.all([refund(action,admin),refund(action,admin)]);
    assert.equal(submissions,1);
    await assert.rejects(refund({...action,reference:'refund-test-2',amountPaise:10001},admin),{statusCode:409});
    await refund({...action,reference:'refund-test-2',amountPaise:10000},admin);
    assert.equal((await read('SELECT payment_status FROM bookings WHERE id=?',[paid.id])).payment_status,'refunded');
    console.log('Remittance, partial refund, replay and over-refund protection passed');
    await run("INSERT INTO users(uid,name) VALUES ('uc','Fixture C'),('ud','Fixture D')");
    globalThis.fetch=async()=>{throw new Error('Simulated gateway timeout')};
    const lost={...draft,receipt:crypto.randomUUID()};
    await assert.rejects(order('uc',lost),{status:502});
    assert.equal((await read("SELECT state FROM checkout_reservations WHERE user_id='uc'")).state,'UNCERTAIN');
    await assert.rejects(order('uc',{...lost,receipt:crypto.randomUUID()}),{status:409});
    Object.assign(process.env,{PAYMENT_GATEWAY:'payu',PAYMENT_MODE:'sandbox',PAYU_MERCHANT_KEY:'fixture',
      PAYU_MERCHANT_SALT:'fixture-secret',PAYU_RETURN_URL:'https://fixture.test/return'});
    const hosted=await order('ud',{...draft,receipt:crypto.randomUUID()});
    assert.equal(hosted.payu.amount,'130.00');
    assert.equal(hosted.payu.hash.length,128);
    assert.ok(!JSON.stringify(hosted).includes('fixture-secret'));
    const previousPause=process.env.PAYU_SANDBOX_PAUSED;
    let pausedPayuRequests=0;
    process.env.PAYU_SANDBOX_PAUSED='1';
    try{
      globalThis.fetch=async(url)=>{if(String(url).includes('test.payu.in'))pausedPayuRequests++;return Response.json({items:[]});};
      const before=Number((await read('SELECT COUNT(*) n FROM checkout_intents')).n);
      await assert.rejects(order('ud',{...draft,receipt:crypto.randomUUID()}),{code:'PAYU_PAUSED'});
      await assert.rejects(verifyGateway('ud',hosted),{code:'PAYU_PAUSED'});
      const {reconcilePayments}=await import('../server/services/paymentReconciliation.ts');
      await reconcilePayments();
      const held=await read('SELECT payment_id,reconciliation_code FROM checkout_intents WHERE receipt=?',[hosted.receipt]);
      assert.equal(held.payment_id,null);assert.equal(held.reconciliation_code,'PAUSED');
      assert.equal(Number((await read('SELECT COUNT(*) n FROM checkout_intents')).n),before);
      assert.equal((await read('SELECT state FROM checkout_reservations WHERE receipt=?',[hosted.receipt])).state,'READY');
      const pauseApi=express();pauseApi.use(express.json());pauseApi.use(bookingsRouter);
      const pauseServer=pauseApi.listen(0,'127.0.0.1');await once(pauseServer,'listening');
      try{
        const response=await savedFetch('http://127.0.0.1:'+pauseServer.address().port+'/api/payments/verify',{
          method:'POST',headers:{Authorization:'Bearer '+signUserToken({uid:'ud',role:'patient'}),'Content-Type':'application/json'},
          body:JSON.stringify({orderId:hosted.orderId})});
        assert.equal(response.status,503);assert.equal((await response.json()).code,'PAYU_PAUSED');
      }finally{await new Promise(resolve=>pauseServer.close(resolve));}
      assert.equal(pausedPayuRequests,0);
      console.log('PayU pause blocks external requests and preserves existing checkout state');
    }finally{if(previousPause===undefined)delete process.env.PAYU_SANDBOX_PAUSED;else process.env.PAYU_SANDBOX_PAUSED=previousPause;}
    let amount='1.00';
    globalThis.fetch=async(url,init)=>{
      assert.equal(url,'https://test.payu.in/merchant/postservice?form=2');
      assert.equal(init.body.get('var1'),hosted.orderId);
      return Response.json({status:1,transaction_details:{[hosted.orderId]:{
        txnid:hosted.orderId,mihpayid:'12345',unmappedstatus:'captured',status:'success',amt:amount
      }}});
    };
    await assert.rejects(verifyGateway('ud',hosted),{status:409});
    amount='130.00';
    assert.equal((await verifyGateway('ud',hosted)).success,true);
    assert.equal((await pendingCheckout('ud',draft)).pending.resumable,true);
    delete process.env.PAYMENT_GATEWAY;
    await run("INSERT INTO users(uid,name) VALUES ('ue','Saved Draft Owner')");
    await run("INSERT INTO user_addresses(id,user_id,full_address) VALUES('saved-address','ue','Original address')");
    const savedBooking={patientName:'Original recipient',patientAddress:'Original address',addressId:'saved-address',
      patientLat:28.5,patientLng:77.1,timeSlot:'Immediate (15-30 Mins)',assignmentMode:'AUTO',
      medicalNotes:'Original instructions',prescriptionIds:[]};
    const savedOrder={...draft,receipt:crypto.randomUUID(),bookingDraft:savedBooking};
    globalThis.fetch=async()=>Response.json({id:'order_saved',amount:13000,currency:'INR',receipt:savedOrder.receipt});
    await order('ue',savedOrder);
    const listing=await savedCheckouts('ue');
    assert.equal(listing.drafts[0].address,'Original address');
    assert.equal(listing.drafts[0].canResume,false);
    assert.equal((await savedCheckouts('ub')).drafts.length,0);
    await assert.rejects(order('ue',{...savedOrder,bookingDraft:{...savedBooking,patientAddress:'Changed'}}),{status:409});
    await assert.rejects(bookingFromSavedCheckout('ub',savedOrder.receipt),{status:404});
    await assert.rejects(bookingFromSavedCheckout('ue',savedOrder.receipt),{status:409});
    const savedEvent=Buffer.from(bytes.toString().replace('order_abc','order_saved').replace('pay_test','pay_saved'));
    await webhook(savedEvent,createHmac('sha256','fixture').update(savedEvent).digest('hex'));
    assert.equal((await savedCheckouts('ue')).drafts[0].canResume,true);
    const savedAPI=express();savedAPI.use(express.json());savedAPI.use(bookingsRouter);
    const savedServer=savedAPI.listen(0,'127.0.0.1');await once(savedServer,'listening');
    const savedURL='http://127.0.0.1:'+savedServer.address().port;
    try {
      const headers={Authorization:'Bearer '+signUserToken({uid:'ue',role:'patient'})};
      assert.equal((await savedFetch(savedURL+'/api/checkout/drafts')).status,401);
      const response=await savedFetch(savedURL+'/api/v1/checkout/drafts',{headers});
      assert.equal(response.status,200);
      assert.match(response.headers.get('cache-control'),/no-store/);
      assert.equal((await response.json()).drafts[0].address,'Original address');
      const otherHeaders={Authorization:'Bearer '+signUserToken({uid:'ub',role:'patient'}),'Content-Type':'application/json'};
      assert.equal((await savedFetch(savedURL+'/api/checkout/resume',{method:'POST',headers:otherHeaders,
        body:JSON.stringify({receipt:savedOrder.receipt})})).status,404);
    } finally {await new Promise(resolve=>savedServer.close(resolve));}
    await run("DELETE FROM user_addresses WHERE id='saved-address'");
    await assert.rejects(bookingFromSavedCheckout('ue',savedOrder.receipt),{status:409});
    await run("INSERT INTO user_addresses(id,user_id,full_address) VALUES('saved-address','ue','Original address')");
    await run("UPDATE user_addresses SET latitude=29.5,longitude=78.1 WHERE id='saved-address'");
    const restored=await bookingFromSavedCheckout('ue',savedOrder.receipt);
    await run("UPDATE service_pricing SET price=101 WHERE id='s'");
    await assert.rejects(createBooking(restored.payload),{statusCode:409});
    await run("UPDATE service_pricing SET price=100,name='Updated display name' WHERE id='s'");
    await assert.rejects(createBooking({...restored.payload,patientAddress:'Changed',requestKey:'changed-address'}),{status:409});
    // The resume route accepts only the owned receipt, even when a browser sends changed fields.
    const resumeAPI=express();resumeAPI.use(express.json());resumeAPI.use(bookingsRouter);
    const resumeServer=resumeAPI.listen(0,'127.0.0.1');await once(resumeServer,'listening');
    try {
      const headers={Authorization:'Bearer '+signUserToken({uid:'ue',role:'patient'}),'Content-Type':'application/json'};
      const url='http://127.0.0.1:'+resumeServer.address().port+'/api/v1/checkout/resume';
      const res=await savedFetch(url,{method:'POST',headers,body:JSON.stringify({receipt:savedOrder.receipt,patientAddress:'Untrusted new address'})});
      assert.equal(res.status,200);
      const repeated=await savedFetch(url,{method:'POST',headers,body:JSON.stringify({receipt:savedOrder.receipt})});
      assert.equal(repeated.status,200);
      assert.equal((await res.json()).id,(await repeated.json()).id);
    } finally {await new Promise(resolve=>resumeServer.close(resolve));}
    const [restoredA,restoredB]=await Promise.all([createBooking(restored.payload),createBooking(restored.payload)]);
    assert.equal(restoredA.id,restoredB.id);
    const savedRow=await read('SELECT delivery_address,medical_notes FROM bookings WHERE id=?',[restoredA.id]);
    assert.equal(savedRow.delivery_address,'Original address');
    assert.equal(savedRow.medical_notes,'Original instructions');
    const location=await getVisibleBooking(restoredA.id,{uid:'ue',role:'patient'});
    assert.equal(location.patientLat,28.5);assert.equal(location.patientLng,77.1);
    const {refundUnlinked}=await import('../server/services/finance.ts');
    await run("INSERT INTO users(uid,name) VALUES('uf','Unlinked fixture')");
    globalThis.fetch=async(url,options)=>{
      const b=JSON.parse(options.body);
      return Response.json({...b,id:url.endsWith('/orders')?'order_unlinked':'rfnd_unlinked',
        payment_id:'pay_unlinked',currency:'INR',status:'processed'});
    };
    const unlinked=await order('uf',{...draft,receipt:crypto.randomUUID()});
    const unlinkedEvent=Buffer.from(bytes.toString().replace('order_abc',unlinked.orderId).replace('pay_test','pay_unlinked'));
    await webhook(unlinkedEvent,createHmac('sha256','fixture').update(unlinkedEvent).digest('hex'));
    const unlinkedAction={receipt:unlinked.receipt,reference:'unlinked-refund-1',amountPaise:13000,reason:'fixture'};
    const outcomes=await Promise.all([refundUnlinked(unlinkedAction,admin),refundUnlinked(unlinkedAction,admin)]);
    assert.ok(outcomes.some(outcome=>outcome.state==='PROCESSED'));
    assert.equal(Number((await read('SELECT refunded_paise FROM checkout_intents WHERE receipt=?',[unlinked.receipt])).refunded_paise),13000);
    assert.equal((await pendingCheckout('uf',draft)).pending,null);
    assert.equal(Number((await read("SELECT COUNT(*) n FROM checkout_reservations WHERE user_id='uf'")).n),0);
    console.log('Frozen location, cash bypass and unlinked refund replay tests passed');
    assert.equal((await savedCheckouts('ue')).drafts.length,0);
    assert.equal((await bookingFromSavedCheckout('ue',savedOrder.receipt)).bookingId,restoredA.id);
    console.log('Saved draft restoration, ownership, original context and concurrent replay passed');
    console.log('Timeout reservation, PayU mismatch and sandbox capture passed');
    console.log('Checkout recovery, ownership, context binding and retry passed');
  } finally { globalThis.fetch=savedFetch; }
  await run('DELETE FROM notifications');
  await run('ALTER TABLE notifications ADD CONSTRAINT block_delivery CHECK (CHAR_LENGTH(title)<2)');
  await run('UPDATE safety_delivery SET next_attempt_at=NOW() WHERE acknowledged_at IS NULL');
  const {processSafetyQueue}=await import('../server/services/notificationService.ts');
  const {operations}=await import('../server/services/operations.ts');
  await processSafetyQueue();
  assert.ok((await operations()).workers.safety.failures>0);
  await run(`ALTER TABLE notifications DROP ${String((await read('SELECT VERSION() AS v')).v).includes('MariaDB')?'CONSTRAINT':'CHECK'} block_delivery`);
  const {registerJob,enqueueJob,runOneJob}=await import('../server/services/jobs.ts');
  let handled=0;registerJob('fixture',async()=>{handled++});
  await Promise.all([enqueueJob('fixture','one'),enqueueJob('fixture','one')]);
  await Promise.all([runOneJob(),runOneJob()]);assert.equal(handled,1);
  await enqueueJob('fixture','recover');
  await run("UPDATE background_jobs SET state='RUNNING',lease_until=NOW()-INTERVAL 1 MINUTE WHERE dedupe_key='recover'");
  await runOneJob();assert.equal(handled,2);
  const {openCase,listCases,caseTimeline,updateCase}=await import('../server/services/support.ts');
  const issue=await openCase('ua',{category:'BOOKING',subject:'Synthetic fixture'});
  await assert.rejects(caseTimeline(issue.id,'ub'),{statusCode:404});
  await updateCase(issue.id,'staff',{status:'ASSIGNED',assignedUid:'staff',note:'Assigned'});
  await assert.rejects(updateCase(issue.id,'staff',{status:'CLOSED',note:'Too early'}),{statusCode:409});
  await updateCase(issue.id,'staff',{status:'RESOLVED',note:'Fixed'});
  await updateCase(issue.id,'staff',{status:'CLOSED',note:'Closed'});
  assert.equal((await caseTimeline(issue.id,'ua')).events.length,4);
  console.log('Durable job dedupe, lease recovery and support ownership passed');
  await run("INSERT INTO users(uid,name) VALUES('pg','Package fixture')");
  await run("INSERT INTO user_addresses(id,user_id,full_address,latitude,longitude) VALUES('pkg-address','pg','Package address',28.5,77.1)");
  await run("UPDATE service_pricing SET price=102 WHERE id='s'");
  const originalFetch=globalThis.fetch;
  try{
    delete process.env.PAYMENT_GATEWAY;
    const receipt=crypto.randomUUID();
    globalThis.fetch=async()=>Response.json({id:'order_pkg',amount:29000,currency:'INR',receipt});
    await order('pg',{receipt,amount:29000,method:'upi',purchaseType:'PACKAGE',items:[{serviceId:'s',quantity:3,pack:'pack3'}],
      bookingDraft:{patientName:'Package fixture',patientAddress:'Package address',addressId:'pkg-address',prescriptionIds:[]}});
    const entity={id:'pay_pkg',order_id:'order_pkg',amount:29000,currency:'INR',captured:true,status:'captured'};
    const event=Buffer.from(JSON.stringify({event:'payment.captured',payload:{payment:{entity}}}));
    await webhook(event,createHmac('sha256','fixture').update(event).digest('hex'));
    const {purchasePackage,listPackages,redeemPackage}=await import('../server/services/packages.ts');
    const [packageA,packageB]=await Promise.all([purchasePackage('pg',receipt),purchasePackage('pg',receipt)]);
    assert.equal(packageA.id,packageB.id);assert.equal((await listPackages('pg')).items[0].remaining,3);
    await assert.rejects(redeemPackage('ub',packageA.id,{requestKey:'unauthorized'}),{statusCode:404});
    const scheduled=await redeemPackage('pg',packageA.id,{requestKey:'scheduled',scheduledAt:new Date(Date.now()+3600000).toISOString()});
    assert.equal(scheduled.status,'scheduled');assert.equal((await listPackages('pg')).items[0].remaining,2);
    const {processScheduledVisits}=await import('../server/services/scheduling.ts');
    await run('UPDATE bookings SET scheduled_start=NOW()-INTERVAL 1 MINUTE WHERE id=?',[scheduled.id]);
    await Promise.all([processScheduledVisits(),processScheduledVisits()]);
    assert.equal(Number((await read("SELECT COUNT(*) n FROM booking_status_history WHERE booking_id=? AND from_status='scheduled' AND to_status='requested'",[scheduled.id])).n),1);
    assert.notEqual((await read('SELECT status FROM bookings WHERE id=?',[scheduled.id])).status,'scheduled');
    await cancelBookingInDb(scheduled.id,'pg','fixture');
    assert.equal((await listPackages('pg')).items[0].remaining,3);
    const simultaneous=await Promise.all([redeemPackage('pg',packageA.id,{requestKey:'first-paid-visit'}),redeemPackage('pg',packageA.id,{requestKey:'first-paid-visit'})]);
    assert.equal(simultaneous[0].id,simultaneous[1].id);
    const booked=simultaneous[0];
    assert.equal((await redeemPackage('pg',packageA.id,{requestKey:'first-paid-visit'})).id,booked.id);
    await assert.rejects(override(booked.id,'completed'),{statusCode:409});
    await run("UPDATE bookings SET status='in_progress',checkin_otp_verified_at=NOW() WHERE id=?",[booked.id]);
    await completeBookingByProvider(booked.id);await completeBookingByPatient(booked.id);
    const pack=(await listPackages('pg')).items[0];assert.equal(pack.remaining,2);
    assert.equal(Number((await read("SELECT amount_inr FROM payment_transactions WHERE booking_id=? AND gateway_name='package_credit'",[booked.id])).amount_inr),96.66);
    globalThis.fetch=async(url,options)=>Response.json({...JSON.parse(options.body),id:'rfnd_pkg',payment_id:'pay_pkg',currency:'INR',status:'processed'});
    const {refundUnlinked}=await import('../server/services/finance.ts');
    await assert.rejects(refundUnlinked({receipt,reference:'pkg-too-much',amountPaise:29000,reason:'fixture'},admin),{statusCode:409});
    await refundUnlinked({receipt,reference:'pkg-unused',amountPaise:pack.unusedPaise,reason:'fixture'},admin);
    assert.equal((await listPackages('pg')).items[0].status,'CLOSED');
    await assert.rejects(redeemPackage('pg',packageA.id,{requestKey:'closed'}),{statusCode:404});
    console.log('Package capture, redemption, scheduling, credit return and unused refund passed');
  }finally{globalThis.fetch=originalFetch;}
  await run('UPDATE checkout_intents SET last_reconciled_at=NOW(3)');
  for(let i=0;i<30;i++)await run('INSERT INTO checkout_intents(receipt,user_id,invoice_hash,amount_paise,gateway_order) VALUES(?,?,?,?,?)',[crypto.randomUUID(),'pg','a'.repeat(64),100,'order_poll_'+i]);
  // Ensure the simulated outage belongs to the first reconciliation batch even when inserts share a timestamp.
  await run("UPDATE checkout_intents SET created_at=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE gateway_order='order_poll_0'");
  const pollFetch=globalThis.fetch;
  try{
    globalThis.fetch=async(url)=>{if(url.includes('/order_poll_0/'))throw Error('Simulated outage');return Response.json({items:[]});};
    const {reconcilePayments}=await import('../server/services/paymentReconciliation.ts');
    await assert.rejects(reconcilePayments());
    assert.equal(Number((await read("SELECT COUNT(*) n FROM checkout_intents WHERE gateway_order LIKE 'order_poll_%' AND last_reconciled_at IS NOT NULL")).n),25);
    await reconcilePayments().catch(()=>{});
    assert.equal(Number((await read("SELECT COUNT(*) n FROM checkout_intents WHERE gateway_order LIKE 'order_poll_%' AND last_reconciled_at IS NOT NULL")).n),30);
    assert.equal((await read("SELECT reconciliation_code FROM checkout_intents WHERE gateway_order='order_poll_0'")).reconciliation_code,'UNAVAILABLE');
  }finally{globalThis.fetch=pollFetch;}
  console.log('Reconciliation rotation and per-order outage isolation passed');
  const workerFetch=globalThis.fetch;
  let releaseGateway;
  const gatewayGate=new Promise(resolve=>{releaseGateway=resolve});
  const {backgroundCycle,stopBackground}=await import('../server/services/background.ts');
  async function eventually(check){for(let i=0;i<200;i++){if(await check())return;await new Promise(resolve=>setTimeout(resolve,25));}throw Error('Worker condition timed out');}
  let gatewayWaiting=false;
  try{
    globalThis.fetch=async()=>{gatewayWaiting=true;await gatewayGate;return Response.json({items:[]});};
    await backgroundCycle();
    await eventually(async()=>{await backgroundCycle();return gatewayWaiting;});
    await enqueueJob('fixture','during-slow-gateway');
    await backgroundCycle();
    await eventually(async()=>{await backgroundCycle();return handled===3;});
    assert.equal(handled,3);
    console.log('Slow gateway leaves independent worker capacity available');
  }finally{releaseGateway();await stopBackground();globalThis.fetch=workerFetch;}
  const mockEnv={NODE_ENV:process.env.NODE_ENV,PAYMENT_GATEWAY:process.env.PAYMENT_GATEWAY,PAYMENT_MODE:process.env.PAYMENT_MODE};
  const mockFetch=globalThis.fetch;let externalMockCalls=0;
  Object.assign(process.env,{NODE_ENV:'test',PAYMENT_GATEWAY:'mock',PAYMENT_MODE:'mock'});
  try{
    globalThis.fetch=async()=>{externalMockCalls++;throw Error('Mock must not use any external gateway')};
    await run("INSERT INTO users(uid,name) VALUES('pm','Mock Patient'),('qm','Other Mock Patient')");
    await run("INSERT INTO user_addresses(id,user_id,full_address,latitude,longitude) VALUES('mock-address','pm','Mock test address',28.5,77.1)");
    const sandboxReceipt=crypto.randomUUID();
    await run('INSERT INTO checkout_intents(receipt,user_id,invoice_hash,amount_paise,gateway_order) VALUES(?,?,?,?,?)',[sandboxReceipt,'pm','a'.repeat(64),13200,'pu_preserved']);
    await run("INSERT INTO checkout_reservations(user_id,receipt,snapshot,state) VALUES(?,?,'{\"preserve\":true}','READY')",['pm',sandboxReceipt]);
    const bookingDraft={patientName:'Mock Patient',patientAddress:'Mock test address',addressId:'mock-address',prescriptionIds:[]};
    const body={receipt:crypto.randomUUID(),amount:13200,method:'upi',items:[{serviceId:'s',quantity:1}],bookingDraft};
    const [firstMock,secondMock]=await Promise.all([order('pm',body),order('pm',{...body,receipt:crypto.randomUUID()})]);
    assert.equal(firstMock.orderId,secondMock.orderId);assert.equal(firstMock.mock,true);assert.ok(firstMock.orderId.startsWith('mock_'));
    assert.equal((await savedCheckouts('pm')).gateway,'mock');
    assert.equal((await savedCheckouts('pm')).drafts.length,1);
    await assert.rejects(verifyGateway('qm',{orderId:firstMock.orderId,mockOutcome:'success'}),{status:404});
    await assert.rejects(verifyGateway('pm',{orderId:'pu_preserved',mockOutcome:'success'}),{status:409});
    assert.equal((await verifyGateway('pm',{orderId:firstMock.orderId,mockOutcome:'decline'})).success,false);
    const cancelledMock=await order('qm',{...body,receipt:crypto.randomUUID(),bookingDraft:{...bookingDraft,patientName:'Other Mock Patient',addressId:undefined}});
    assert.equal((await verifyGateway('qm',{orderId:cancelledMock.orderId,mockOutcome:'cancel'})).success,false);
    await assert.rejects(verifyGateway('qm',{orderId:cancelledMock.orderId,mockOutcome:'success'}),{status:409});
    assert.equal(Number((await read("SELECT COUNT(*) n FROM mock_checkout_reservations WHERE user_id='qm'")).n),0);
    assert.equal((await read('SELECT payment_id FROM checkout_intents WHERE receipt=?',[firstMock.receipt])).payment_id,null);
    const mockAPI=express();mockAPI.use(express.json());mockAPI.use(bookingsRouter);
    const mockServer=mockAPI.listen(0,'127.0.0.1');await once(mockServer,'listening');
    let captures;
    try{
      const base='http://127.0.0.1:'+mockServer.address().port+'/api/payments/';
      const headers={Authorization:'Bearer '+signUserToken({uid:'pm',role:'patient'}),'Content-Type':'application/json'};
      const response=await mockFetch(base+'create-order',{method:'POST',headers,body:JSON.stringify(body)});
      assert.equal(response.status,201);assert.equal((await response.json()).mock,true);
      captures=await Promise.all([1,2].map(async()=>{
        const r=await mockFetch(base+'verify',{method:'POST',headers,body:JSON.stringify({orderId:firstMock.orderId,mockOutcome:'success',amount:1})});
        assert.equal(r.status,200);return r.json();
      }));
    }finally{await new Promise(resolve=>mockServer.close(resolve));}
    assert.equal(captures[0].paymentId,captures[1].paymentId);assert.ok(captures[0].paymentId.startsWith('pay_mock_'));
    const resumed=await bookingFromSavedCheckout('pm',firstMock.receipt);
    const visits=await Promise.all([createBooking(resumed.payload),createBooking(resumed.payload)]);
    assert.equal(visits[0].id,visits[1].id);
    const ledger=await read("SELECT gateway_name,amount_inr FROM payment_transactions WHERE booking_id=? AND transaction_type='initial_booking'",[visits[0].id]);
    assert.equal(ledger.gateway_name,'mock');assert.equal(Number(ledger.amount_inr),132);
    assert.equal((await read('SELECT state FROM checkout_reservations WHERE receipt=?',[sandboxReceipt])).state,'READY');
    assert.equal((await read('SELECT payment_id FROM checkout_intents WHERE receipt=?',[sandboxReceipt])).payment_id,null);
    await cancelBookingInDb(visits[0].id,'pm','Mock cancellation');
    await refund({bookingId:visits[0].id,amountPaise:3000,reference:'mock-partial-refund',reason:'Mock test'},admin);
    await refund({bookingId:visits[0].id,amountPaise:3000,reference:'mock-partial-refund',reason:'Mock test'},admin);
    await assert.rejects(refund({bookingId:visits[0].id,amountPaise:10201,reference:'mock-over-refund',reason:'Mock test'},admin),{statusCode:409});
    await refund({bookingId:visits[0].id,amountPaise:10200,reference:'mock-rest-refund',reason:'Mock test'},admin);
    assert.equal((await read('SELECT payment_status FROM bookings WHERE id=?',[visits[0].id])).payment_status,'refunded');
    const unlinked=await order('pm',{...body,receipt:crypto.randomUUID()});
    await verifyGateway('pm',{orderId:unlinked.orderId,mockOutcome:'success'});
    const {refundUnlinked}=await import('../server/services/finance.ts');
    await refundUnlinked({receipt:unlinked.receipt,amountPaise:13200,reference:'mock-unlinked-refund',reason:'Mock test'},admin);
    assert.equal(Number((await read('SELECT refunded_paise FROM checkout_intents WHERE receipt=?',[unlinked.receipt])).refunded_paise),13200);
    const packOrder=await order('pm',{...body,receipt:crypto.randomUUID(),amount:29000,purchaseType:'PACKAGE',items:[{serviceId:'s',quantity:3,pack:'pack3'}]});
    await verifyGateway('pm',{orderId:packOrder.orderId,mockOutcome:'success'});
    const {purchasePackage,listPackages,redeemPackage}=await import('../server/services/packages.ts');
    const pack=await purchasePackage('pm',packOrder.receipt);
    const visit=await redeemPackage('pm',pack.id,{requestKey:'mock-package-first',scheduledAt:new Date(Date.now()+3600000).toISOString()});
    await cancelBookingInDb(visit.id,'pm','Mock package cancellation');
    assert.equal((await listPackages('pm')).items[0].remaining,3);
    await refundUnlinked({receipt:packOrder.receipt,amountPaise:29000,reference:'mock-package-refund',reason:'Mock test'},admin);
    assert.equal((await listPackages('pm')).items[0].status,'CLOSED');
    await run("INSERT INTO user_addresses(id,user_id,full_address) VALUES('mock-q-address','qm','Other mock address')");
    const workflowOrder=await order('qm',{...body,receipt:crypto.randomUUID(),bookingDraft:{...bookingDraft,patientName:'Other Mock Patient',patientAddress:'Other mock address',addressId:'mock-q-address'}});
    await verifyGateway('qm',{orderId:workflowOrder.orderId,mockOutcome:'success'});
    const workflowSaved=await bookingFromSavedCheckout('qm',workflowOrder.receipt);
    const workflowVisit=await createBooking(workflowSaved.payload);
    // Seed the arrival boundary; dispatch/offer ownership is exercised earlier in this suite.
    await run("UPDATE bookings SET provider_id='doc',status='arrived' WHERE id=?",[workflowVisit.id]);
    const {verifyOtpAndStartService,verifyCheckoutOtpAndComplete}=await import('../server/services/bookingService.ts');
    const checkin=(await read('SELECT start_service_otp FROM bookings WHERE id=?',[workflowVisit.id])).start_service_otp;
    assert.equal((await verifyOtpAndStartService(workflowVisit.id,checkin,'other')).success,false);
    assert.equal((await verifyOtpAndStartService(workflowVisit.id,checkin,'doc')).success,true);
    const checkout=(await read('SELECT complete_service_otp FROM bookings WHERE id=?',[workflowVisit.id])).complete_service_otp;
    assert.notEqual(checkin,checkout);
    assert.equal((await verifyCheckoutOtpAndComplete(workflowVisit.id,checkin,null,'doc')).httpStatus,403);
    assert.equal((await verifyCheckoutOtpAndComplete(workflowVisit.id,checkout,'Mock completion','doc')).success,true);
    assert.equal((await verifyCheckoutOtpAndComplete(workflowVisit.id,checkout,'Mock completion','doc')).alreadyCompleted,false);
    const providerOnly=await read('SELECT status,is_completed_by_patient,is_completed_by_provider FROM bookings WHERE id=?',[workflowVisit.id]);
    assert.equal(providerOnly.status,'awaiting_completion_confirmation');assert.equal(Number(providerOnly.is_completed_by_patient),0);assert.equal(Number(providerOnly.is_completed_by_provider),1);
    assert.equal(Number((await read("SELECT COUNT(*) n FROM provider_ledger_entries WHERE booking_id=? AND entry_type='VISIT_CREDIT'",[workflowVisit.id])).n),0);
    await completeBookingByPatient(workflowVisit.id);
    assert.equal((await verifyCheckoutOtpAndComplete(workflowVisit.id,checkout,null,'doc')).alreadyCompleted,true);
    assert.equal((await read('SELECT status FROM bookings WHERE id=?',[workflowVisit.id])).status,'completed');
    assert.equal(Number((await read("SELECT COUNT(*) n FROM provider_ledger_entries WHERE booking_id=? AND entry_type='VISIT_CREDIT' AND settlement_status='AVAILABLE'",[workflowVisit.id])).n),1);
    const {reconcilePayments}=await import('../server/services/paymentReconciliation.ts');await reconcilePayments();
    assert.equal(externalMockCalls,0);
    console.log('Mock payments, refunds, packages, ownership, start/checkout OTPs and provider ledger passed without gateway traffic');
  }finally{
    globalThis.fetch=mockFetch;
    for(const [key,value] of Object.entries(mockEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
  await (await import('./provider-visit-check.mjs')).checkProviderVisits();
  await (await import('./patient-profile-check.mjs')).checkPatientProfiles();
  console.log('Safety delivery failure remains unhealthy');
  console.log('Stale dispatch recovery passed');
  console.log('Offer revalidation and duplicate acceptance checks passed');
  console.log('MySQL OTP, session, booking isolation, concurrency and payment replay passed');
} finally {
  await closePool();
}
