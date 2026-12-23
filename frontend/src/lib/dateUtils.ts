import {ageFromDob} from '../../../shared/demographics';
/**
 * Robust date parsing supporting:
 * - ISO formats (YYYY-MM-DD, YYYY/MM/DD, YYYY-MM-DDTHH:mm:ss.sssZ)
 * - European/Indian formats (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY)
 * - US formats (MM/DD/YYYY, MM-DD-YYYY)
 * - Pure 4-digit year (YYYY)
 */
export const parseFlexibleDate = (dobString?: string | null): Date | null => {
  if (!dobString || typeof dobString !== 'string') return null;
  const s = dobString.trim();
  if (!s) return null;

  // 1. Try ISO YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const isoMatch = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    const d = new Date(year, month, day);
    return !isNaN(d.getTime()) && d.getFullYear() === year && d.getMonth() === month && d.getDate() === day ? d : null;
  }

  // 2. Try DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY or MM/DD/YYYY
  const ddmmyyyyMatch = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (ddmmyyyyMatch) {
    const first = parseInt(ddmmyyyyMatch[1], 10);
    const second = parseInt(ddmmyyyyMatch[2], 10);
    const year = parseInt(ddmmyyyyMatch[3], 10);

    // If first > 12, it must be day
    let day = first;
    let month = second - 1;
    if (first <= 12 && second > 12) {
      // MM/DD/YYYY
      month = first - 1;
      day = second;
    }
    const d = new Date(year, month, day);
    return !isNaN(d.getTime()) && d.getFullYear() === year && d.getMonth() === month && d.getDate() === day ? d : null;
  }

  // 3. Try pure 4-digit year (e.g. 1990)
  const yearMatch = s.match(/^(\d{4})$/);
  if (yearMatch) {
    const year = parseInt(yearMatch[1], 10);
    return new Date(year, 0, 1);
  }

  // 4. Standard Date fallback
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return parsed;

  return null;
};

/**
 * Calculates accurate age in years based on the provided Date of Birth string.
 * Returns 0 if invalid or in the future.
 */
export const calculateAgeFromDob = (dobString?: string | null): number => {
  const birthDate = parseFlexibleDate(dobString);
  if (!birthDate) return 0;
  const dateOnly = `${birthDate.getFullYear()}-${String(birthDate.getMonth() + 1).padStart(2, '0')}-${String(birthDate.getDate()).padStart(2, '0')}`;
  return ageFromDob(dateOnly) ?? 0;
};

/**
 * Prefer a real DOB, including age zero for infants; otherwise use a recorded age.
 */
export const getDisplayAge = (
  dobString?: string | null,
  fallbackAge?: number | null,
  defaultAge = 0
): number => {
  if (dobString) {
    return calculateAgeFromDob(dobString);
  }
  if (typeof fallbackAge === 'number' && Number.isFinite(fallbackAge) && fallbackAge >= 0) {
    return fallbackAge;
  }
  return defaultAge;
};
