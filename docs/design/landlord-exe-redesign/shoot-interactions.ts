// Screenshots that need clicks (not application code). Local dev server only.
//
//   npx tsx ./docs/design/landlord-exe-redesign/shoot-interactions.ts <stage> [--widths=390,1440]
//
// Move-out inspection in all three modes, Verify with both sample bundles, the landlord share view,
// an invalid share link, the 404 page, and the report printed to A4 (PDF plus a print-media screenshot).
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Page } from '@playwright/test'

const args = process.argv.slice(2)
const stage = args.shift()!
const widths = (args.find((a) => a.startsWith('--widths='))?.split('=')[1] ?? '390,1440').split(',').map(Number)
const SITE = process.env.SITE ?? 'http://localhost:5173'
const DEMO = '/property/demo-unit-4b'
const out = join(import.meta.dirname, stage)
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const problems: string[] = []

async function shot(page: Page, file: string) {
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (overflow > 0) problems.push(`${file}: horizontal overflow ${overflow}px`)
  await page.screenshot({ path: join(out, `${file}.png`), fullPage: true })
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of widths) {
    const context = await browser.newContext({ baseURL: SITE, viewport: { width, height: width < 700 ? 844 : 900 }, colorScheme: theme, reducedMotion: 'reduce' })
    await context.addInitScript((t) => localStorage.setItem('cleardeposit-theme', t), theme)
    const page = await context.newPage()
    const p = `${width}-${theme}`

    await page.goto(`${DEMO}/move-out`)
    await page.getByRole('button', { name: 'Compare' }).first().click()
    await page.getByTestId('compare-slider').waitFor()
    await page.getByTestId('compare-slider').scrollIntoViewIfNeeded()
    await shot(page, `${p}-moveout-slider`)
    await page.getByRole('button', { name: 'Ghost Overlay' }).click()
    await shot(page, `${p}-moveout-ghost`)
    await page.getByRole('button', { name: 'Side-by-Side' }).click()
    await shot(page, `${p}-moveout-side`)

    await page.goto('/verify')
    await page.getByRole('button', { name: 'genuine sample' }).click()
    await page.getByTestId('verify-result').waitFor()
    await shot(page, `${p}-verify-demonstration`)
    await page.getByRole('button', { name: 'tampered sample' }).click()
    await page.getByText('Changed or damaged').first().waitFor()
    await shot(page, `${p}-verify-tampered`)

    await page.goto('/share/demo')
    await page.getByTestId('report').waitFor()
    await shot(page, `${p}-share-demo`)
    await page.goto('/share/this-link-does-not-exist-0000000000')
    await page.getByTestId('share-error').waitFor({ timeout: 30_000 })
    await shot(page, `${p}-share-invalid`)

    await page.goto('/no-such-page')
    await shot(page, `${p}-not-found`)

    await page.goto(`${DEMO}/report`)
    await page.getByTestId('report').waitFor()
    await shot(page, `${p}-report`)
    if (theme === 'light' && width === widths[widths.length - 1]) {
      await page.emulateMedia({ media: 'print' })
      await page.screenshot({ path: join(out, `print-a4-report.png`), fullPage: true })
      await page.pdf({ path: join(out, 'print-a4-report.pdf'), format: 'A4', printBackground: true })
      await page.emulateMedia({ media: 'screen' })
    }
    await context.close()
  }
}
await browser.close()
console.log(problems.length ? problems.join('\n') : 'no horizontal overflow')
