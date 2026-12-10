// Browser smoke test for the demo (no login) and public routes. Uses the installed Edge or Chrome,
// so nothing is downloaded. It never creates accounts.
//
//   node scripts/smoke.mjs [baseUrl]        (default http://localhost:5173)
//
// Fails (exit 1) on any console error, uncaught page error, failed same-origin request, or
// horizontal overflow at 390x844. Screenshots go to .smoke/ (git-ignored).
import { mkdirSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://localhost:5173'
const outDir = '.smoke'
mkdirSync(outDir, { recursive: true })

const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
]
const executablePath = candidates.find((p) => existsSync(p))
if (!executablePath) throw new Error('No Edge or Chrome found')

const problems = []
// The one 404 a smoke run triggers on purpose: an invalid landlord share token.
const EXPECTED_404 = /\/api\/share\/some-real-looking-token$/
const log = (msg) => console.log(msg)
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const browser = await chromium.launch({ executablePath, headless: true })

async function run(name, viewport, steps, options = {}) {
  const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'], ...options })
  const page = await context.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      const text = m.text()
      // The camera is not available headlessly; that is handled in the UI.
      if (/getUserMedia|NotAllowedError|NotFoundError/.test(text)) return
      // The invalid-share-link check expects the server's 404.
      if (/status of 404/.test(text) && EXPECTED_404.test(m.location()?.url ?? '')) return
      problems.push(`[${name}] console.${m.type()}: ${text}`)
    }
  })
  page.on('pageerror', (e) => problems.push(`[${name}] pageerror: ${e.message}`))
  page.on('requestfailed', (r) => {
    // ERR_ABORTED is the browser cancelling a request because the test navigated away.
    if (r.url().startsWith(base) && r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`[${name}] request failed: ${r.url()} ${r.failure()?.errorText}`)
  })
  page.on('response', (r) => {
    if (r.url().startsWith(base) && r.status() >= 400 && !EXPECTED_404.test(r.url())) problems.push(`[${name}] HTTP ${r.status()}: ${r.url()}`)
  })
  try {
    await steps(page, async (label) => {
      await page.screenshot({ path: `${outDir}/${name}-${label}.png`, fullPage: true })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (overflow > 1) problems.push(`[${name}] horizontal overflow of ${overflow}px on "${label}"`)
    })
    log(`ok   ${name}`)
  } catch (e) {
    problems.push(`[${name}] ${e.message.split('\n')[0]}`)
    await page.screenshot({ path: `${outDir}/${name}-FAILED.png`, fullPage: true }).catch(() => {})
  }
  await context.close()
}

