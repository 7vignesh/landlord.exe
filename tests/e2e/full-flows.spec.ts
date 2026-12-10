import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  UNACKNOWLEDGED,
  adminDb,
  attachGuards,
  bucket,
  expectImagesLoaded,
  expectNoHorizontalOverflow,
  fixture,
  ledger,
  registerUser,
  sha256OfFile,
  signedInClient,
  uniqueEmail,
  type Guards,
} from './support'

const PASSWORD = 'E2e-Correct-Horse-42'

async function newPage(browser: Browser, label: string, baseURL: string, project: { viewport: unknown; isMobile?: boolean; hasTouch?: boolean }) {
  const context = await browser.newContext({
    baseURL,
    viewport: project.viewport as { width: number; height: number },
    isMobile: project.isMobile,
    hasTouch: project.hasTouch,
    permissions: ['clipboard-read', 'clipboard-write'],
    colorScheme: 'light',
  })
  const page = await context.newPage()
  return { context, page, guards: attachGuards(page, label) }
}

const TIER1_BADGES = ['SHA-256 + RFC 3161 token', 'SHA-256 + hash chain']
/** The trimmed text of the provenance pill inside `scope` must be exactly one of the Tier 1 labels. */
async function expectTier1Badge(scope: import('@playwright/test').Locator) {
  const pill = scope.getByText(/SHA-256 \+ RFC 3161 token|SHA-256 \+ hash chain/).first()
  await expect(pill).toBeVisible()
  expect(TIER1_BADGES).toContain((await pill.innerText()).trim())
}
const step = (n: string) => (s: string) => `${n} · ${s}`

