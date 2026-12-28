// @vitest-environment node
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321')
vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-key')
vi.stubEnv('TOKEN_SECRET', 'local-test-secret-0123456789abcdef0123')
vi.stubEnv('EMAIL_TRANSPORT', 'smtp')
vi.stubEnv('SITE_URL', 'http://localhost:3000')
vi.stubEnv('CRON_SECRET', 'local-cron')

const { qrPng, qrSvg } = await import('@/lib/attendance/qr')
const { signToken, verifyToken } = await import('@/lib/tokens/sign')

/* A-25, spec §7.12: the personal check-in QR */
describe('qrPng', () => {
  const token = signToken({ kind: 'checkin', sub: '123456', ver: 3 })
  let image: PNG
  beforeAll(async () => {
    image = PNG.sync.read(await qrPng(token))
  })

  it('decodes to the token, which verifies as checkin with the registration id and version', () => {
    const read = jsQR(new Uint8ClampedArray(image.data), image.width, image.height)
    expect(read?.data).toBe(token)
    expect(verifyToken(read!.data, 'checkin')).toStrictEqual({ sub: '123456', ver: 3 })
    expect(verifyToken(read!.data, 'cancel')).toBeNull()
  })

  it('is square, and at least twice the 240 px it is shown at', () => {
    expect(image.width).toBe(image.height)
    expect(image.width).toBeGreaterThanOrEqual(480)
  })

  it('is dark on opaque white, with a quiet margin of at least 4 modules', () => {
    const at = (x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
    const WHITE = [255, 255, 255, 255]
    // down the diagonal, the first dark pixel is the corner of the finder pattern, which is 7 modules wide
    let start = 0
    while (at(start, start)[0] === 255) start++
    let end = start
    while (at(end, start)[0] !== 255) end++
    const quiet = Math.floor(((end - start) / 7) * 4)
    expect(start).toBeGreaterThanOrEqual(quiet)
    for (let i = 0; i < image.width; i++) {
      expect(at(i, quiet - 1)).toEqual(WHITE)
      expect(at(quiet - 1, i)).toEqual(WHITE)
      expect(at(i, image.height - quiet)).toEqual(WHITE)
      expect(at(image.width - quiet, i)).toEqual(WHITE)
    }
  })
})

describe('qrSvg', () => {
  it('is one svg that scales to its box, dark on white, without the token as text', async () => {
    const token = signToken({ kind: 'checkin', sub: '7', ver: 1 })
    const svg = await qrSvg(token)
    expect(svg.trim()).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"[^>]*>[^]*<\/svg>$/)
    expect(svg).not.toMatch(/<svg [^>]*\swidth=/)
    expect(svg).toContain('#ffffff')
    expect(svg).toContain('#000000')
    expect(svg).not.toContain(token)
  })
})
