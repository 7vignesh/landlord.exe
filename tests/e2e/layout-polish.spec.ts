import { expect, test, type Page } from '@playwright/test'

/**
 * Regression checks for the final polish pass, on the zero-login demo (synthetic, in-browser data only).
 * Runs in both projects; each test sets the narrow widths it is about.
 */
const DEMO = '/property/demo-unit-4b'
const NARROW = [320, 360, 390, 430]

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

test.describe('narrow phones', () => {
  for (const width of NARROW) {
    test(`${width}px: stepper labels stay on one line, rooms strip shows it scrolls, no overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`${DEMO}/audit`)
      const nav = page.getByRole('navigation', { name: 'Property sections' })
      await expect(nav).toBeVisible()
      for (const name of ['Move-in', 'Move-out', 'Deductions', 'Report']) {
        const label = nav.getByText(name, { exact: true }).first()
        const box = await label.boundingBox()
        // One line of 11–12px text is under 20px tall; a broken word would be at least two lines.
        expect(box!.height, `${name} label wraps at ${width}px`).toBeLessThan(20)
      }
      // Accessible names still match the visible labels.
      await expect(nav.getByRole('link', { name: /Deductions/ })).toBeVisible()
      await noOverflow(page)

      await page.goto(`${DEMO}/baseline`)
      const strip = page.getByRole('tablist', { name: 'Rooms' })
      await expect(strip).toBeVisible()
      const scrolls = await strip.evaluate((el) => el.scrollWidth > el.clientWidth)
      if (scrolls) await expect(strip).toHaveAttribute('data-more-end', '')
      await noOverflow(page)
    })
  }

  test('320px: brand mark keeps an accessible product name', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto('/')
    const home = page.getByRole('link', { name: 'landlord.exe home' })
    await expect(home).toBeVisible()
    const box = await home.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
  })

  test('320px: Verify headings break between words only', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto('/verify')
    await page.getByRole('button', { name: 'genuine sample' }).click()
    const result = page.getByTestId('verify-result')
    await expect(result).toBeVisible({ timeout: 30_000 })
    const breakAll = await result.evaluate((el) => [...el.querySelectorAll('h2, h3')].filter((h) => getComputedStyle(h).wordBreak === 'break-all').length)
    expect(breakAll).toBe(0)
    await noOverflow(page)
  })

  test('320px: claim figures are never truncated', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(`${DEMO}/audit`)
    await expect(page.getByTestId('summary-bar')).toBeVisible()
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="claim-card"] dd, [data-testid="summary-bar"] dd')].filter((d) => (d as HTMLElement).scrollWidth > (d as HTMLElement).clientWidth + 1).length,
    )
    expect(clipped).toBe(0)
  })
})

test('the deductions receipt does not stick under the site header while scrolling', async ({ page }) => {
  await page.goto(`${DEMO}/audit`)
  await expect(page.getByTestId('summary-bar')).toBeVisible()
  await page.mouse.wheel(0, 1600)
  await page.waitForTimeout(300)
  const overlap = await page.evaluate(() => {
    const header = document.querySelector('header')!.getBoundingClientRect()
    const bar = document.querySelector('[data-testid="summary-bar"]')!.getBoundingClientRect()
    return bar.bottom > header.top && bar.top < header.bottom
  })
  expect(overlap).toBe(false)
})

test('comparison mode controls sit outside the photograph', async ({ page }) => {
  await page.goto(`${DEMO}/move-out`)
  await page.getByRole('button', { name: 'Compare' }).first().click()
  const slider = page.getByTestId('compare-slider')
  await expect(slider).toBeVisible()
  for (const mode of ['Before/After Slider', 'Ghost Overlay', 'Side-by-Side']) {
    const button = page.getByRole('button', { name: mode })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    const group = page.getByRole('group', { name: 'Inspection mode' })
    const photo = mode === 'Ghost Overlay' ? page.getByTestId('inspection-ghost') : mode === 'Before/After Slider' ? slider : page.getByRole('img', { name: /Move-in$/ }).first()
    const g = (await group.boundingBox())!
    const p = (await photo.boundingBox())!
    expect(g.y, `${mode}: controls overlap the photo`).toBeGreaterThanOrEqual(p.y + p.height - 1)
  }
  // Keyboard still drives the slider and the opacity control.
  await page.getByRole('button', { name: 'Before/After Slider' }).click()
  const handle = page.getByRole('slider', { name: 'Compare Move-in and Move-out photos' })
  await handle.focus()
  await page.keyboard.press('End')
  await expect(handle).toHaveAttribute('aria-valuenow', '100')
  await page.getByRole('button', { name: 'Ghost Overlay' }).click()
  await expect(page.getByRole('slider', { name: 'Inspection ghost opacity' })).toBeVisible()
})

test('disabled "Save note" reads as unavailable and says why', async ({ page }) => {
  await page.goto(`${DEMO}/move-out`)
  await page.getByRole('button', { name: 'Compare' }).first().click()
  const save = page.getByRole('button', { name: 'Save note' })
  await expect(save).toBeDisabled()
  await expect(page.getByText('No unsaved changes')).toBeVisible()
  const opacity = await save.evaluate((el) => getComputedStyle(el).opacity)
  expect(opacity).toBe('1')
  await page.getByLabel('Condition note').fill('Changed note')
  await expect(save).toBeEnabled()
  await expect(page.getByText('No unsaved changes')).toHaveCount(0)
})

test('demo report and shared demo report say the evidence is synthetic and browser-local', async ({ page }) => {
  for (const route of [`${DEMO}/report`, '/share/demo']) {
    await page.goto(route)
    const report = page.getByTestId('report')
    await expect(report).toBeVisible()
    await expect(report.getByTestId('r-demo-processing')).toContainText('nothing was uploaded, stored on a server or sent to a time authority')
    await expect(report).not.toContainText('checked again by the server')
    await expect(report).not.toContainText('Live Capture (RFC 3161 timestamped)')
  }
})

test('landing: deposit-specific supporting copy, demo CTA and no-account note', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: "Your landlord's maths isn't mathing." })).toBeVisible()
  await expect(page.getByText('Protect your rental deposit. Keep the evidence, question the deductions and know where your money went.')).toBeVisible()
  await expect(page.getByTestId('launch-demo')).toBeVisible()
  await expect(page.getByText(/No account needed/)).toBeVisible()
  await expect(page.getByTestId('hero-refund')).toBeVisible()
})
