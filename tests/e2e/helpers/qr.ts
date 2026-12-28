import jsQR from 'jsqr'
import { PNG } from 'pngjs'

/** what a QR in a PNG says, as a scanner reads it (A-25) */
export function readQr(png: Buffer): string {
  const image = PNG.sync.read(png)
  const read = jsQR(new Uint8ClampedArray(image.data), image.width, image.height)
  if (!read) throw new Error('no readable QR in the image')
  return read.data
}

/** a signed token's payload; its signature is checked in the unit and database tests (lib/tokens is server-only) */
export function payloadOf(token: string): unknown {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'))
}