// =====================================================================================================
// 1. Zero-login judge demo
// =====================================================================================================
test.describe('1 · Zero-login judge demo (Unit 4B)', () => {
  test('landing CTA opens Unit 4B with no login; every demo interaction works', async ({ page }, info) => {
    const guards = attachGuards(page, info.project.name)
    const s = step('demo')

    await test.step(s('landing'), async () => {
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText("Your landlord's maths isn't mathing.")
      await expect(page.getByRole('link', { name: 'landlord.exe home' }).first()).toBeVisible()
      await expectNoHorizontalOverflow(page, 'landing')
      await page.getByTestId('launch-demo').click()
      await expect(page).toHaveURL(/\/property\/demo-unit-4b\/baseline$/)
      await expect(page.getByRole('heading', { level: 1, name: 'Unit 4B — Move-Out Checkout Simulation' })).toBeVisible()
    })

    await test.step(s('room tabs'), async () => {
      for (const [room, provenance] of [['Living Room', 'live_chain'], ['Kitchen', 'live_tsa'], ['Bedroom', 'live_tsa'], ['Bathroom', 'retro_exif']] as const) {
        const tab = page.getByRole('tab', { name: new RegExp(room) })
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        const card = page.getByTestId('fixture-card').first()
        await expect(card).toHaveAttribute('data-provenance', provenance)
      }
      await expect(page.getByTestId('fixture-card').first().getByText('Retroactive / Self-Reported EXIF')).toBeVisible()
      await expectNoHorizontalOverflow(page, 'baseline')
    })

    await test.step(s('before/after slider: drag and keyboard'), async () => {
      await page.getByRole('link', { name: /^Move-out/ }).click()
      await page.getByRole('button', { name: 'Compare' }).first().click()
      const handle = page.getByRole('slider', { name: 'Compare Move-in and Move-out photos' })
      await expect(handle).toHaveAttribute('aria-valuenow', '50')
      await handle.focus()
      await page.keyboard.press('ArrowRight')
      await expect(handle).toHaveAttribute('aria-valuenow', '52')
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowLeft')
      await expect(handle).toHaveAttribute('aria-valuenow', '48')
      await page.keyboard.press('Shift+ArrowRight')
      await expect(handle).toHaveAttribute('aria-valuenow', '58')
      const box = (await page.getByTestId('compare-slider').boundingBox())!
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, { steps: 6 })
      await page.mouse.up()
      await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(27)
      await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(23)
      await expectNoHorizontalOverflow(page, 'move-out compare')
    })

    await test.step(s('inspection modes and ghost overlay 0–85%'), async () => {
      await page.getByRole('button', { name: 'Ghost Overlay' }).click()
      await expect(page.getByTestId('inspection-ghost')).toBeVisible()
      await page.getByRole('button', { name: 'Side-by-Side' }).click()
      await expect(page.getByTestId('inspection-ghost')).toHaveCount(0)
      await page.getByRole('button', { name: 'Before/After Slider' }).click()
      await expect(page.getByTestId('compare-slider')).toBeVisible()

      await page.getByRole('button', { name: 'Retake' }).first().click()
      const overlay = page.getByTestId('ghost-overlay')
      await expect(overlay).toHaveCSS('opacity', '0.4')
      const opacity = page.getByRole('slider', { name: 'Ghost overlay opacity' })
      await opacity.focus()
      await page.keyboard.press('End')
      await expect(opacity).toHaveAttribute('aria-valuenow', '85')
      await expect(overlay).toHaveCSS('opacity', '0.85')
      await page.keyboard.press('Home')
      await expect(opacity).toHaveAttribute('aria-valuenow', '0')
      await expect(overlay).toHaveCSS('opacity', '0')
      for (let i = 0; i < 100; i++) await page.keyboard.press('ArrowRight')
      await expect(opacity).toHaveAttribute('aria-valuenow', '85')
      await expectNoHorizontalOverflow(page, 'ghost capture')
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('ghost-dialog')).toHaveCount(0)
    })

    await test.step(s('audit totals'), async () => {
      await page.getByRole('link', { name: /Deductions/ }).click()
      expect(await ledger(page)).toEqual({ deposit: '₹1,20,000', claimed: '₹55,650', supported: '₹11,550', refund: '₹94,950to₹1,08,450' })
      for (const label of ['Supported by what was provided', 'Supported after an age adjustment', 'Move-in record shows this already', 'Past its assumed useful life', 'Waiting for an itemized invoice']) {
        await expect(page.getByText(label, { exact: true }).first()).toBeVisible()
      }
      await expectNoHorizontalOverflow(page, 'audit')
    })

    await test.step(s('itemization: copy, WhatsApp and email'), async () => {
      await page.getByTestId('claim-card').filter({ hasText: 'Repainting living room and bedroom' }).getByRole('button', { name: 'Request itemization' }).click()
      const message = await page.getByTestId('itemization-message').inputValue()
      expect(message).toContain('Repainting living room and bedroom (₹18,000)')
      expect(message).toContain('a copy of the invoice or receipt')
      await page.getByRole('button', { name: 'Copy message' }).click()
      await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
      expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(message)
      const wa = await page.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')
      expect(wa!.startsWith('https://wa.me/?text=')).toBe(true)
      expect(decodeURIComponent(wa!.slice('https://wa.me/?text='.length))).toBe(message)
      const mail = new URL((await page.getByRole('link', { name: 'Email' }).getAttribute('href'))!)
      expect(mail.protocol).toBe('mailto:')
      expect(mail.searchParams.get('subject')).toBe('Request for itemized invoice: security deposit deductions')
      expect(mail.searchParams.get('body')).toBe(message)
      await page.getByRole('tab', { name: /Email preview/ }).click()
      await expect(page.getByText('Request for itemized invoice: security deposit deductions')).toBeVisible()
      await expectNoHorizontalOverflow(page, 'itemization sheet')
      await page.keyboard.press('Escape')
    })

    await test.step(s('printable report'), async () => {
      await page.getByTestId('open-report').click()
      await expect(page.getByTestId('report')).toBeVisible()
      await expect(page.getByTestId('r-final-refund')).toHaveText('₹1,08,450')
      await expect(page.getByTestId('r-refund')).toHaveText('₹94,950 to ₹1,08,450')
      await expect(page.getByTestId('share-status-label')).toHaveText(UNACKNOWLEDGED)
      await expectNoHorizontalOverflow(page, 'report')
      await page.emulateMedia({ media: 'print' })
      // Site chrome (headers and navs outside the report) is hidden; the report's own header still prints.
      const chromeHidden = await page.evaluate(() =>
        [...document.querySelectorAll('nav, header')].filter((n) => !n.closest('[data-testid="report"]')).every((n) => !(n as HTMLElement).checkVisibility()),
      )
      expect(chromeHidden).toBe(true)
      await expect(page.getByTestId('report').locator('header')).toBeVisible()
      expect(await page.getByTestId('report').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
      await expect(page.getByTestId('print-report')).toBeHidden()
      await page.emulateMedia({ media: 'screen' })
      await expect(page.getByTestId('print-report')).toBeVisible()
    })

    await test.step(s('demo bundle: download, then verify it locally on the Verify page'), async () => {
      const download = page.waitForEvent('download')
      await page.getByTestId('export-bundle').click()
      const file = await download
      expect(file.suggestedFilename()).toBe('unit-4b-sample-bundle.zip')
      await expect(page.getByTestId('export-result')).toContainText('demonstration authority')
      const path = await file.path()
      await page.goto('/verify')
      await expect(page.getByRole('heading', { name: 'Check an evidence bundle' })).toBeVisible()
      const requests: string[] = []
      page.on('request', (r) => requests.push(r.url()))
      await page.getByTestId('verify-input').setInputFiles(path)
      await expect(page.getByTestId('verify-overall-status')).toHaveText('Demonstration only — not independently timestamped')
      await expect(page.getByTestId('axis-integrity-status')).toHaveText('Files match the supplied fingerprints')
      await expect(page.getByTestId('axis-repro-status')).toHaveText('Figures reproduced')
      await expect(page.getByTestId('axis-time-status')).toHaveText('Demonstration timestamps only')
      // Checking a bundle sends nothing anywhere.
      expect(requests).toEqual([])
      await page.getByRole('button', { name: 'tampered sample' }).click()
      await expect(page.getByTestId('axis-integrity-status')).toHaveText('Changed or damaged')
      await expect(page.getByTestId('verify-problems')).toContainText('evidence/mi-kitchen-1.svg')
      await expectNoHorizontalOverflow(page, 'verify')
    })

    guards.assertClean()
  })
})

