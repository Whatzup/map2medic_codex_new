import type {Booking} from '../types/carex';
export function canEditVisitVitals(booking:Booking|null|undefined):boolean{
 return Boolean(booking?.checkinOtpVerifiedAt&&!booking.isCompletedByPatient&&['in_progress','service_started','awaiting_completion_confirmation'].includes(booking.status));
}
