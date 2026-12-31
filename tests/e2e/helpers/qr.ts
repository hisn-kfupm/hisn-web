import { expect, type Locator } from '@playwright/test'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'

/** what a QR in a PNG says, as a scanner reads it (A-25) */
export function readQr(png: Buffer): string {
  const image = PNG.sync.read(png)
  const read = jsQR(new Uint8ClampedArray(image.data), image.width, image.height)
  if (!read) throw new Error('no readable QR in the image')
  return read.data
}

/**
 * What the QR on a page says. While the page streams in, React replaces the block that is already on the screen with an
 * identical copy, and a screenshot fails if that happens while it is taken: so it is taken again until one is read.
 */
export async function scanQr(qr: Locator): Promise<string> {
  let says = ''
  await expect(async () => {
    says = readQr(await qr.screenshot({ timeout: 5_000 }))
  }).toPass({ timeout: 15_000 })
  return says
}

/** a signed token's payload; its signature is checked in the unit and database tests (lib/tokens is server-only) */
export function payloadOf(token: string): unknown {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'))
}
