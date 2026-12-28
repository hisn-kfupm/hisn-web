import 'server-only'
import QRCode from 'qrcode'

/*
  QR codes for attendance (spec §7.12): a person's own check-in code, on the account page (SVG) and in emails (PNG),
  and later an online event's screen (A-26). Black on white with the standard quiet margin, so a phone camera reads
  them whatever is behind them.
*/

const OPTIONS = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } } as const

/** an <svg> with a viewBox and no width or height: it fills the box it is put in */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { ...OPTIONS, type: 'svg' })
}

/** whole pixels per module, and large enough to stay sharp at 240 px on a phone's dense screen */
export async function qrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, { ...OPTIONS, type: 'png', scale: 12 })
}
