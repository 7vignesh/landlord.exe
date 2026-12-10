import { expect, test } from '@playwright/test'
import { attachGuards, expectNoHorizontalOverflow, fixture, registerUser, uniqueEmail } from './support'

/**
 * Signed-in workflow at extra widths (320, 768, 1024), with a throwaway account per width. Each account is registered
 * with registerUser, so global teardown deletes the user, its rows (cascade) and its stored objects.
 * Synthetic data only. Runs once (desktop project) to keep the run short; each test sets its own viewport.
 */
const PASSWORD = 'E2e-Correct-Horse-42'
// Screenshots go to the ignored Playwright output folder, so test runs never modify the committed design inventory.
const shots = 'test-results/signed-in-widths'

for (const width of [320, 768, 1024]) {
  test(`signed in at ${width}px: dashboard, start, capture, deductions, report, purge`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280x800', 'one run is enough; the viewport is set below')
    await page.setViewportSize({ width, height: width < 700 ? 800 : 900 })
    attachGuards(page, `signed-in-${width}`)
    const email = uniqueEmail(`w${width}`, info.project.name)

    await page.goto('/signin')
    await page.getByRole('tab', { name: 'Create account' }).click()
    await page.getByLabel('Name').fill('Width Tester')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(PASSWORD)
    registerUser(email)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('heading', { name: 'My Properties' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'landlord.exe home' })).toBeVisible()
    await expectNoHorizontalOverflow(page, `properties ${width}`)
    await page.screenshot({ path: `${shots}/${width}-signed-in-properties-empty.png`, fullPage: true })

    await page.getByTestId('start-protect').click()
    await page.getByLabel('Which place?').fill(`Width Flat ${width}`)
    await page.getByLabel('Move-in date').fill('2024-01-01')
    await page.getByLabel('Lease end or expected move-out').fill('2025-12-31')
    await page.getByLabel(/Security deposit paid/).fill('60000')
    await expectNoHorizontalOverflow(page, `start ${width}`)
    await page.getByRole('button', { name: 'Start documenting' }).click()
    await expect(page).toHaveURL(/\/baseline$/)

    await page.getByRole('button', { name: 'Take a new photo', exact: true }).click()
    await page.locator('#live-file').setInputFiles(fixture('wall-baseline.jpg'))
    await page.getByLabel('What is shown (fixture)').fill('Living wall')
    await page.getByRole('button', { name: 'Save photo' }).click()
    await expect(page.getByTestId('capture-result')).toBeVisible({ timeout: 45_000 })
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expectNoHorizontalOverflow(page, `baseline ${width}`)
    await page.screenshot({ path: `${shots}/${width}-signed-in-baseline.png`, fullPage: true })

    await page.getByRole('link', { name: /Deductions/ }).click()
    await page.getByRole('button', { name: 'Add claim' }).click()
    await page.getByLabel('What is the charge for?').fill('Repaint living wall')
    await page.getByLabel('Type of work').selectOption({ label: 'Painting' })
    await page.getByLabel(/Amount claimed/).fill('12000')
    await page.getByRole('button', { name: 'Add claim and audit' }).click()
    await expect(page.getByTestId('claim-card')).toHaveCount(1)
    await expectNoHorizontalOverflow(page, `deductions ${width}`)
    await page.screenshot({ path: `${shots}/${width}-signed-in-deductions.png`, fullPage: true })

    await page.getByTestId('open-report').click()
    await expect(page.getByTestId('report')).toBeVisible()
    // Real (non-demo) evidence keeps the server-processing wording and never shows the demo disclosure.
    await expect(page.getByTestId('r-demo-processing')).toHaveCount(0)
    await expectNoHorizontalOverflow(page, `report ${width}`)

    await page.getByRole('link', { name: /Deductions/ }).click()
    await page.getByRole('button', { name: /Purge All Property Evidence/i }).click()
    await expect(page.getByTestId('purge-scope')).toContainText('Deduction entries and saved calculations')
    await page.getByLabel('Type PURGE to confirm').fill('PURGE')
    await page.getByRole('button', { name: /^Purge evidence/ }).click()
    await expect(page.getByTestId('purge-receipt')).toBeVisible()
    await expectNoHorizontalOverflow(page, `purge ${width}`)
  })
}
