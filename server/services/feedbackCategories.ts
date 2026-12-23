export const FEEDBACK_CATEGORIES = ['Booking Experience','App Speed','UI/Navigation','Payments','Other'] as const;
export function validateFeedbackCategories(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > FEEDBACK_CATEGORIES.length ||
    value.some(item => typeof item !== 'string' || !(FEEDBACK_CATEGORIES as readonly string[]).includes(item)))
    throw Error('Invalid feedback categories. Select one or more valid categories.');
  return [...new Set(value)] as string[];
}
export function readFeedbackCategories(value: unknown, legacy: unknown): string[] {
  let parsed = value;
  if(typeof value === 'string') {try {parsed=JSON.parse(value)} catch {parsed=null}}
  return Array.isArray(parsed) ? parsed.filter(item=>typeof item==='string') : typeof legacy==='string'&&legacy ? [legacy] : [];
}