async function tour(page, shot) {
  await page.goto(base)
  await page.getByRole('heading', { level: 1 }).waitFor()
  await page.getByText('Protect your rental deposit. Keep the evidence, question the deductions and know where your money went.').waitFor()
  await shot('01-landing')

  // 1-click demo, no login wall
  await page.getByTestId('launch-demo').click()
  await page.waitForURL('**/property/demo-unit-4b/baseline')
  await page.getByTestId('documents-panel').waitFor()
  if ((await page.getByTestId('fixture-card').count()) < 1) throw new Error('no fixture cards in the demo baseline')
  await shot('02-baseline')

  // Tier 2 badge on the bathroom photo
  await page.getByRole('tab', { name: /Bathroom/ }).click()
  await page.getByText('Retroactive / Self-Reported EXIF').first().waitFor()
  await shot('03-baseline-bathroom-tier2')

  // Tier 1 live capture with an uploaded photo (the TSA may or may not be reachable: both end states are valid)
  await page.getByRole('button', { name: 'Take a new photo', exact: true }).click()
  await page.locator('#live-file').setInputFiles({ name: 'kitchen.png', mimeType: 'image/png', buffer: PNG_1PX })
  await page.getByLabel('What is shown (fixture)').fill('Smoke test fixture')
  await page.getByRole('button', { name: 'Save photo' }).click()
  await page.getByTestId('capture-result').waitFor({ timeout: 30000 })
  await shot('04-live-capture-result')
  await page.getByRole('button', { name: 'Done' }).click()

  // Tier 2 import with a PNG that has no EXIF: needs a manual date
  await page.getByRole('button', { name: 'Import older photos', exact: true }).click()
  await page.locator('#retro-files').setInputFiles({ name: 'camera-roll.png', mimeType: 'image/png', buffer: PNG_1PX })
  await page.getByTestId('retro-draft').waitFor()
  await page.getByText('No capture date in this file').waitFor()
  const importBtn = page.getByRole('button', { name: /^Import 1 photo/ })
  if (!(await importBtn.isDisabled())) throw new Error('import should be blocked until a date is entered')
  await page.getByLabel(/No capture date in this file/).fill('2023-08-30')
  await shot('05-retro-import')
  await importBtn.click()
  await page.getByTestId('import-result').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()

  // Move-out: ghost overlay + slider
  await page.getByRole('link', { name: /^Move-out/ }).first().click()
  await page.waitForURL('**/move-out')
  await page.getByRole('button', { name: /Compare/ }).first().click()
  const slider = page.getByRole('slider', { name: /Compare Move-in and Move-out/ })
  await slider.waitFor()
  await slider.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  const now = await slider.getAttribute('aria-valuenow')
  if (now !== '62') throw new Error(`slider value after keys was ${now}, expected 62`)
  await shot('06-moveout-compare')

  await page.getByRole('button', { name: 'Retake' }).first().click()
  await page.getByTestId('ghost-capture').waitFor()
  const overlay = page.getByTestId('ghost-overlay')
  const op0 = await overlay.evaluate((el) => getComputedStyle(el).opacity)
  if (op0 !== '0.4') throw new Error(`default ghost opacity ${op0}`)
  const thumb = page.getByRole('slider', { name: 'Ghost overlay opacity' })
  await thumb.focus()
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowRight')
  const max = await thumb.getAttribute('aria-valuenow')
  if (max !== '85') throw new Error(`ghost opacity capped at ${max}, expected 85`)
  await page.locator('[data-testid="ghost-file"]').setInputFiles({ name: 'moveout.png', mimeType: 'image/png', buffer: PNG_1PX })
  await shot('07-ghost-overlay')
  await page.getByRole('button', { name: 'Use this photo' }).click()
  await page.getByTestId('pair-panel').waitFor({ timeout: 30000 })
  await shot('08-moveout-pair')

  // Deductions
  await page.getByRole('link', { name: /^Deductions/ }).first().click()
  await page.waitForURL('**/audit')
  await page.getByTestId('summary-bar').waitFor()
  const t = async (id) => (await page.getByTestId(id).innerText()).replace(/\s/g, '')
  const figures = { deposit: await t('stat-deposit'), claimed: await t('stat-claimed'), supported: await t('stat-supported'), refund: await t('stat-refund') }
  const expected = { deposit: '₹1,20,000', claimed: '₹55,650', supported: '₹11,550', refund: '₹94,950to₹1,08,450' }
  if (JSON.stringify(figures) !== JSON.stringify(expected)) throw new Error(`audit figures ${JSON.stringify(figures)}`)
  for (const label of ['Supported by what was provided', 'Supported after an age adjustment', 'Move-in record shows this already', 'Past its assumed useful life', 'Waiting for an itemized invoice']) {
    await page.getByText(label, { exact: true }).first().waitFor()
  }
  await shot('09-audit')

  // Add a claim and watch the totals move
  await page.getByRole('button', { name: 'Add claim' }).click()
  await page.getByLabel('What is the charge for?').fill('Smoke test repair')
  await page.getByLabel('Amount claimed (₹)').fill('500')
  await page.getByRole('button', { name: 'Add claim and audit' }).click()
  await page.getByText('Smoke test repair').waitFor()
  if ((await t('stat-claimed')) !== '₹56,150') throw new Error('claimed total did not update to ₹56,150')

  // Itemization drawer for the painting claim
  await page.getByTestId('claim-card').filter({ hasText: 'Repainting living room and bedroom' }).getByRole('button', { name: 'Request itemization' }).click()
  const message = await page.getByTestId('itemization-message').inputValue()
  if (!message.includes('Repainting living room and bedroom (₹18,000)') || !message.includes('invoice')) throw new Error('itemization message missing painting claim')
  await page.getByRole('button', { name: 'Copy message' }).click()
  await page.getByText('Copied').first().waitFor()
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  if (clip.replace(/\r\n/g, '\n') !== message.replace(/\r\n/g, '\n')) throw new Error('clipboard text differs from the message')
  await shot('10-itemization')
  await page.keyboard.press('Escape')

  // Report
  await page.getByTestId('open-report').click()
  await page.waitForURL('**/report')
  await page.getByTestId('report').waitFor()
  if ((await t('r-final-refund')) !== '₹1,07,950') throw new Error(`refund ${await t('r-final-refund')}`)
  await shot('11-report')
  const status = await page.getByTestId('share-status-label').innerText()
  if (status !== 'No acknowledgement recorded. Link shared by tenant (self-logged, UTC)') throw new Error(`share status was "${status}"`)
  await page.emulateMedia({ media: 'print' })
  const navHidden = await page.evaluate(() => [...document.querySelectorAll('nav')].every((n) => !n.checkVisibility()))
  if (!navHidden) throw new Error('navigation is visible in print')
  await page.pdf({ path: `${outDir}/report.pdf`, format: 'A4', printBackground: true })
  await page.emulateMedia({ media: 'screen' })

  // Purge
  await page.getByRole('link', { name: /^Deductions/ }).first().click()
  await page.getByRole('button', { name: 'Purge All Property Evidence' }).click()
  const confirm = page.getByRole('button', { name: /Purge evidence/ })
  if (!(await confirm.isDisabled())) throw new Error('purge should need the typed word')
  await page.getByLabel(/Type PURGE/).fill('PURGE')
  await confirm.click()
  await page.getByTestId('purge-receipt').waitFor()
  await shot('12-purged')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByText('0 photos held for this property').waitFor()

  // Landlord share page (demo token)
  await page.goto(`${base}/share/demo`)
  await page.getByTestId('report').waitFor()
  await shot('13-share')

  // Verify page: both samples, checked locally
  await page.goto(`${base}/verify`)
  await page.getByRole('button', { name: 'genuine sample' }).click()
  if ((await page.getByTestId('verify-overall-status').innerText()) !== 'Demonstration only — not independently timestamped') throw new Error('genuine sample did not verify as a demonstration bundle')
  await shot('14-verify-genuine')
  await page.getByRole('button', { name: 'tampered sample' }).click()
  await page.getByTestId('axis-integrity-status').filter({ hasText: 'Changed or damaged' }).waitFor()
  await shot('15-verify-tampered')

  // Leaving the demo discards edits
  await page.goto(base)
  await page.getByTestId('launch-demo').click()
  await page.waitForURL('**/baseline')
  await page.getByTestId('fixture-card').first().waitFor()
  if ((await page.getByText('Smoke test fixture').count()) > 0) throw new Error('demo edits survived relaunch')
}

