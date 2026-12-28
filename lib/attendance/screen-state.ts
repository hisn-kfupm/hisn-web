/** What an online event's QR screen shows (A-26, spec §7.12): exactly what GET /api/attend/screen answers. */
export type ScreenState =
  | {
      state: 'open'
      /** 8 digits */
      code: string
      /** the QR as an <svg> */
      qr: string
      /** when the code changes: ISO, UTC */
      nextAt: string
    }
  | { state: 'before' | 'ended' }

/** the code as it is read out and typed: 4 + 4 */
export const codeInGroups = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`
