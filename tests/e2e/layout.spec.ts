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