await run('phone', { width: 390, height: 844 }, tour)
await run('desktop', { width: 1280, height: 800 }, tour)

await run('public-routes', { width: 390, height: 844 }, async (page, shot) => {
  await page.goto(`${base}/signin`)
  await page.getByRole('heading', { name: /Sign in/ }).waitFor()
  await shot('signin')
  await page.goto(`${base}/properties`)
  await page.waitForURL(/\/signin\?next=/)
  await page.goto(`${base}/property/not-a-real-id/baseline`)
  await page.waitForURL(/\/signin/)
  await page.goto(`${base}/share/some-real-looking-token`)
  await page.getByTestId('share-error').waitFor()
  await page.goto(`${base}/nope`)
  await page.getByRole('heading', { name: /This page disappeared/ }).waitFor()
})

// Dark theme from the OS preference (no saved choice): every screen renders dark, with no overflow.
await run('dark-system', { width: 390, height: 844 }, async (page, shot) => {
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'))
  await page.goto(base)
  await page.getByTestId('launch-demo').waitFor()
  if (!(await isDark())) throw new Error('system dark preference was not applied')
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  if (bg !== 'rgb(18, 18, 17)') throw new Error(`dark page background was ${bg}`)
  await shot('01-landing')
  await page.getByTestId('launch-demo').click()
  await page.getByTestId('documents-panel').waitFor()
  await shot('02-baseline')
  await page.getByRole('link', { name: /^Move-out/ }).first().click()
  await page.getByRole('button', { name: /Compare/ }).first().click()
  await page.getByTestId('pair-panel').waitFor()
  await shot('03-moveout')
  await page.getByRole('link', { name: /^Deductions/ }).first().click()
  await page.getByTestId('summary-bar').waitFor()
  await shot('04-audit')
  await page.getByTestId('claim-card').filter({ hasText: 'Repainting living room and bedroom' }).getByRole('button', { name: 'Request itemization' }).click()
  await page.getByTestId('itemization-message').waitFor()
  await shot('05-itemization')
  await page.keyboard.press('Escape')
  await page.getByTestId('open-report').click()
  await page.getByTestId('report').waitFor()
  await shot('06-report')
}, { colorScheme: 'dark' })

// The toggle: an explicit choice wins over the OS, survives a reload, and print stays light.
await run('theme-toggle', { width: 1280, height: 800 }, async (page, shot) => {
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'))
  await page.goto(base)
  if (await isDark()) throw new Error('light OS preference rendered dark')
  await page.getByRole('radio', { name: 'Dark theme' }).click()
  if (!(await isDark())) throw new Error('choosing dark did nothing')
  await page.reload()
  // The inline script in index.html must apply the class before the app mounts.
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  if ((await page.getByRole('radio', { name: 'Dark theme' }).getAttribute('aria-checked')) !== 'true') throw new Error('saved choice not shown after reload')
  await page.goto(`${base}/property/demo-unit-4b/report`)
  await page.getByTestId('report').waitFor()
  await shot('report-dark')
  await page.emulateMedia({ media: 'print' })
  const printBg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="report"]')).backgroundColor)
  if (printBg !== 'rgb(255, 255, 255)') throw new Error(`print background in dark mode was ${printBg}`)
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('radio', { name: 'Light theme' }).click()
  if (await isDark()) throw new Error('choosing light did nothing')
}, { colorScheme: 'light' })
await browser.close()
if (problems.length) {
  console.error('\nPROBLEMS:\n' + [...new Set(problems)].map((p) => ` - ${p}`).join('\n'))
  process.exit(1)
}
console.log('\nSMOKE OK: no console errors, no failed requests, no horizontal overflow')
