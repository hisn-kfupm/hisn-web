/** Text folded for Arabic-insensitive matching: no diacritics or tatweel, one alef, ة = ه, ى = ي, lower case, single spaces */
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
}
