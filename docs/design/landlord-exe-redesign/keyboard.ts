// Keyboard probe (not application code): tabs through key screens and records each stop's name and whether a
// visible focus indicator (outline or box-shadow ring) is drawn.
//   npx tsx ./docs/design/landlord-exe-redesign/keyboard.ts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const SITE = process.env.SITE ?? 'http://localhost:5173'
const routes = ['/', '/property/demo-unit-4b/baseline', '/property/demo-unit-4b/audit', '/verify', '/no-such-page']
const browser = await chromium.launch({ channel: 'msedge' })
const out: string[] = []
let missing = 0
for (const width of [390, 1280]) {
  const page = await browser.newPage({ baseURL: SITE, viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  for (const route of routes) {
    await page.goto(route)
    await page.waitForTimeout(700)
    out.push(`\n## ${width}px ${route}`)
    for (let i = 0; i < 18; i++) {
      await page.keyboard.press('Tab')
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return null
        const s = getComputedStyle(el)
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none')
        const r = el.getBoundingClientRect()
        const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 60)
        return { name, tag: el.tagName.toLowerCase(), ring, size: `${Math.round(r.width)}x${Math.round(r.height)}` }
      })
      if (!info) break
      if (!info.ring) missing++
      out.push(`${String(i + 1).padStart(2)}. ${info.tag} "${info.name}" ${info.size}${info.ring ? '' : '  <-- NO VISIBLE FOCUS'}`)
    }
  }
  await page.close()
}
await browser.close()
out.unshift(`Stops without a visible focus indicator: ${missing}`)
writeFileSync(join(import.meta.dirname, 'keyboard-results.txt'), out.join('\n') + '\n')
console.log(out.slice(0, 1).join('\n'), '\n', out.filter((l) => l.includes('NO VISIBLE')).join('\n'))
