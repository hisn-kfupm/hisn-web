import { expect, test } from '@playwright/test'

/* Sizes that only a real browser can measure. */

for (const width of [1024, 1280, 1600]) {
  test(`the talent band's photo is as tall as the dark block beside it, ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/ar')
    const band = page.getByTestId('talent').filter({ visible: true })
    const heights = () =>
      band.evaluate((el) => {
        const [photo, block] = [el.querySelector('.photo')!, el.querySelector('.on-dark')!].map((x) => x.getBoundingClientRect())
        return { top: Math.round(photo.top - block.top), bottom: Math.round(photo.bottom - block.bottom), width: Math.round(photo.width - block.width) }
      })
    await expect.poll(heights).toEqual({ top: 0, bottom: 0, width: 0 })
  })
}

for (const width of [320, 390]) {
  test(`the footer fits a ${width} px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/ar')
    const footer = page.getByRole('contentinfo').filter({ visible: true })
    await expect(footer.getByRole('img', { name: /عمادة شؤون الطلاب/ })).toBeVisible()
    const outside = await footer.evaluate((el) =>
      [...el.querySelectorAll('.wrap :is(p, a, img, svg)')].filter((x) => {
        const box = x.getBoundingClientRect()
        return box.left < 0 || box.right > innerWidth
      }).length,
    )
    expect(outside).toBe(0)
  })
}

for (const width of [320, 1280]) {
  test(`the old photo credits address opens the credits on the privacy page, which fit ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/credits')
    await expect(page).toHaveURL((url) => url.pathname === '/ar/privacy' && url.hash === '#privacy-credits')
    const credits = page.locator('#privacy-credits').filter({ visible: true })
    await expect(credits).toHaveAttribute('open')
    await expect(credits.getByText('مصادر الصور', { exact: true })).toBeInViewport()
    await expect(credits.locator('[data-credit]').first()).toBeInViewport()
    const outside = await credits.evaluate((el) =>
      [...el.querySelectorAll('p, li, a')].filter((x) => {
        const box = x.getBoundingClientRect()
        return box.left < 0 || box.right > innerWidth
      }).length,
    )
    expect(outside).toBe(0)
  })
}

test('the photo credits on the privacy page are one closed line that the keyboard opens and closes', async ({ page }) => {
  await page.goto('/ar/privacy')
  const credits = page.locator('#privacy-credits').filter({ visible: true })
  const line = credits.getByText('مصادر الصور', { exact: true })
  const first = credits.locator('[data-credit]').first()
  await expect(line).toBeVisible()
  await expect(first).toBeHidden()
  await line.focus()
  await page.keyboard.press('Enter')
  await expect(first).toBeVisible()
  await page.keyboard.press('Space')
  await expect(first).toBeHidden()
})
