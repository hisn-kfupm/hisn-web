import jsQR from 'jsqr'

/**
 * What a QR in the camera's frame says, or null (A-24; spec §7.12). Runs in the browser, so no frame leaves the
 * phone. `jsqr` rather than the browser's own reader: Safari on iPhone has none (BarcodeDetector).
 */
export function decodeQr(frame: ImageData): string | null {
  return jsQR(frame.data, frame.width, frame.height)?.data || null
}
