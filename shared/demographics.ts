export const FAMILY_RELATIONSHIPS = ['Father', 'Mother', 'Spouse', 'Child', 'Other'] as const;
export type FamilyRelationship = typeof FAMILY_RELATIONSHIPS[number];

export function relationshipGender(value: unknown): 'Male' | 'Female' | null {
  const key = String(value ?? '').trim().toLowerCase();
  if (['father', 'son', 'brother', 'husband', 'grandfather'].includes(key)) return 'Male';
  if (['mother', 'daughter', 'sister', 'wife', 'grandmother'].includes(key)) return 'Female';
  return null;
}

export function familyRelationship(value: unknown): FamilyRelationship {
  const key = String(value ?? '').trim().toLowerCase();
  if (key === 'father') return 'Father';
  if (key === 'mother') return 'Mother';
  if (['spouse', 'husband', 'wife'].includes(key)) return 'Spouse';
  if (['child', 'son', 'daughter'].includes(key)) return 'Child';
  return 'Other';
}

export function calendarDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// MySQL DATE values are calendar dates, not UTC instants. Do not shift them with toISOString().
export function dateOnly(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : calendarDate(value);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  return null;
}

export function ageFromDob(value: unknown, now = new Date()): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0); date.setFullYear(year, month - 1, day); date.setHours(0, 0, 0, 0);
  if (year < 1 || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day || value > calendarDate(now)) return null;
  const age = now.getFullYear() - year - (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day) ? 1 : 0);
  return age >= 0 && age <= 130 ? age : null;
}

export function validatedDob(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (ageFromDob(value) === null) throw new Error('Invalid date of birth. Choose a real date that is not in the future and an age up to 130 years.');
  return value as string;
}

export function validatedAge(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Invalid age. Enter a whole number from 0 to 130.');
  const age = Number(value);
  if (!Number.isInteger(age) || age < 0 || age > 130) throw new Error('Invalid age. Enter a whole number from 0 to 130.');
  return age;
}
