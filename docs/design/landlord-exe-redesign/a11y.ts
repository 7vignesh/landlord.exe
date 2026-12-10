// One-off accessibility scan with axe-core (WCAG 2.0/2.1/2.2 A and AA rules). Not application code.
// axe-core is installed with `npm install --no-save axe-core@4`, so it is not a project dependency.
//
//   npx tsx ./docs/design/landlord-exe-redesign/a11y.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium, type Page } from '@playwright/test'

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const SITE = process.env.SITE ?? 'http://localhost:5173'
const DEMO = '/property/demo-unit-4b'

type Step = { name: string; route: string; act?: (p: Page) => Promise<void> }
const steps: Step[] = [
  { name: 'landing', route: '/' },
  { name: 'signin', route: '/signin' },
  { name: 'baseline', route: `${DEMO}/baseline` },
  { name: 'evidence', route: `${DEMO}/evidence` },
  { name: 'moveout-compare', route: `${DEMO}/move-out`, act: async (p) => { await p.getByRole('button', { name: 'Compare' }).first().click(); await p.getByTestId('compare-slider').waitFor() } },
  { name: 'audit', route: `${DEMO}/audit` },
  { name: 'report', route: `${DEMO}/report` },
  { name: 'share-demo', route: '/share/demo' },
  { name: 'share-invalid', route: '/share/this-link-does-not-exist-0000000000', act: async (p) => { await p.getByTestId('share-error').waitFor({ timeout: 30_000 }) } },
  { name: 'verify-result', route: '/verify', act: async (p) => { await p.getByRole('button', { name: 'genuine sample' }).click(); await p.getByTestId('verify-result').waitFor() } },
  { name: 'not-found', route: '/no-such-page' },
  { name: 'capture-dialog', route: `${DEMO}/baseline`, act: async (p) => { await p.getByRole('button', { name: 'Take a new photo', exact: true }).click(); await p.getByRole('dialog').waitFor() } },
  { name: 'import-dialog', route: `${DEMO}/baseline`, act: async (p) => { await p.getByRole('button', { name: 'Import older photos', exact: true }).click(); await p.getByRole('dialog').waitFor() } },
  { name: 'purge-dialog', route: `${DEMO}/audit`, act: async (p) => { await p.getByRole('button', { name: /Purge All Property Evidence/i }).click(); await p.getByRole('dialog').waitFor() } },
]

const browser = await chromium.launch({ channel: 'msedge' })
const lines: string[] = []
let total = 0
for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ baseURL: SITE, viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' })
    await context.addInitScript((t) => localStorage.setItem('cleardeposit-theme', t), theme)
    const page = await context.newPage()
    for (const s of steps) {
      await page.goto(s.route)
      await page.waitForTimeout(700)
      if (s.act) await s.act(page)
      await page.waitForTimeout(300)
      await page.addScriptTag({ content: axeSource })
      const violations = await page.evaluate(async () => {
        // @ts-expect-error injected
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
        return r.violations.map((v: { id: string; impact: string; nodes: { target: string[]; failureSummary: string }[] }) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(' ')} :: ${n.failureSummary.split('\n').slice(1, 2).join('')}`), count: v.nodes.length }))
      })
      total += violations.length
      for (const v of violations) lines.push(`${theme} ${width} ${s.name}: ${v.id} (${v.impact}, ${v.count} nodes)\n    ${v.nodes.join('\n    ')}`)
    }
    await context.close()
  }
}
await browser.close()
const report = total ? lines.join('\n') : 'axe: no WCAG A/AA violations on any scanned screen'
writeFileSync(join(import.meta.dirname, 'a11y-results.txt'), report + '\n')
console.log(report)
