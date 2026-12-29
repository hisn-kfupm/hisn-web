import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'

/*
  Every email, the sign-in code included, fits any phone with nothing cut off and no sideways scroll. It runs in Chromium
  and in WebKit, the engine of every mail app on an iPhone (playwright.config.ts): WebKit ignores a max-width in % on a
  table, so an email that fitted in Chromium was cut off there. Mail apps also change or drop some of our CSS.
*/
let emails: Record<string, string>
test.beforeAll(() => {
  emails = JSON.parse(execFileSync('npx', ['tsx', 'tests/e2e/helpers/render-emails.tsx'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
  expect(Object.keys(emails).length).toBeGreaterThanOrEqual(22)
})

const without = (html: string, property: string) => html.replace(new RegExp(`([";]\\s*)${property}:[^;"]*;?`, 'g'), '$1')
/** as Gmail shows an email: only what is inside <body>, in a left-to-right page of its own */
const inGmail = (html: string) => `<!doctype html><html><body style="margin:0"><div>${/<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1]}</div></body></html>`
const APPS: Record<string, (html: string) => string> = {
  'as sent': (html) => html,
  'in Gmail': inGmail,
  'without max-width': (html) => inGmail(without(html, 'max-width')),
}

async function show(page: Page, html: string) {
  await page.setContent(html)
  await expect.poll(() => page.locator('img[src*="/email/header-"]').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1680)
}

/** what is outside the screen, and the band's picture beside the card it is on */
const measure = () => {
  const box = (el: Element) => el.getBoundingClientRect()
  const outside: string[] = []
  const check = (what: string, { left, right }: DOMRect) => {
    if (left < -0.5 || right > innerWidth + 0.5) outside.push(`${what}: ${Math.round(left)} to ${Math.round(right)}`)
  }
  // all but the line shown in the inbox, which is hidden
  const hidden = document.querySelector('[data-skip-in-text]')
  for (const el of document.querySelectorAll('body *')) if (!hidden?.contains(el)) check(el.tagName, box(el))
  // the text itself: it can stick out of the element it is in
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const node = texts.currentNode
    if (hidden?.contains(node) || !node.textContent!.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const line of range.getClientRects()) check(node.textContent!.trim().slice(0, 30), line)
  }
  const band = document.querySelector('img[src*="/email/header-"]')!
  const [picture, cell] = [box(band), box(band.closest('td')!)]
  return {
    outside,
    scroll: document.documentElement.scrollWidth,
    picture: { left: picture.left - cell.left, right: cell.right - picture.right, width: picture.width, ratio: picture.width / picture.height },
  }
}

test.beforeEach(({ page }) => page.route('**/*', (route) => {
  const { pathname } = new URL(route.request().url())
  return pathname.startsWith('/email/') ? route.fulfill({ path: `public${pathname}` }) : route.abort()
}))

for (const width of [320, 375, 430]) {
  for (const [app, change] of Object.entries(APPS)) {
    test(`every email fits a ${width} px phone, ${app}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      for (const [name, html] of Object.entries(emails)) {
        await show(page, change(html))
        const { outside, scroll, picture } = await page.evaluate(measure)
        expect.soft(outside, name).toEqual([])
        expect.soft(scroll, name).toBe(width)
        // the band's picture covers its card from side to side, at its own proportions, and uses the screen
        expect.soft([picture.left, picture.right], name).toEqual([0, 0])
        expect.soft(picture.ratio, name).toBeCloseTo(560 / 130, 1)
        expect.soft(picture.width, name).toBeGreaterThanOrEqual(width - 2 * 12 - 2 - 0.5)
      }
    })
  }
}

test('every email is 560 px wide in the middle of a computer screen', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 844 })
  for (const [name, html] of Object.entries(emails)) {
    await show(page, html)
    const { left, right } = await page.locator('img[src*="/email/header-"]').evaluate((img) => {
      const box = img.getBoundingClientRect()
      return { left: box.left, right: innerWidth - box.right }
    })
    expect.soft([left, right], name).toEqual([221, 221]) // 560 with the card's 1 px border
  }
})
