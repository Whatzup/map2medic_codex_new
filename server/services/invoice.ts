import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export class CheckoutError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export function invoice(items: any[], catalog: Record<string, any>[]) {
  if (!Array.isArray(items) || !items.length || items.length > 100)
    throw new CheckoutError(400, 'Select a service');
  let subtotal = 0;
  const lines = items.map((item, i) => {
    const service = catalog.find((s) => s.id === item?.serviceId);
    const quantity = item?.quantity ?? 1;
    const pack = item?.pack === 'pack3';
    if (
      !service ||
      Number(service.is_price_on_request) ||
      !Number.isSafeInteger(service.price) ||
      service.price < 0 ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 100 ||
      (pack && quantity !== 3)
    )
      throw new CheckoutError(400, 'Invalid service, quantity or price');
    const price = pack ? Math.round((service.price * 255) / 100) : quantity * service.price;
    subtotal += price;
    return {
      id: 'item-' + (i + 1),
      serviceId: service.id,
      title: service.name,
      quantity,
      price,
      pack: pack ? 'pack3' : 'single',
      status: 'pending',
      unitPrice: service.price,
    };
  });
  const total = subtotal + 30;
  if (!Number.isSafeInteger(total) || total > 99999999) throw new CheckoutError(400, 'Invalid total');
  const legacyHash = createHash('sha256').update(JSON.stringify({ lines, total })).digest('hex');
  // Retain duplicate lines, but exclude transient line IDs and display text.
  const canonical = lines.map(line => JSON.stringify([
    line.serviceId, line.quantity, line.pack, line.unitPrice, line.price,
  ])).sort();
  const hash = createHash('sha256').update(JSON.stringify(['v2', 'INR', canonical, total])).digest('hex');
  return { requiresPrescription: catalog.some(row => Number(row.requires_prescription) === 1 && lines.some(line => line.serviceId === row.id)), lines, legacyHash, subtotal, total, paise: total * 100, hash };
}

export function signed(bytes: Buffer | string, signature: string, secret?: string) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  return timingSafeEqual(
    createHmac('sha256', secret).update(bytes).digest(),
    Buffer.from(signature, 'hex'),
  );
}
export function validateCapture(p: any, order: string, amount: number) {
  if (
    !p ||
    p.status !== 'captured' ||
    p.captured !== true ||
    p.currency !== 'INR' ||
    p.amount !== amount ||
    p.order_id !== order ||
    typeof p.id !== 'string' ||
    !/^pay_\w+$/.test(p.id)
  )
    throw new CheckoutError(409, 'Capture does not match checkout');
}

export function prescriptionIds(body: Record<string, unknown>, required: boolean) {
  const ids = new Set<string>();
  const list = body.prescriptionIds ?? [];
  if (!Array.isArray(list) || list.length > 100) throw new CheckoutError(400, 'Invalid prescription list');
  for (const id of [body.rxPrescriptionId, body.prescriptionId, ...list]) {
    if (id == null || id === '') continue;
    if (typeof id !== 'string' || !id.trim() || id.length > 255)
      throw new CheckoutError(400, 'Invalid prescription reference');
    ids.add(id.trim());
  }
  if (required && !ids.size) throw new CheckoutError(400, 'Please attach a prescription for this visit');
  return [...ids];
}
