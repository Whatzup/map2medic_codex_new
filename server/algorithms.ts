import {randomInt as secureRandomInt} from 'node:crypto';
export function base36Now(): string {
  return Date.now().toString(36);
}

export function randomInt(min: number, max: number): number {
  return secureRandomInt(min, max + 1);
}

export function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusKm = 6371.0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dlat = toRad(lat2 - lat1);
  const dlon = toRad(lon2 - lon1);
  const a =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dlon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(earthRadiusKm * c * 10) / 10;
}

export function calculateEtaMinutes(distanceKm: number): number {
  return Math.max(5, Math.round(distanceKm * 5.0 + 3.0));
}

export function generateServiceOtp(): string {
  return String(randomInt(1000, 9999));
}

export function normalizeLast10Digits(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function strParam(val: unknown): string {
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return String(val ?? '').trim();
}

export function strQuery(val: unknown, fallback = ''): string {
  if (Array.isArray(val)) return String(val[0] ?? fallback);
  if (val === undefined || val === null) return fallback;
  return String(val);
}

export function intQuery(val: unknown, fallback: number, min = 1, max = 1000): number {
  const raw = strQuery(val, '');
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

const HOUSE_UNIT_TOKEN_RE =
  /^(flat|apt|apartment|house|h\.?\s*no\.?|plot|floor|flr|tower|block|blk|wing|room|door|villa|shop|suite|unit|bldg|building|street|st\.?|lane|ln\.?|road|rd\.?|gali|near|opp\.?|opposite|behind|beside|#?\d+[a-zA-Z/-]*)$/i;

export function extractLocalityAreaName(rawAddress: unknown): string {
  const raw = String(rawAddress || '').trim();
  if (!raw) return 'Local Care Zone';
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return 'Local Care Zone';

  const cleaned: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    // Strip pure 6-digit pincode-only segments when other locality text exists
    if (/^\d{5,6}$/.test(seg) && parts.length > 1) {
      continue;
    }
    const firstWord = seg.split(/\s+/)[0] || '';
    const looksLikeUnitPrefix =
      HOUSE_UNIT_TOKEN_RE.test(firstWord) ||
      /^\d+[A-Za-z/-]*(\s+|$)/.test(seg) ||
      /^(flat|apt|apartment|h\.?\s*no|house\s*no|plot\s*no|floor|tower|block)\b/i.test(seg);
    // Skip leading street/flat/house segments unless it's the only remaining part
    if (looksLikeUnitPrefix && parts.length - i > 1) {
      continue;
    }
    cleaned.push(seg.replace(/\b\d{6}\b/g, '').trim());
  }

  const finalParts = cleaned.filter(Boolean);
  if (finalParts.length >= 2) {
    return finalParts.slice(0, 3).join(', ');
  }
  if (finalParts.length === 1) {
    return finalParts[0];
  }
  const fallback = parts[parts.length - 1].replace(/\b\d{6}\b/g, '').replace(/^[#\dA-Za-z/-]+\s+/, '').trim();
  return fallback || 'Local Care Zone';
}
