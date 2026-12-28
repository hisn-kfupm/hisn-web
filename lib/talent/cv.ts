/*
  What a CV file must be (A-11, spec §8.9): one PDF, 5 MB at most. Used by the browser as soon as a file is chosen, with
  the file's first bytes, and by the server before it makes an upload link. The storage bucket enforces the type and the
  size again.
*/

/** a new CV, or the one already on file */
export const CV_REQUIRED = true
export const CV_MAX_BYTES = 5_242_880

const PDF_START = [...'%PDF-'].map((c) => c.charCodeAt(0))

/** the string key of what is wrong with the file, or null; `firstBytes`, when given, must start with '%PDF-' */
export function cvProblem(file: { size: number; type: string }, firstBytes?: Uint8Array): 'talent.error.cv.size' | 'talent.error.cv.type' | null {
  if (file.type !== 'application/pdf') return 'talent.error.cv.type'
  // written so that a size that isn't a number is refused too
  if (!(file.size > 0 && file.size <= CV_MAX_BYTES)) return 'talent.error.cv.size'
  if (firstBytes && !PDF_START.every((byte, i) => firstBytes[i] === byte)) return 'talent.error.cv.type'
  return null
}
