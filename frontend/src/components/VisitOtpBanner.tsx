import React from 'react';

export function VisitOtpBanner({code,purpose}:{code?:string|null;purpose:'checkin'|'completion'}) {
  if(!code)return null;
  return <section data-testid="top-visit-otp" role="status" className="sticky top-0 z-40 shrink-0 bg-teal-950 text-white px-4 py-3 border-b border-teal-400 shadow-lg flex items-center justify-between gap-3" style={{paddingTop:'max(12px,env(safe-area-inset-top))'}}>
    <div><h2 className="font-bold text-sm">{purpose==='checkin'?'Check-in OTP':'Completion OTP'}</h2>
      <p className="text-xs text-teal-100">{purpose==='checkin'?'Share with your provider to begin care.':'Share after treatment so your provider can confirm completion.'}</p></div>
    <strong className="font-mono text-2xl tracking-[.22em] shrink-0" aria-label={purpose==='checkin'?'Check-in code':'Completion code'}>{code}</strong>
  </section>;
}
