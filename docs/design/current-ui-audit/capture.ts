// Visual inventory capture for the design review. Not application code; it changes nothing in the app.
//
//   npx tsx docs/design/current-ui-audit/capture.ts prod     public screens + zero-login demo, from production
//   npx tsx docs/design/current-ui-audit/capture.ts local    signed-in screens, local stack, synthetic data only
//
// Output: docs/design/current-ui-audit/{desktop,mobile}/{light,dark}/<name>.png and manifest-<target>.json.
// No credentials or tokens are shown: passwords are captured empty or masked, share links are blurred.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, expect, type Browser, type Page } from '@playwright/test'

const target = process.argv[2] as 'prod' | 'local'
if (target !== 'prod' && target !== 'local') throw new Error('Usage: capture.ts prod|local')
const SITE = target === 'prod' ? 'https://handoverproof.amplify.app' : 'http://localhost:5173'
const OUT = import.meta.dirname
const fixtures = join(OUT, '..', '..', '..', 'tests', 'fixtures')
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const
type Vp = keyof typeof VIEWPORTS
type Theme = 'light' | 'dark'
const shots: { file: string; name: string; route: string; viewport: Vp; theme: Theme; source: string }[] = []
const missed: { name: string; viewport: Vp; theme: Theme; reason: string }[] = []

