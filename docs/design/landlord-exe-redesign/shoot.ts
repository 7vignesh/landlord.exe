// Quick screenshots for the redesign (not application code). Local dev server only.
//
//   npx tsx ./docs/design/landlord-exe-redesign/shoot.ts <stage> [--dark] [--widths=390,1440] name=/route ...
//
// Writes docs/design/landlord-exe-redesign/<stage>/<width>-<theme>-<name>.png and reports horizontal overflow.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const args = process.argv.slice(2)
const stage = args.shift()!
const dark = args.includes('--dark')
const widths = (args.find((a) => a.startsWith('--widths='))?.split('=')[1] ?? '390,1440').split(',').map(Number)
const pages = args.filter((a) => !a.startsWith('--')).map((a) => a.split('=') as [string, string])
const SITE = process.env.SITE ?? 'http://localhost:5173'
const out = join(import.meta.dirname, stage)
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const problems: string[] = []
for (const theme of dark ? ['light', 'dark'] : ['light']) {
  for (const width of widths) {
    const context = await browser.newContext({ baseURL: SITE, viewport: { width, height: width < 700 ? 844 : 900 }, colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' })
    await context.addInitScript((t) => localStorage.setItem('cleardeposit-theme', t), theme)
    const page = await context.newPage()
    for (const [name, route] of pages) {
      await page.goto(route)
      await page.waitForTimeout(900)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (overflow > 0) problems.push(`${width}px ${theme} ${name}: horizontal overflow ${overflow}px`)
      await page.screenshot({ path: join(out, `${width}-${theme}-${name}.png`), fullPage: true })
    }
    await context.close()
  }
}
await browser.close()
console.log(problems.length ? problems.join('\n') : 'no horizontal overflow')
