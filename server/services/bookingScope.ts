import type { AuthUser } from '../middleware/rbac.ts';

export function bookingScope(actor?: AuthUser) {
  if (actor?.uid) {
    if (actor.role === 'patient')
      return {
        sql: 'patient_id IN (SELECT id FROM patients WHERE user_id = ?)',
        args: [actor.uid],
      };
    if (actor.role === 'provider' && actor.providerId)
      return {
        sql: 'provider_id = ? AND EXISTS (SELECT 1 FROM providers p WHERE p.id = bookings.provider_id AND p.user_id = ?)',
        args: [actor.providerId, actor.uid],
      };
    // Staff use the dedicated permission-checked admin booking routes.
  }
  return { sql: '1 = 0', args: [] as string[] };
}