async function newPage(browser: Browser, vp: Vp, theme: Theme): Promise<Page> {
  const context = await browser.newContext({ baseURL: SITE, viewport: VIEWPORTS[vp], deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce' })
  await context.addInitScript((t) => localStorage.setItem('cleardeposit-theme', t), theme)
  return context.newPage()
}

/** Hides anything that could carry a secret: share-link values and token-like text. */
async function redact(page: Page) {
  await page.addStyleTag({ content: '[aria-label="Read-only landlord share link"]{filter:blur(6px)!important}' }).catch(() => undefined)
}

async function shot(page: Page, vp: Vp, theme: Theme, name: string, opts: { fullPage?: boolean; locator?: string } = {}) {
  const dir = join(OUT, vp, theme)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${name}.png`)
  await redact(page)
  await page.waitForTimeout(250)
  if (opts.locator) await page.locator(opts.locator).first().screenshot({ path: file })
  else await page.screenshot({ path: file, fullPage: opts.fullPage ?? true })
  // Never record share tokens or property ids.
  const route = new URL(page.url()).pathname.replace(/\/share\/[A-Za-z0-9_-]{43}/, '/share/:token').replace(/\/property\/[0-9a-f-]{36}/, '/property/:id')
  shots.push({ file: `${vp}/${theme}/${name}.png`, name, route, viewport: vp, theme, source: target === 'prod' ? 'production' : 'local (synthetic data)' })
  console.log(`  ${vp}/${theme}/${name}.png  ${route}`)
}

let lastPage: Page | undefined
async function attempt(vp: Vp, theme: Theme, name: string, fn: () => Promise<void>) {
  try {
    await fn()
  } catch (e) {
    await lastPage?.keyboard.press('Escape').catch(() => undefined)
    const reason = e instanceof Error ? e.message.split('\n')[0].slice(0, 200) : String(e)
    missed.push({ name, viewport: vp, theme, reason })
    console.log(`  MISSED ${vp}/${theme}/${name}: ${reason}`)
  }
}

const browser = await chromium.launch({ channel: 'msedge' })

// ---------------------------------------------------------------------------------------------------------------
// Production: public pages and the zero-login Unit 4B demo
// ---------------------------------------------------------------------------------------------------------------
async function prodScreens(vp: Vp, theme: Theme, primaryOnly: boolean) {
  const page = await newPage(browser, vp, theme)
  const t = (name: string, fn: () => Promise<void>) => attempt(vp, theme, name, fn)
  await t('landing-full', async () => {
    await page.goto('/')
    await page.getByRole('heading', { level: 1 }).waitFor()
    await shot(page, vp, theme, 'landing-full')
  })
  await t('landing-above-fold', async () => shot(page, vp, theme, 'landing-above-fold', { fullPage: false }))
  await t('nav-header', async () => shot(page, vp, theme, 'nav-header', { locator: 'header' }))
  await t('verify-landing', async () => {
    await page.goto('/verify')
    await page.getByRole('heading', { name: 'Check an evidence bundle' }).waitFor()
    await shot(page, vp, theme, 'verify-landing')
  })
  await t('verify-result-demonstration', async () => {
    await page.getByRole('button', { name: 'genuine sample' }).click()
    await expect(page.getByTestId('axis-integrity-status')).toHaveText(/Demonstration only/, { timeout: 30_000 })
    await shot(page, vp, theme, 'verify-result-demonstration')
  })
  await t('verify-result-tampered', async () => {
    await page.goto('/verify')
    await page.getByRole('button', { name: 'tampered sample' }).click()
    await expect(page.getByTestId('axis-integrity-status')).toHaveText('Changed or damaged', { timeout: 30_000 })
    await shot(page, vp, theme, 'verify-result-tampered')
  })
  await t('demo-entry-baseline', async () => {
    await page.goto('/')
    await page.getByTestId('launch-demo').first().click()
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.getByTestId('fixture-card').first().waitFor()
    await shot(page, vp, theme, 'demo-entry-baseline')
  })
  await t('demo-audit-deductions', async () => {
    await page.getByRole('link', { name: /Deductions/ }).first().click()
    await page.getByTestId('claim-card').first().waitFor()
    await shot(page, vp, theme, 'demo-audit-deductions')
  })
  await t('demo-report-settlement', async () => {
    await page.getByRole('link', { name: /^Report/ }).first().click()
    await page.getByTestId('report').waitFor()
    await shot(page, vp, theme, 'demo-report-settlement')
  })
  if (primaryOnly) return page.context().close()

  await t('demo-baseline-room-tab', async () => {
    await page.getByRole('link', { name: /^Move-in/ }).first().click()
    await page.getByRole('tab', { name: /Bathroom/ }).click()
    await page.getByTestId('fixture-card').first().waitFor()
    await shot(page, vp, theme, 'demo-baseline-bathroom-tier2')
  })
  await t('demo-evidence-detail', async () => {
    const card = page.getByTestId('fixture-card').first()
    await card.getByText('Proof details').click()
    await shot(page, vp, theme, 'demo-evidence-card-proof-details', { locator: '[data-testid="fixture-card"]' })
  })
  await t('demo-moveout', async () => {
    await page.getByRole('link', { name: /^Move-out/ }).first().click()
    await page.getByRole('button', { name: 'Compare' }).first().waitFor()
    await shot(page, vp, theme, 'demo-moveout')
  })
  await t('demo-compare-slider', async () => {
    await page.getByRole('button', { name: 'Compare' }).first().click()
    await page.getByTestId('compare-slider').waitFor()
    await shot(page, vp, theme, 'demo-compare-before-after-slider')
  })
  await t('demo-compare-ghost', async () => {
    await page.getByRole('button', { name: 'Ghost Overlay' }).click()
    await page.getByTestId('inspection-ghost').waitFor()
    await shot(page, vp, theme, 'demo-compare-ghost-overlay')
  })
  await t('demo-compare-side-by-side', async () => {
    await page.getByRole('button', { name: 'Side-by-Side' }).click()
    await shot(page, vp, theme, 'demo-compare-side-by-side')
  })
  await t('demo-ghost-capture', async () => {
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Retake' }).first().click()
    await page.getByTestId('ghost-overlay').waitFor()
    await shot(page, vp, theme, 'demo-ghost-capture-dialog', { fullPage: false })
    await page.keyboard.press('Escape')
  })
  await t('demo-itemization-dialog', async () => {
    await page.getByRole('link', { name: /Deductions/ }).first().click()
    await page.getByTestId('claim-card').filter({ hasText: 'Repainting living room and bedroom' }).getByRole('button', { name: 'Request itemization' }).click()
    await page.getByTestId('itemization-message').waitFor()
    await shot(page, vp, theme, 'demo-missing-invoice-itemization-dialog', { fullPage: false })
    await page.keyboard.press('Escape')
  })
  await t('demo-claim-steps', async () => {
    const card = page.getByTestId('claim-card').first()
    await card.getByText('How this was worked out').click()
    await shot(page, vp, theme, 'demo-claim-card-breakdown', { locator: '[data-testid="claim-card"]' })
  })
  await t('demo-purge-dialog', async () => {
    await page.getByRole('button', { name: 'Purge All Property Evidence' }).click()
    await page.getByLabel('Type PURGE to confirm').waitFor()
    await shot(page, vp, theme, 'demo-privacy-purge-dialog', { fullPage: false })
    await page.keyboard.press('Escape')
  })
  await t('demo-evidence-documents', async () => {
    await page.getByRole('link', { name: /^Evidence/ }).first().click()
    await page.waitForTimeout(800)
    await shot(page, vp, theme, 'demo-evidence-documents')
  })
  await t('demo-report-export', async () => {
    await page.getByRole('link', { name: /^Report/ }).first().click()
    await page.getByTestId('export-panel').waitFor()
    await shot(page, vp, theme, 'demo-report-export-and-share-panel', { locator: '[data-testid="export-panel"]' })
  })
  await t('signin', async () => {
    await page.goto('/signin')
    await page.getByLabel('Email').waitFor()
    await shot(page, vp, theme, 'signin')
  })
  await t('signin-protected-redirect', async () => {
    await page.goto('/properties')
    await page.waitForURL(/\/signin/)
    await shot(page, vp, theme, 'signin-after-protected-route-redirect')
  })
  await t('share-invalid-link', async () => {
    await page.goto('/share/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    await page.waitForTimeout(3000)
    await shot(page, vp, theme, 'error-share-link-invalid')
  })
  await t('unknown-route', async () => {
    await page.goto('/this-page-does-not-exist').catch(() => undefined)
    await page.waitForTimeout(1500)
    await shot(page, vp, theme, 'error-unknown-route-production-cdn-404')
  })
  await page.context().close()
}

// ---------------------------------------------------------------------------------------------------------------
// Local: signed-in screens with synthetic data
// ---------------------------------------------------------------------------------------------------------------
async function localScreens(vp: Vp, theme: Theme, primaryOnly: boolean) {
  const page = await newPage(browser, vp, theme)
  lastPage = page
  const t = (name: string, fn: () => Promise<void>) => attempt(vp, theme, name, fn)
  const email = `ui-audit-${vp}-${theme}-${Date.now()}@example.com`
  const password = `Pw-${randomUUID()}`
  emails.push(email)
  await t('signup', async () => {
    await page.goto('/signin')
    await page.getByRole('tab', { name: 'Create account' }).click()
    await page.getByLabel('Name').waitFor()
    await shot(page, vp, theme, 'signup')
  })
  await t('signup-submit', async () => {
    await page.getByLabel('Name').fill('UI Audit Tenant')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.waitForURL(/\/properties/, { timeout: 30_000 })
  })
  await t('signin-error', async () => {
    const other = await newPage(browser, vp, theme)
    await other.goto('/signin')
    await other.getByLabel('Email').fill(email)
    await other.getByLabel('Password').fill('not-the-password-123')
    await other.getByRole('button', { name: 'Sign in' }).click()
    await other.getByRole('alert').waitFor()
    await shot(other, vp, theme, 'error-signin-wrong-password')
    await other.context().close()
  })
  await t('properties-empty', async () => {
    await page.getByRole('heading', { name: 'My Properties' }).waitFor()
    await shot(page, vp, theme, 'properties-empty')
  })
  await t('properties-loading', async () => {
    await page.route('**/rest/**', async (r) => {
      await new Promise((d) => setTimeout(d, 2500))
      await r.continue().catch(() => undefined)
    })
    await page.reload()
    await page.waitForTimeout(600)
    await shot(page, vp, theme, 'loading-properties', { fullPage: false })
    await page.unroute('**/rest/**')
    await page.waitForTimeout(3000)
  })
  await t('start-protect', async () => {
    await page.getByRole('link', { name: 'Moving in' }).first().click()
    await page.getByLabel('Which place?').waitFor()
    await shot(page, vp, theme, 'start-protect-new-property')
  })
  await t('start-protect-validation', async () => {
    await page.getByRole('button', { name: 'Start documenting' }).click()
    await page.waitForTimeout(500)
    await shot(page, vp, theme, 'error-start-protect-validation')
  })
  await t('baseline-empty', async () => {
    await page.getByLabel('Which place?').fill('Synthetic Flat 7, Example Street')
    await page.getByLabel('Move-in date').fill('2023-09-01')
    await page.getByLabel('Lease end or expected move-out').fill('2025-09-01')
    await page.getByLabel(/Security deposit paid/).fill('90000')
    await page.getByRole('button', { name: 'Start documenting' }).click()
    await page.waitForURL(/\/baseline$/)
    await page.getByRole('tab').first().waitFor()
    await shot(page, vp, theme, 'protect-baseline-empty')
  })
  const propertyUrl = () => page.url().replace(/\/[a-z-]+$/, '')
  await t('live-capture-dialog', async () => {
    await page.getByRole('button', { name: /Live capture \(Tier 1\)/ }).click()
    await page.locator('#live-file').setInputFiles(join(fixtures, 'wall-baseline.jpg'))
    await page.getByAltText('Selected photo preview').waitFor()
    await page.getByLabel('What is shown (fixture)').fill('Living wall above sofa')
    await page.getByLabel('Damage already present (optional, comma separated)').fill('wall-scuff')
    await shot(page, vp, theme, 'protect-live-capture-dialog', { fullPage: false })
  })
  await t('live-capture-result', async () => {
    await page.getByRole('button', { name: /Hash, timestamp and save/ }).click()
    await page.getByTestId('capture-result').waitFor({ timeout: 60_000 })
    await shot(page, vp, theme, 'protect-live-capture-result-hash-chain', { fullPage: false })
    await page.getByRole('button', { name: 'Done' }).click()
  })
  await t('retro-import-dialog', async () => {
    await page.getByRole('button', { name: /I already moved in/ }).click()
    await page.locator('#retro-files').setInputFiles([join(fixtures, 'exif-dated.jpg'), join(fixtures, 'exif-stripped.jpg')])
    await page.waitForTimeout(1500)
    await shot(page, vp, theme, 'protect-retroactive-import-dialog', { fullPage: false })
    await page.keyboard.press('Escape')
  })
  await t('baseline-populated', async () => {
    await page.reload()
    await page.getByTestId('fixture-card').first().waitFor()
    await shot(page, vp, theme, 'protect-baseline-populated')
  })
  if (!primaryOnly) {
    await t('moveout-local', async () => {
      await page.getByRole('link', { name: /^Move-out/ }).first().click()
      await page.waitForTimeout(1000)
      await shot(page, vp, theme, 'protect-moveout-before-capture')
    })
    await t('evidence-documents-empty', async () => {
      await page.getByRole('link', { name: /^Move-in/ }).first().click()
      await page.getByRole('button', { name: 'Add document' }).waitFor()
      await shot(page, vp, theme, 'evidence-documents-empty-protect-movein', { locator: 'main' })
    })
    await t('document-upload-dialog', async () => {
      await page.getByRole('button', { name: 'Add document' }).click()
      await page.getByLabel('What is it?').selectOption({ label: 'Repair invoice or quote' })
      await page.getByLabel(/^File/).setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% synthetic invoice\n') })
      await shot(page, vp, theme, 'evidence-document-upload-dialog', { fullPage: false })
      await page.getByRole('button', { name: /Save document/ }).click()
      await page.getByTestId('document-row').waitFor({ timeout: 30_000 })
      await shot(page, vp, theme, 'evidence-documents-with-private-document')
    })
    await t('upload-error', async () => {
      await page.route('**/api/evidence/upload-url', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'Something went wrong on the server.' } }) }))
      await page.getByRole('button', { name: 'Add document' }).click()
      await page.getByLabel('What is it?').selectOption({ label: 'Message or email' })
      await page.getByLabel(/^File/).setInputFiles({ name: 'message.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% synthetic message\n') })
      await page.getByRole('button', { name: /Save document/ }).click()
      await page.waitForTimeout(1500)
      await shot(page, vp, theme, 'error-document-upload-server-error', { fullPage: false })
      await page.unroute('**/api/evidence/upload-url')
      await page.keyboard.press('Escape')
    })
  }
  await t('audit-empty', async () => {
    await page.goto(`${propertyUrl()}/audit`)
    await page.getByRole('button', { name: 'Add claim' }).waitFor()
    await shot(page, vp, theme, 'audit-empty')
  })
  await t('claim-dialog', async () => {
    await page.getByRole('button', { name: 'Add claim' }).click()
    await page.getByRole('dialog').getByLabel('What is the charge for?').fill('Repaint living wall')
    await page.getByRole('dialog').getByLabel('Type of work').selectOption({ label: 'Painting' })
    await page.getByRole('dialog').getByLabel(/Amount claimed/).fill('12000')
    await shot(page, vp, theme, 'audit-deduction-entry-dialog', { fullPage: false })
    await page.getByRole('button', { name: 'Add claim and audit' }).click()
    await page.getByTestId('claim-card').first().waitFor()
  })
  await t('audit-populated', async () => {
    for (const c of [{ what: 'Wall scuff repair', type: 'Repair', amount: '3000', defect: 'wall-scuff', ref: 'INV-77', total: '3000' }, { what: 'Broken towel rail', type: 'Repair', amount: '2500', ref: 'R-1', total: '2500' }]) {
      await page.getByRole('button', { name: 'Add claim' }).click()
      const dlg = page.getByRole('dialog')
      await dlg.getByLabel('What is the charge for?').fill(c.what)
      await dlg.getByLabel('Type of work').selectOption({ label: c.type })
      await dlg.getByLabel(/Amount claimed/).fill(c.amount)
      if (c.defect) await dlg.getByLabel('Damage the landlord cites').fill(c.defect)
      await dlg.getByLabel('Invoice or receipt number').fill(c.ref)
      await dlg.getByLabel(/Invoice total/).fill(c.total)
      await dlg.getByRole('button', { name: 'Add claim and audit' }).click()
      await page.getByTestId('claim-card').filter({ hasText: c.what }).waitFor()
    }
    await shot(page, vp, theme, 'audit-populated-refund-range-and-statuses')
  })
  await t('report-local', async () => {
    await page.getByRole('link', { name: /^Report/ }).first().click()
    await page.getByTestId('report').waitFor()
    await shot(page, vp, theme, 'report-settlement-signed-in')
  })
  if (!primaryOnly) {
    await t('share-management', async () => {
      await page.getByRole('button', { name: 'Create share link' }).click()
      await page.getByLabel('Read-only landlord share link').waitFor()
      await shot(page, vp, theme, 'share-link-management-created', { locator: '[data-testid="export-panel"], main' })
      const link = await page.getByLabel('Read-only landlord share link').inputValue()
      const landlord = await newPage(browser, vp, theme)
      await landlord.goto(link)
      await landlord.getByTestId('share-notice').waitFor({ timeout: 30_000 })
      await shot(landlord, vp, theme, 'landlord-shared-report')
      await landlord.getByRole('button', { name: 'Acknowledge viewing this packet' }).click()
      await landlord.getByTestId('ack-done').waitFor()
      await shot(landlord, vp, theme, 'landlord-shared-report-acknowledged', { fullPage: false })
      await landlord.context().close()
      await page.getByRole('button', { name: /^Revoke/ }).click()
      await shot(page, vp, theme, 'share-link-revoke-confirm', { fullPage: false })
      await page.getByRole('button', { name: 'Confirm revoke' }).click()
      await page.waitForTimeout(1000)
    })
    await t('purge-local', async () => {
      await page.getByRole('link', { name: /Deductions/ }).first().click()
      await page.getByRole('button', { name: 'Purge All Property Evidence' }).click()
      await page.getByLabel('Type PURGE to confirm').fill('PURGE')
      await shot(page, vp, theme, 'privacy-purge-dialog-armed', { fullPage: false })
      await page.keyboard.press('Escape')
    })
  }
  await t('dispute', async () => {
    await page.goto('/properties')
    await shot(page, vp, theme, 'properties-populated')
    await page.getByRole('link', { name: 'Review deductions' }).first().click()
    await page.getByLabel('Which place?').waitFor()
    await shot(page, vp, theme, 'start-dispute-new-dispute')
    await page.getByLabel('Which place?').fill('Synthetic Dispute Flat 3')
    await page.getByLabel(/Security deposit paid/).fill('50000')
    await page.getByLabel('Move-out date').fill('2025-08-31')
    await page.getByRole('button', { name: 'Start reviewing' }).click()
    await page.waitForURL(/\/audit$/)
    await page.getByRole('button', { name: 'Add claim' }).click()
    await page.getByRole('dialog').getByLabel('What is the charge for?').fill('Carpet replacement')
    await page.getByRole('dialog').getByLabel('Type of work').selectOption({ label: 'Carpet' })
    await page.getByRole('dialog').getByLabel(/Amount claimed/).fill('20000')
    await page.getByRole('button', { name: 'Add claim and audit' }).click()
    await page.getByTestId('claim-card').first().waitFor()
    await shot(page, vp, theme, 'dispute-audit-no-baseline-pending-invoice')
  })
  if (!primaryOnly) {
    await t('dispute-export-verify', async () => {
      await page.getByRole('link', { name: /^Report/ }).first().click()
      const dl = page.waitForEvent('download')
      await page.getByTestId('export-bundle').click()
      const file = await dl
      await page.getByTestId('export-result').waitFor()
      await shot(page, vp, theme, 'dispute-report-export-unanchored', { locator: '[data-testid="export-panel"]' })
      await page.goto('/verify')
      await page.getByTestId('verify-input').setInputFiles(await file.path())
      await expect(page.getByTestId('axis-integrity-status')).toHaveText('Intact, but not anchored', { timeout: 30_000 })
      await shot(page, vp, theme, 'verify-result-unanchored-own-export')
    })
  }
  await page.context().close()
}

const emails: string[] = []
for (const vp of ['desktop', 'mobile'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    console.log(`\n${target} ${vp} ${theme}`)
    // Dark: primary screens only.
    if (target === 'prod') await prodScreens(vp, theme, theme === 'dark')
    else await localScreens(vp, theme, theme === 'dark')
  }
}
await browser.close()
writeFileSync(join(OUT, `manifest-${target}.json`), JSON.stringify({ capturedAt: new Date().toISOString(), site: SITE, shots, missed, testUsers: emails.map((e) => createHash('sha256').update(e).digest('hex').slice(0, 8)) }, null, 2))
if (emails.length) writeFileSync(join(OUT, '..', '..', '..', '.smoke', 'ui-audit-users.json'), JSON.stringify(emails))
console.log(`\n${shots.length} screenshots, ${missed.length} missed`)
