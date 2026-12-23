import {CheckoutError} from './invoice.ts';
export function credentials() {
  if(process.env.PAYMENT_GATEWAY==='mock')throw new CheckoutError(503,'External gateways are disabled during mock payment testing.');
  const key = process.env.RAZORPAY_KEY_ID,
    secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key?.startsWith('rzp_test_') || !secret || !process.env.RAZORPAY_WEBHOOK_SECRET)
    throw new CheckoutError(503, 'Online checkout unavailable. Use pay on visit.');
  return { key, secret };
}
export async function gateway(path: string, data?: object) {
  const { key, secret } = credentials();
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: data ? 'POST' : 'GET',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) throw new CheckoutError(502, 'Gateway request failed');
  return (await response.json()) as any;
}
