export function stage(value:unknown) {
 const key=String(value||'').trim().toLowerCase();
 const aliases:Record<string,string>={assigned:'accepted',confirmed:'accepted',en_route:'enroute',on_the_way:'enroute',arriving:'arrived',service_started:'in_progress',awaiting_completion_confirmation:'in_progress'};
 return Object.hasOwn(aliases,key)?aliases[key]:key;
}
export function canProgress(before:unknown,after:unknown) {
 const from=stage(before), to=stage(after);
 if(from===to) return ['accepted','enroute','arrived','in_progress','awaiting_completion_confirmation'].includes(from);
 return (from==='accepted'&&to==='enroute')||(from==='enroute'&&to==='arrived');
}
export function validVisitCode(expected:unknown, supplied:unknown) {
 return typeof supplied==='string' && /^\d{4}$/.test(supplied) && supplied===String(expected??'');
}

const ACTIVE_VISIT_STATUSES = [
  'requested',
  'confirmed',
  'searching',
  'assigning',
  'awaiting_provider_approval',
  'reassigning',
  'accepted',
  'assigned',
  'enroute',
  'en_route',
  'on_the_way',
  'arrived',
  'arriving',
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
];
export const ACTIVE_VISIT_SQL_LIST = ACTIVE_VISIT_STATUSES.map((s) => `'${s}'`).join(', ');

export function clinicalWriteError(visit:Record<string,any>):string|null{
 if(!visit.checkin_otp_verified_at)return 'Verify the Check-in OTP before recording clinical chart or vitals';
 if(Boolean(Number(visit.is_completed_by_patient)))return 'The patient has confirmed completion. Clinical chart and vitals are read-only.';
 if(stage(visit.status)!=='in_progress')return 'Clinical records can only be edited during an active checked-in visit';
 return null;
}