// =====================================================================================================
// 2–9. A real account, end to end, plus a second user and an anonymous landlord
// =====================================================================================================
test.describe.serial('2–9 · Real account: auth, property, uploads, audit, sharing, RLS, purge', () => {
  let context: BrowserContext
  let page: Page
  let guards: Guards
  let emailA = ''
  let emailB = ''
  let propertyId = ''
  let shareUrl = ''

  test.beforeAll(async ({ browser }, info) => {
    const use = info.project.use
    ;({ context, page, guards } = await newPage(browser, `${info.project.name}/userA`, use.baseURL!, use as never))
    emailA = uniqueEmail('a', info.project.name)
    emailB = uniqueEmail('b', info.project.name)
  })
  test.afterEach(() => guards.assertClean())
  test.afterAll(async () => context.close())

  test('2 · sign-up, sign-out, invalid password, sign-in, session persistence, route guards', async () => {
    await test.step('protected routes redirect a signed-out visitor', async () => {
      await page.goto('/properties')
      await expect(page).toHaveURL(/\/signin\?next=%2Fproperties$/)
      await page.goto('/property/00000000-0000-4000-8000-000000000000/audit')
      await expect(page).toHaveURL(/\/signin\?next=/)
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    })

    await test.step('create userA', async () => {
      await page.goto('/signin')
      await page.getByRole('tab', { name: 'Create account' }).click()
      await page.getByLabel('Name').fill('Asha Tenant')
      await page.getByLabel('Email').fill(emailA)
      await page.getByLabel('Password').fill(PASSWORD)
      registerUser(emailA)
      await page.getByRole('button', { name: 'Create account' }).click()
      await expect(page).toHaveURL(/\/properties$/)
      await expect(page.getByRole('heading', { name: 'My Properties' })).toBeVisible()
      await expect(page.getByText(`Signed in as ${emailA}`)).toBeVisible()
      await expectNoHorizontalOverflow(page, 'properties (signed in)')
    })

    await test.step('session survives a full reload', async () => {
      await page.reload()
      await expect(page.getByRole('heading', { name: 'My Properties' })).toBeVisible()
    })

    await test.step('sign out, and the guard applies again', async () => {
      await page.getByRole('button', { name: 'Sign out' }).click()
      await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible()
      await page.goto('/properties')
      await expect(page).toHaveURL(/\/signin/)
    })

    await test.step('wrong password is refused with a clear message', async () => {
      guards.allow(401)
      await page.getByLabel('Email').fill(emailA)
      await page.getByLabel('Password').fill('not-the-password-123')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await expect(page.getByRole('alert')).toHaveText('That email and password do not match.')
      await expect(page).toHaveURL(/\/signin/)
    })

    await test.step('correct password signs in and returns to the requested page', async () => {
      await expect(page).toHaveURL(/\/signin\?next=%2Fproperties$/)
      await page.getByLabel('Password').fill(PASSWORD)
      await page.getByRole('button', { name: 'Sign in' }).click()
      await expect(page).toHaveURL(/\/properties$/)
      await expect(page.getByRole('heading', { name: 'My Properties' })).toBeVisible()
    })
  })

  test('3 · create a property with custom deposit and lease; it persists in PostgreSQL', async () => {
    await page.getByTestId('start-protect').click()
    await expect(page).toHaveURL(/\/start\/protect$/)
    await page.getByLabel('Which place?').fill('E2E Flat 12, Green Park')
    await page.getByLabel('Move-in date').fill('2023-09-01')
    await page.getByLabel('Lease end or expected move-out').fill('2025-09-01')
    await page.getByLabel('Security deposit paid (₹)').fill('90000')
    await page.getByRole('button', { name: 'Start documenting' }).click()
    await expect(page).toHaveURL(/\/property\/[0-9a-f-]{36}\/baseline$/)
    propertyId = /property\/([0-9a-f-]{36})\//.exec(page.url())![1]
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Flat 12, Green Park' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'E2E Flat 12, Green Park' })).toBeVisible()
    await expect(page.getByText('₹90,000').first()).toBeVisible()
    await expect(page.getByText('01 Sep 2023 → 01 Sep 2025').first()).toBeVisible()
    for (const room of ['Living Room', 'Kitchen', 'Bedroom', 'Bathroom']) await expect(page.getByRole('tab', { name: new RegExp(room) })).toBeVisible()

    const { data } = await adminDb.from('workspaces').select('name, mode, deposit_cents, lease_start, lease_end').eq('id', propertyId).single()
    expect(data).toEqual({ name: 'E2E Flat 12, Green Park', mode: 'protect', deposit_cents: 9_000_000, lease_start: '2023-09-01', lease_end: '2025-09-01' })
    const rooms = await adminDb.from('rooms').select('name').eq('workspace_id', propertyId).order('sort')
    expect(rooms.data!.map((r) => r.name)).toEqual(['Living Room', 'Kitchen', 'Bedroom', 'Bathroom'])

    await page.goto('/properties')
    await expect(page.getByRole('link', { name: /E2E Flat 12, Green Park/ })).toBeVisible()
    await page.getByRole('link', { name: /E2E Flat 12, Green Park/ }).click()
    await expect(page).toHaveURL(new RegExp(`/property/${propertyId}/baseline$`))
    await expectNoHorizontalOverflow(page, 'new property baseline')
  })

  test('4 · Tier 1 live capture: SHA-256, RFC 3161 (or hash-chain fallback), S3 SSE-S3, survives reload', async () => {
    const file = fixture('wall-baseline.jpg')
    const expectedHash = sha256OfFile(file)

    await page.getByRole('button', { name: 'Take a new photo', exact: true }).click()
    await page.locator('#live-file').setInputFiles(file)
    await expect(page.getByAltText('Selected photo preview')).toBeVisible()
    await page.getByLabel('What is shown (fixture)').fill('Living wall above sofa')
    await page.getByLabel('Damage already present (optional, comma separated)').fill('wall-scuff')
    await page.getByRole('button', { name: 'Save photo' }).click()
    const result = page.getByTestId('capture-result')
    await expect(result).toBeVisible({ timeout: 45_000 })
    await expect(page.getByTestId('capture-hash')).toHaveText(expectedHash)
    await expectTier1Badge(result)
    await page.getByRole('button', { name: 'Done' }).click()

    // Database: the row holds the browser-computed hash, and either a stored RFC 3161 token or a chain row.
    const row = (await adminDb.from('evidence_items').select('id, sha256, provenance, storage_key, tags').eq('workspace_id', propertyId).single()).data!
    expect(row.sha256).toBe(expectedHash)
    expect(row.storage_key.startsWith(`${propertyId}/`)).toBe(true)
    expect(row.tags).toEqual(['wall-scuff'])
    if (row.provenance === 'live_tsa') {
      const token = (await adminDb.from('timestamp_tokens').select('status, tsr_base64, tsa_name').eq('evidence_item_id', row.id).single()).data!
      expect(token.status).toBe('ok')
      expect(token.tsr_base64.length).toBeGreaterThan(1000)
    } else {
      expect(row.provenance).toBe('live_chain')
      expect((await adminDb.from('hash_chain').select('seq').eq('evidence_item_id', row.id).single()).data!.seq).toBe(1)
    }

    // Storage: the object exists, is SSE-S3 encrypted, and carries the same SHA-256 checksum.
    const head = await bucket.head(row.storage_key)
    expect(head.ServerSideEncryption).toBe('AES256')
    expect(Buffer.from(head.ChecksumSHA256 ?? '', 'base64').toString('hex')).toBe(expectedHash)

    // After a full reload the photo still renders, through a short-lived presigned URL.
    await page.reload()
    const card = page.getByTestId('fixture-card').filter({ hasText: 'Living wall above sofa' })
    await expect(card).toBeVisible()
    await expectImagesLoaded(page, '[data-testid="fixture-card"] img')
    const src = await card.locator('img').getAttribute('src')
    expect(src).toMatch(/^http:\/\/127\.0\.0\.1:9000\/cleardeposit-evidence\//)
    expect(src).toContain('X-Amz-Expires=300')
    await expectTier1Badge(card)
    await expectNoHorizontalOverflow(page, 'baseline with photo')
  })

  test('5 · Tier 2 retroactive import: EXIF-dated and EXIF-stripped photos', async () => {
    await page.getByRole('button', { name: 'Import older photos', exact: true }).click()
    await expect(page.getByText(/These photos are labelled/)).toBeVisible()
    await page.locator('#retro-files').setInputFiles([fixture('exif-dated.jpg'), fixture('exif-stripped.jpg')])
    const drafts = page.getByTestId('retro-draft')
    await expect(drafts).toHaveCount(2)

    const dated = drafts.filter({ hasText: 'exif-dated.jpg' })
    await expect(dated.getByText('Retroactive / Self-Reported EXIF', { exact: true })).toBeVisible()
    await expect(dated.getByText('EXIF 2023-08-30T14:05:00 +05:30')).toBeVisible()
    await expect(dated.getByText('30 Aug 2023, 08:35 UTC')).toBeVisible()

    const stripped = drafts.filter({ hasText: 'exif-stripped.jpg' })
    await expect(stripped.getByText('No capture date in this file. When was it taken?')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Import 2 photos/ })).toBeDisabled()
    await expect(page.getByText('1 photo needs a date.')).toBeVisible()
    await stripped.getByLabel(/No capture date in this file/).fill('2023-08-31')
    await stripped.getByLabel('What is shown').fill('Kitchen sink, from WhatsApp')
    await dated.getByLabel('What is shown').fill('Bathroom mirror, camera roll')
    await expectNoHorizontalOverflow(page, 'retro import dialog')
    await page.getByRole('button', { name: /^Import 2 photos/ }).click()
    await expect(page.getByTestId('import-result')).toContainText('Imported 2 photos as self-reported evidence.')
    await page.getByRole('button', { name: 'Done' }).click()

    await page.reload()
    const cards = page.getByTestId('fixture-card')
    await expect(cards).toHaveCount(3)
    await expect(page.locator('[data-provenance="retro_exif"]').getByText('Retroactive / Self-Reported EXIF', { exact: true })).toBeVisible()
    await expect(page.locator('[data-provenance="retro_manual"]').getByText('Retroactive / Self-Reported date', { exact: true })).toBeVisible()
    await expect(page.locator('[data-provenance^="retro"]').getByText(/RFC 3161 token/)).toHaveCount(0)
    await expectImagesLoaded(page, '[data-testid="fixture-card"] img')

    const rows = (await adminDb.from('evidence_items').select('provenance, exif_datetime_original, exif_offset, flags').eq('workspace_id', propertyId).like('provenance', 'retro%').order('provenance')).data!
    expect(rows).toEqual([
      { provenance: 'retro_exif', exif_datetime_original: '2023-08-30T14:05:00', exif_offset: '+05:30', flags: [] },
      { provenance: 'retro_manual', exif_datetime_original: null, exif_offset: null, flags: ['no_exif_date'] },
    ])
  })

  test('6 · move-out ghost overlay capture and before/after comparison', async () => {
    await page.getByRole('link', { name: /^Move-out/ }).click()
    const row = page.getByTestId('moveout-fixture').filter({ hasText: 'Living wall above sofa' })
    await row.getByRole('button', { name: 'Capture with ghost overlay' }).click()

    const overlay = page.getByTestId('ghost-overlay')
    await expect(overlay).toHaveCSS('opacity', '0.4')
    await expect.poll(() => overlay.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    const opacity = page.getByRole('slider', { name: 'Ghost overlay opacity' })
    await opacity.focus()
    await page.keyboard.press('End')
    await expect(overlay).toHaveCSS('opacity', '0.85')
    await page.keyboard.press('Home')
    await expect(overlay).toHaveCSS('opacity', '0')
    for (let i = 0; i < 55; i++) await page.keyboard.press('ArrowRight')
    await expect(opacity).toHaveAttribute('aria-valuenow', '55')
    await expect(overlay).toHaveCSS('opacity', '0.55')

    await page.getByTestId('ghost-file').setInputFiles(fixture('wall-moveout.jpg'))
    await expect(page.getByAltText('Your move-out photo')).toBeVisible()
    await page.getByLabel('Condition at move-out').fill('New scuff below the old one.')
    await expectNoHorizontalOverflow(page, 'ghost capture (account)')
    await page.getByRole('button', { name: 'Use this photo' }).click()

    const pair = page.getByTestId('pair-panel')
    await expect(pair).toBeVisible({ timeout: 45_000 })
    const handle = page.getByRole('slider', { name: 'Compare Move-in and Move-out photos' })
    await handle.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(handle).toHaveAttribute('aria-valuenow', '54')
    await page.keyboard.press('End')
    await expect(handle).toHaveAttribute('aria-valuenow', '100')
    await expectImagesLoaded(page, '[data-testid="compare-slider"] img')

    await page.reload()
    await expect(row.getByText('Move-out matched')).toBeVisible()
    await row.getByRole('button', { name: 'Compare' }).click()
    await expect(page.getByTestId('pair-panel')).toBeVisible()
    await expectImagesLoaded(page, '[data-testid="compare-slider"] img')
    expect((await adminDb.from('evidence_items').select('id').eq('workspace_id', propertyId).eq('phase', 'move_out')).data).toHaveLength(1)
  })

  test('7 · deduction audit CRUD with live refund math and the itemization request', async () => {
    await page.getByRole('link', { name: /Deductions/ }).click()
    expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹0', supported: '₹0', refund: '₹90,000' })

    const addClaim = async (fields: { what: string; type: string; amount: string; room?: string; defect?: string; invoiceRef?: string; invoiceTotal?: string }) => {
      await page.getByRole('button', { name: 'Add claim' }).click()
      await page.getByLabel('What is the charge for?').fill(fields.what)
      await page.getByLabel('Type of work').selectOption({ label: fields.type })
      await page.getByLabel('Amount claimed (₹)').fill(fields.amount)
      if (fields.room) await page.getByLabel('Room', { exact: true }).selectOption({ label: fields.room })
      if (fields.defect) await page.getByLabel('Damage the landlord cites').fill(fields.defect)
      if (fields.invoiceRef) await page.getByLabel('Invoice or receipt number').fill(fields.invoiceRef)
      if (fields.invoiceTotal) await page.getByLabel('Invoice total (₹)').fill(fields.invoiceTotal)
      await page.getByRole('button', { name: 'Add claim and audit' }).click()
      await expect(page.getByTestId('claim-card').filter({ hasText: fields.what })).toBeVisible()
    }
    const card = (what: string) => page.getByTestId('claim-card').filter({ hasText: what })

    await addClaim({ what: 'Repaint living wall', type: 'Painting', amount: '12000', room: 'Living Room' })
    await expect(card('Repaint living wall')).toHaveAttribute('data-status', 'documentation_pending')
    expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹12,000', supported: '₹0', refund: '₹86,000to₹90,000' })

    await addClaim({ what: 'Wall scuff repair', type: 'Repair', amount: '3000', room: 'Living Room', defect: 'wall-scuff', invoiceRef: 'INV-77', invoiceTotal: '3000' })
    await expect(card('Wall scuff repair')).toHaveAttribute('data-status', 'contradicted_by_move_in_evidence')

    await addClaim({ what: 'Broken towel rail', type: 'Repair', amount: '2500', invoiceRef: 'R-1', invoiceTotal: '2500' })
    await expect(card('Broken towel rail')).toHaveAttribute('data-status', 'documented')
    expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹17,500', supported: '₹2,500', refund: '₹83,500to₹87,500' })

    await test.step('Request itemization copies a valid polite message', async () => {
      await card('Repaint living wall').getByRole('button', { name: 'Request itemization' }).click()
      const message = await page.getByTestId('itemization-message').inputValue()
      expect(message).toContain('Repaint living wall (₹12,000): could you please send a copy of the invoice or receipt')
      expect(message).toContain('for E2E Flat 12, Green Park')
      expect(message).not.toContain('Broken towel rail')
      await page.getByRole('button', { name: 'Copy message' }).click()
      await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
      expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(message)
      await page.keyboard.press('Escape')
    })

    await test.step('edit: an itemized invoice turns the waiting painting charge into a supported, age-adjusted one', async () => {
      await card('Repaint living wall').getByRole('button', { name: 'Edit' }).click()
      await page.getByLabel('Invoice or receipt number').fill('INV-9')
      await page.getByLabel('Invoice total (₹)').fill('12000')
      await page.getByRole('button', { name: 'Save changes' }).click()
      await expect(card('Repaint living wall')).toHaveAttribute('data-status', 'documented')
      // Painting: 36-month life, 24 months of tenancy, so 12/36 of ₹12,000 = ₹4,000 is supported.
      await expect(card('Repaint living wall').getByText('Supported after an age adjustment')).toBeVisible()
      expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹17,500', supported: '₹6,500', refund: '₹83,500' })
    })

    await test.step('delete', async () => {
      await card('Broken towel rail').getByRole('button', { name: 'Delete claim: Broken towel rail' }).click()
      await expect(card('Broken towel rail')).toHaveCount(0)
      expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹15,000', supported: '₹4,000', refund: '₹86,000' })
    })

    await page.reload()
    expect(await ledger(page)).toEqual({ deposit: '₹90,000', claimed: '₹15,000', supported: '₹4,000', refund: '₹86,000' })
    expect((await adminDb.from('claims').select('description').eq('workspace_id', propertyId)).data).toHaveLength(2)
    await expectNoHorizontalOverflow(page, 'account audit')
  })

  test('8a · public landlord link: read-only, unauthenticated, exact unacknowledged status, acknowledgement', async ({ browser }, info) => {
    await page.getByRole('link', { name: /^Report/ }).click()
    await page.getByRole('button', { name: 'Create share link' }).click()
    const linkInput = page.getByLabel('Read-only landlord share link')
    await expect(linkInput).toHaveValue(/\/share\/[A-Za-z0-9_-]{43}$/)
    shareUrl = await linkInput.inputValue()
    await page.getByRole('button', { name: 'Copy link' }).click()
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
    await page.getByRole('button', { name: 'I shared this link' }).click()
    await expect(page.getByTestId('share-status-label')).toHaveText('Link shared by tenant (self-logged, UTC). No access recorded yet')

    // Time travel for the 7-day window: backdate the logged notice (service_role, local stack only).
    const link = (await adminDb.from('share_links').select('id').eq('workspace_id', propertyId).single()).data!
    const eightDaysAgo = Date.now() - 8 * 86_400_000
    const backdate = async (kind: string, at: number) =>
      expect((await adminDb.from('share_events').update({ at_utc: new Date(at).toISOString() }).eq('share_link_id', link.id).eq('kind', kind).select('id')).data).toHaveLength(1)
    await backdate('created', eightDaysAgo - 60_000)
    await backdate('notice_sent', eightDaysAgo)
    await page.reload()
    await expect(page.getByTestId('share-status-label')).toHaveText(UNACKNOWLEDGED)

    // A brand-new browser context: no cookies, no storage, no account.
    const landlord = await newPage(browser, `${info.project.name}/landlord`, info.project.use.baseURL!, info.project.use as never)
    await landlord.page.goto(shareUrl)
    await expect(landlord.page.getByTestId('share-notice')).toBeVisible()
    await expect(landlord.page.getByTestId('share-status-label')).toHaveText(UNACKNOWLEDGED)
    await expect(landlord.page.getByTestId('report').getByRole('heading', { name: 'E2E Flat 12, Green Park' })).toBeVisible()
    await expect(landlord.page.getByTestId('report-claim')).toHaveCount(2)
    await expectImagesLoaded(landlord.page, '[data-testid="report"] img')
    for (const name of [/Add claim/, /^Edit$/, /Delete/, /Purge/, /Take a new photo/, /Import older photos/, /Create share link/]) {
      await expect(landlord.page.getByRole('button', { name })).toHaveCount(0)
    }
    await expect(landlord.page.getByRole('link', { name: 'Sign In' })).toBeVisible()
    await expectNoHorizontalOverflow(landlord.page, 'landlord view')

    await landlord.page.getByRole('button', { name: 'Acknowledge viewing this packet' }).click()
    await expect(landlord.page.getByTestId('ack-done')).toBeVisible()
    await expect(landlord.page.getByTestId('share-status-label')).toHaveText('Receipt acknowledged through the link (identity not verified) (UTC)')

    // The landlord cannot open the property itself.
    await landlord.page.goto(`/property/${propertyId}/baseline`)
    await expect(landlord.page).toHaveURL(/\/signin\?next=/)
    landlord.guards.assertClean()
    await landlord.context.close()

    // The tenant sees the acknowledgement, and the log holds exactly what happened.
    await page.reload()
    await expect(page.getByTestId('share-status-label')).toHaveText('Receipt acknowledged through the link (identity not verified) (UTC)')
    const kinds = (await adminDb.from('share_events').select('kind').eq('share_link_id', link.id).order('at_utc')).data!.map((e) => e.kind)
    expect(kinds).toEqual(['created', 'notice_sent', 'opened', 'acknowledged'])
    // The acknowledgement names the exact packet that was on screen; the tenant could not have written it.
    const ack = (await adminDb.from('share_events').select('snapshot_sha256').eq('share_link_id', link.id).eq('kind', 'acknowledged').single()).data!
    expect(ack.snapshot_sha256).toMatch(/^[0-9a-f]{64}$/)

    // Revoking switches the link off at once.
    await page.getByRole('button', { name: /^Revoke/ }).click()
    await page.getByRole('button', { name: 'Confirm revoke' }).click()
    await expect(page.getByTestId('share-status-label')).toHaveText('Link revoked (UTC)')
    const after = await fetch(shareUrl.replace('/share/', '/api/share/'))
    expect(after.status).toBe(404)
  })

  test('8b · userB is blocked by RLS from reading or changing userA’s property and evidence', async ({ browser }, info) => {
    const b = await newPage(browser, `${info.project.name}/userB`, info.project.use.baseURL!, info.project.use as never)
    await b.page.goto('/signin')
    await b.page.getByRole('tab', { name: 'Create account' }).click()
    await b.page.getByLabel('Name').fill('Bharat Other')
    await b.page.getByLabel('Email').fill(emailB)
    await b.page.getByLabel('Password').fill(PASSWORD)
    registerUser(emailB)
    await b.page.getByRole('button', { name: 'Create account' }).click()
    await expect(b.page.getByRole('heading', { name: 'My Properties' })).toBeVisible()
    await expect(b.page.getByText('No rentals yet')).toBeVisible()

    // The UI: userA's property does not exist for userB.
    b.guards.allow(404)
    await b.page.goto(`/property/${propertyId}/baseline`)
    await expect(b.page.getByText('Could not open this property')).toBeVisible()
    await expect(b.page.getByText(/Property not found/)).toBeVisible()
    b.guards.assertClean()
    await b.context.close()

    // The database, directly through the Data API as userB.
    const { client: asB, jwt: jwtB } = await signedInClient(emailB, PASSWORD)
    const evidenceA = (await adminDb.from('evidence_items').select('id, storage_key').eq('workspace_id', propertyId)).data!
    const roomA = (await adminDb.from('rooms').select('id').eq('workspace_id', propertyId).limit(1).single()).data!
    const linkA = (await adminDb.from('share_links').select('id').eq('workspace_id', propertyId).single()).data!
    expect(evidenceA.length).toBe(4)

    expect((await asB.from('workspaces').select('id').eq('id', propertyId)).data).toEqual([])
    expect((await asB.from('evidence_items').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect((await asB.from('claims').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect((await asB.from('share_events').select('id').eq('share_link_id', linkA.id)).data).toEqual([])
    expect((await asB.from('workspaces').update({ name: 'hijacked' }).eq('id', propertyId).select()).data).toEqual([])
    expect((await asB.from('claims').delete().eq('workspace_id', propertyId).select()).data).toEqual([])
    // Clients can no longer delete evidence through the Data API at all (server route only); B's attempt is refused outright.
    expect((await asB.from('evidence_items').delete().eq('workspace_id', propertyId).select()).error).not.toBeNull()
    expect((await asB.from('rooms').insert({ workspace_id: propertyId, name: 'Injected' }).select()).error).not.toBeNull()
    expect(
      (await asB.from('evidence_items').insert({ workspace_id: propertyId, room_id: roomA.id, phase: 'move_in', storage_key: `${propertyId}/injected`, sha256: 'a'.repeat(64), mime: 'image/jpeg', bytes: 1, provenance: 'live_chain' }).select()).error,
    ).not.toBeNull()
    expect((await asB.from('share_events').insert({ share_link_id: linkA.id, kind: 'acknowledged' }).select()).error).not.toBeNull()

    // userA's data is untouched.
    expect((await adminDb.from('workspaces').select('name').eq('id', propertyId).single()).data!.name).toBe('E2E Flat 12, Green Park')
    expect((await adminDb.from('claims').select('id').eq('workspace_id', propertyId)).data).toHaveLength(2)
    expect((await adminDb.from('evidence_items').select('id').eq('workspace_id', propertyId)).data).toHaveLength(4)

    // The storage API applies the same rules (it asks the database as the caller).
    const api = (path: string, init: RequestInit = {}) =>
      fetch(`${info.project.use.baseURL}${path}`, { ...init, headers: { authorization: `Bearer ${jwtB}`, 'content-type': 'application/json', ...(init.headers ?? {}) } })
    expect((await api('/api/evidence/urls', { method: 'POST', body: JSON.stringify({ workspaceId: propertyId }) })).status).toBe(404)
    expect((await api('/api/evidence/upload-url', { method: 'POST', body: JSON.stringify({ workspaceId: propertyId, mime: 'image/jpeg', bytes: 10, sha256: 'a'.repeat(64) }) })).status).toBe(404)
    expect((await api(`/api/evidence/${evidenceA[0].id}`, { method: 'DELETE' })).status).toBe(404)
    expect((await api(`/api/workspaces/${propertyId}/purge`, { method: 'POST' })).status).toBe(404)
    expect((await fetch(`${info.project.use.baseURL}/api/evidence/urls`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspaceId: propertyId }) })).status).toBe(401)
    for (const e of evidenceA) expect((await bucket.head(e.storage_key)).ServerSideEncryption).toBe('AES256')

    // userA cannot forge landlord events or rewrite a sealed hash either.
    const { client: asA } = await signedInClient(emailA, PASSWORD)
    expect((await asA.from('share_events').insert({ share_link_id: linkA.id, kind: 'opened' }).select()).error).not.toBeNull()
    expect((await asA.from('evidence_items').update({ sha256: 'b'.repeat(64) }).eq('id', evidenceA[0].id).select()).error).not.toBeNull()
  })

  test('9 · typed PURGE deletes every photo and evidence record, and they stay gone after reload', async () => {
    await page.getByRole('link', { name: /Deductions/ }).click()
    await page.getByRole('button', { name: 'Purge All Property Evidence' }).click()
    const confirm = page.getByRole('button', { name: /^Purge evidence/ })
    await expect(confirm).toBeDisabled()
    await page.getByLabel('Type PURGE to confirm').fill('purge')
    await expect(confirm).toBeDisabled()
    await page.getByLabel('Type PURGE to confirm').fill('PURGE')
    await expect(confirm).toBeEnabled()
    await expectNoHorizontalOverflow(page, 'purge dialog')
    await confirm.click()
    await expect(page.getByTestId('purge-receipt')).toHaveText(/^4 photo files and \d+ records deleted on \d{2} \w{3} \d{4}, \d{2}:\d{2} UTC\.$/)
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByTestId('privacy-card')).toContainText('0 photos held for this property')

    await page.reload()
    await expect(page.getByTestId('privacy-card')).toContainText('0 photos held for this property')
    await page.getByRole('link', { name: /^Move-in/ }).click()
    await expect(page.getByTestId('fixture-card')).toHaveCount(0)
    await page.getByRole('link', { name: /^Report/ }).click()
    await expect(page.getByRole('button', { name: 'Create share link' })).toBeVisible()

    expect((await adminDb.from('evidence_items').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect((await adminDb.from('hash_chain').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect((await adminDb.from('share_links').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect(await bucket.count(`${propertyId}/`)).toBe(0)
    const receipt = (await adminDb.from('purge_receipts').select('objects_deleted, rows_deleted').eq('workspace_id', propertyId).single()).data!
    expect(receipt.objects_deleted).toBe(4)
    // Purge now also removes claims and saved calculations (they hold the tenant's descriptions); the property record stays.
    expect((await adminDb.from('claims').select('id').eq('workspace_id', propertyId)).data).toEqual([])
    expect((await adminDb.from('audit_runs').select('id').eq('workspace_id', propertyId)).data).toEqual([])

    // The old landlord link no longer opens anything.
    const res = await fetch(shareUrl.replace('/share/', '/api/share/'))
    expect(res.status).toBe(404)
  })

  test('10 · dispute without a move-in record: deductions, a private document, export and local verification', async () => {
    await page.goto('/properties')
    await page.getByTestId('start-dispute').click()
    await expect(page).toHaveURL(/\/start\/dispute$/)
    await page.getByLabel('Which place?').fill('E2E Dispute Flat')
    await page.getByLabel('Security deposit paid (₹)').fill('50000')
    await page.getByLabel('Move-out date').fill('2025-08-31')
    await page.getByRole('button', { name: 'Start reviewing' }).click()
    await expect(page).toHaveURL(/\/property\/[0-9a-f-]{36}\/audit$/)
    const disputeId = /property\/([0-9a-f-]{36})\//.exec(page.url())![1]
    expect((await adminDb.from('workspaces').select('mode, lease_start').eq('id', disputeId).single()).data).toEqual({ mode: 'dispute', lease_start: null })
    await expect(page.getByRole('link', { name: /^Move-in/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'Add claim' }).click()
    await page.getByLabel('What is the charge for?').fill('Carpet replacement')
    await page.getByLabel('Type of work').selectOption({ label: 'Carpet' })
    await page.getByLabel('Amount claimed (₹)').fill('20000')
    await page.getByRole('button', { name: 'Add claim and audit' }).click()
    const card = page.getByTestId('claim-card').filter({ hasText: 'Carpet replacement' })
    await expect(card).toHaveAttribute('data-status', 'documentation_pending')
    await card.getByText('How this was worked out').click()
    await expect(card).toContainText('The move-in date is not known, so no age adjustment was applied')
    expect(await ledger(page)).toEqual({ deposit: '₹50,000', claimed: '₹20,000', supported: '₹0', refund: '₹30,000to₹50,000' })

    await page.getByRole('link', { name: /^Evidence/ }).click()
    await page.getByRole('button', { name: 'Add document' }).click()
    await page.getByLabel('What is it?').selectOption({ label: 'Deduction statement from the landlord' })
    await page.getByLabel(/^File/).setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% E2E deduction statement\n') })
    await page.getByRole('button', { name: /Save document/ }).click()
    await expect(page.getByTestId('document-row')).toContainText('Private')
    const doc = (await adminDb.from('evidence_items').select('kind, in_packet, mime, phase, room_id').eq('workspace_id', disputeId).single()).data!
    expect(doc).toEqual({ kind: 'deduction_statement', in_packet: false, mime: 'application/pdf', phase: 'other', room_id: null })

    await page.getByRole('link', { name: /^Report/ }).click()
    const download = page.waitForEvent('download')
    await page.getByTestId('export-bundle').click()
    const file = await download
    // No time authority is configured locally, so the bundle is honestly marked unanchored.
    expect(file.suggestedFilename()).toMatch(/^cleardeposit-bundle-\d{8}-[0-9a-f]{8}-UNANCHORED\.zip$/)
    await expect(page.getByTestId('export-result')).toContainText('Not anchored')
    expect((await adminDb.from('audit_runs').select('rules_version').eq('workspace_id', disputeId)).data).toEqual([{ rules_version: 'assessment-2.0.0' }])

    const path = await file.path()
    await page.goto('/verify')
    await page.getByTestId('verify-input').setInputFiles(path)
    await expect(page.getByTestId('verify-overall-status')).toHaveText('Intact, but not anchored')
    await expect(page.getByTestId('axis-integrity-status')).toHaveText('Files match the supplied fingerprints')
    await expect(page.getByTestId('axis-time-status')).toHaveText('No independent timestamps')
    await expect(page.getByTestId('axis-repro-status')).toHaveText('Figures reproduced')
    // The private document was not exported.
    await expect(page.getByTestId('verify-item')).toHaveCount(0)
  })
})
