import type {Booking} from '../types/carex';

export function patientBookingScreen(booking: Pick<Booking, 'status'> | null | undefined): 1 | 3 | 4 | 5 {
  const status = (booking?.status || '').toLowerCase();
  if (!status || ['completed', 'cancelled'].includes(status)) return 1;
  if (['in_progress', 'service_started', 'awaiting_completion_confirmation'].includes(status)) return 5;
  if (['requested', 'pending', 'searching', 'assigning', 'awaiting_provider_approval', 'reassigning', 'provider_cancelled', 'no_provider_available', 'scheduled'].includes(status)) return 3;
  return 4;
}
