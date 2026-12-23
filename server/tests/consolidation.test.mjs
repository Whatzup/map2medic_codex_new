import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { invoice, signed, validateCapture } from '../services/invoice.ts';
import { bookingScope } from '../services/bookingScope.ts';
import { matchesFile } from '../services/privateFiles.ts';
import { bindProvider } from '../middleware/bookingAccess.ts';
import { signUserToken, verifyUserToken } from '../utils/authHelpers.ts';
import { closePool } from '../db.ts';
import { webhook, order } from '../services/checkout.ts';
import { readFileSync } from 'node:fs';
import { after } from 'node:test';
after(closePool);
const service = { id: 'test', price: 101, name: 'Test service' };
const items = [{ serviceId: 'test', quantity: 2, price: 1 }];
test('catalog price overrides caller price and applies one cart fee', () => {
  const bill = invoice(items, [service]);
  assert.equal(bill.paise, 23200);
  assert.equal(bill.lines[0].price, 202);
  assert.equal(invoice([{ ...items[0], price: 0 }], [service]).hash, bill.hash);
});
test('course pack rounding follows cart', () => {
  assert.equal(invoice([{ serviceId: 'test', quantity: 3, pack: 'pack3' }], [service]).subtotal, 258);
  assert.throws(() => invoice([{ ...items[0], pack: 'pack3' }], [service]));
});
test('reject unknown, quote-only, empty and invalid items', () => {
  for (const quantity of [-1, 0, 101, 1.2, '1'])
    assert.throws(() => invoice([{ serviceId: 'test', quantity }], [service]));
  assert.throws(() => invoice([], []));
  assert.throws(() => invoice(items, []));
  assert.throws(() => invoice(items, [{ ...service, is_price_on_request: 1 }]));
});
test('capture must match gateway facts', () => {
  const payment = {
    id: 'pay_test',
    order_id: 'order_test',
    status: 'captured',
    captured: true,
    amount: 23200,
    currency: 'INR',
  };
  validateCapture(payment, 'order_test', 23200);
  for (const bad of [
    { status: 'authorized' },
    { captured: false },
    { currency: 'USD' },
    { amount: 23199 },
    { order_id: 'order_else' },
    { id: '' },
  ])
    assert.throws(() => validateCapture({ ...payment, ...bad }, 'order_test', 23200));
});
test('signature uses exact transmitted bytes', () => {
  const bytes = Buffer.from('{"x": 1}'),
    sig = createHmac('sha256', 'fixture').update(bytes).digest('hex');
  assert.ok(signed(bytes, sig, 'fixture'));
  assert.ok(!signed('{"x":1}', sig, 'fixture'));
  assert.ok(!signed(bytes, sig));
  assert.ok(!signed(bytes, 'bad', 'fixture'));
});
test('missing credentials and simulated live credentials fail before external traffic', async () => {
  for (const key of ['', 'rzp_live_fixture']) {
    process.env.RAZORPAY_KEY_ID = key;
    await assert.rejects(order('fixture', {}), { status: 503 });
  }
});
test('webhook rejects invalid signature and ignores unrelated signed event', async () => {
  Object.assign(process.env, {
    RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: 'fixture',
    RAZORPAY_WEBHOOK_SECRET: 'test-only',
  });
  const bytes = Buffer.from('{"event":"other"}');
  await assert.rejects(webhook(bytes, 'bad'), { status: 400 });
  const sig = createHmac('sha256', 'test-only').update(bytes).digest('hex');
  assert.deepEqual(await webhook(bytes, sig), { ignored: true });
});
test('booking scopes fail closed and use bound account values', () => {
  assert.equal(bookingScope().sql, '1 = 0');
  assert.equal(bookingScope({ uid: 'x', role: 'provider' }).sql, '1 = 0');
  assert.deepEqual(bookingScope({ uid: 'a', role: 'patient' }).args, ['a']);
  assert.deepEqual(bookingScope({ uid: 'b', role: 'provider', providerId: 'p' }).args, ['p', 'b']);
});
test('offer actor replaces both caller aliases', () => {
  const req = {
    user: { uid: 'b', role: 'provider', providerId: 'p' },
    body: { providerId: 'q', provider_id: 'r' },
  };
  bindProvider(req, {}, () => {});
  assert.deepEqual(req.body, { providerId: 'p', provider_id: 'p' });
});
test('mislabelled upload rejected', () => {
  assert.ok(matchesFile(Buffer.from('%PDF-1.7'), '.pdf'));
  assert.ok(!matchesFile(Buffer.from('<html>'), '.png'));
  assert.ok(!matchesFile(Buffer.from('%PDF-'), '.jpg'));
});
test('user token tampering rejected', () => {
  const jwt = signUserToken({ uid: 'synthetic', role: 'patient' });
  assert.equal(verifyUserToken(jwt)?.sub, 'synthetic');
  assert.equal(verifyUserToken('x' + jwt), null);
});
test('no HTTP maintenance or public upload mounts', () => {
  for (const file of [
    'server.ts',
    'server/routes/workspace.ts',
  ])
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      /admin\/clean-db|app\.mount\(["']\/uploads|express\.static\(uploadsRoot/,
    );
});

import { hasAdminPermission } from '../services/adminAuth.ts';
import { safeIsoUtc } from '../db.ts';
import {
  formatVitalsRow,
  mapBookingRow,
  redactBookingForPreAcceptanceProvider,
} from '../services/dispatchService.ts';
test('staff read does not confer override or verification', () => {
  const staff = { adminRole: 'support_agent', permissions: new Set(['bookings:read']) };
  assert.equal(hasAdminPermission(staff, 'bookings', 'read'), true);
  assert.equal(hasAdminPermission(staff, 'bookings', 'override'), false);
  assert.equal(hasAdminPermission(staff, 'providers', 'verify'), false);
});
test('redact identity and phone on open offers', () => {
  const offer = redactBookingForPreAcceptanceProvider({
    patientName: 'Fixture',
    patientPhone: '555',
    status: 'requested',
  });
  assert.equal(offer.patientPhone, '');
  assert.equal(offer.patientRedacted, true);
});
test('terminal orders do not expose OTP values', () => {
  for (const status of ['completed', 'cancelled']) {
    const row = mapBookingRow({
      id: 'test',
      status,
      start_service_otp: '1234',
      complete_service_otp: '6789',
    });
    assert.equal(row.startServiceOtp, null);
    assert.ok(!JSON.stringify(row).includes('6789'));
  }
});
test('dates serialize as UTC and decimal vitals format correctly', () => {
  assert.equal(safeIsoUtc(new Date('2026-01-01T00:00:00Z')), '2026-01-01T00:00:00.000Z');
  assert.equal(formatVitalsRow({ temperature_c: '37.00' }).temperature, '98.6 °F');
});
test('v2 invoice identity survives reorder and display changes, preserving quantity and prices',()=>{
  const catalog=[service,{...service,id:'two'}];
  const cart=[...items,{serviceId:'two',quantity:1}];
  const bill=invoice(cart,catalog);
  const revised=invoice([...cart].reverse(),catalog.map(s=>({...s,name:'New name'})));
  assert.equal(bill.hash,revised.hash);
  assert.notEqual(bill.legacyHash,revised.legacyHash);
  assert.notEqual(bill.hash,invoice([...cart,cart[1]],catalog).hash);
  assert.notEqual(bill.hash,invoice(cart,catalog.map(s=>({...s,price:102}))).hash);
});
