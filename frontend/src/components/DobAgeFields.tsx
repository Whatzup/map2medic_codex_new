import React from 'react';
import {ageFromDob, calendarDate} from '../../../shared/demographics';

export function DobAgeFields({dob, onDobChange, age = '', onAgeChange}: {
  dob: string; onDobChange: (value: string) => void; age?: string; onAgeChange?: (value: string) => void;
}) {
  const computed = dob ? ageFromDob(dob) : null;
  const input = 'w-full min-h-11 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 read-only:bg-slate-100';
  return <div className="space-y-2" data-demographic-dates>
    <div className="grid grid-cols-2 gap-3">
      <label className="block text-xs font-bold text-slate-700">Date of Birth
        <input aria-label="Date of Birth" type="date" max={calendarDate()} value={dob} onChange={event => {onDobChange(event.target.value); onAgeChange?.('');}} className={input}/>
      </label>
      <label className="block text-xs font-bold text-slate-700">Age (Years)
        <input aria-label="Age (Years)" type="number" min={0} max={130} value={dob ? computed ?? '' : age} readOnly={Boolean(dob) || !onAgeChange} onChange={event => onAgeChange?.(event.target.value)} className={input}/>
      </label>
    </div>
    {dob && computed === null && <p role="alert" className="text-xs text-red-800">Choose a valid date of birth that is not in the future.</p>}
  </div>;
}
