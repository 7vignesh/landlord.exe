// Prints the demo report to A4 and rasterises each page (not application code).
// pdf-to-img is installed with `npm install --no-save pdf-to-img@4`, so it is not a project dependency.
//   npx tsx ./docs/design/landlord-exe-redesign/print-pages.ts <folder>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { pdf } from 'pdf-to-img'

const folder = join(import.meta.dirname, process.argv[2] ?? 'polish')
mkdirSync(folder, { recursive: true })
const SITE = process.env.SITE ?? 'http://localhost:5173'
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ baseURL: SITE, viewport: { width: 1280, height: 900 } })
await page.goto('/property/demo-unit-4b/report')
await page.getByTestId('report').waitFor()
await page.waitForTimeout(1500)
const file = join(folder, 'print-a4-report.pdf')
await page.pdf({ path: file, format: 'A4', printBackground: true })
await browser.close()
let n = 0
for await (const png of await pdf(file, { scale: 1.4 })) writeFileSync(join(folder, `print-a4-page-${++n}.png`), png)
console.log(`${n} pages`)
