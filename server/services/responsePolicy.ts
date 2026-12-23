// HTTP and socket transports share the same role boundary. Never mutate an event shared by recipients.
const secrets = new Set(['otp','otpcode','startotp','visitotp','startserviceotp','completeserviceotp','checkoutotp','checkinotp','endserviceotp','completionotp','serviceotp']);
export function withoutVisitCodes(value: any): any {
  if (Array.isArray(value)) return value.map(withoutVisitCodes);
  if (!value || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([name])=>!secrets.has(name.replace(/_/g,'').toLowerCase()))
    .map(([name,item])=>[name,withoutVisitCodes(item)]));
}

const publicKeys = [
  'id','name','title','rating','reviewCount','experienceYears','yearsExperience',
  'avatar','profilePhotoUrl','completedVisits','hourlyRate','distanceKm','etaMinutes',
  'isAvailable','isDispatchEligible','dispatchMode','estimatedQueueStartAt','withinShiftWindow',
  'qualifications','bio','verificationStatus'
];
export function publicProvider(row:Record<string,any>|null) {
  if (!row) return null;
  const result:Record<string,unknown>={};
  for (const key of publicKeys) if (['string','number','boolean'].includes(typeof row[key])) result[key]=row[key];
  for (const key of ['skills','badges']) result[key]=Array.isArray(row[key])?row[key].filter((v:unknown)=>typeof v==='string'):[];
  return result;
}
