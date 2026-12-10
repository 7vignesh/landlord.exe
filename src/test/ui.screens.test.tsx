// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DEMO, preloadPages, renderApp } from './render'

beforeAll(preloadPages, 30_000)
afterEach(cleanup)

describe('landing page (no login wall)', () => {
  it('shows the value proposition, the three entry points and the no-login demo', async () => {
    renderApp('/')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe("Your landlord's maths isn't mathing.")
    expect(screen.getByTestId('launch-demo').textContent).toContain('Try the live demo')
    expect(screen.getAllByRole('link', { name: /Document my rental/ }).every((l) => l.getAttribute('href') === '/start/protect')).toBe(true)
    expect(screen.getAllByRole('link', { name: /Review my deductions/ }).every((l) => l.getAttribute('href') === '/start/dispute')).toBe(true)
    expect(screen.getByRole('link', { name: 'Sign In' })).toBeTruthy()
    expect(screen.getByTestId('entry-protect').getAttribute('href')).toBe('/start/protect')
    expect(screen.getByTestId('entry-dispute').getAttribute('href')).toBe('/start/dispute')
    expect(screen.getByTestId('entry-verify').getAttribute('href')).toBe('/verify')
  })

  it('explains encryption, short-lived signed URLs and purge, and says where files really are', () => {
    renderApp('/')
    const banner = screen.getByTestId('privacy-banner')
    expect(banner.textContent).toContain('SSE-S3')
    expect(banner.textContent).toContain('signed')
    expect(banner.textContent).toContain('expire in minutes')
    expect(banner.textContent).toContain('purge')
    expect(screen.getByTestId('storage-note').textContent).toContain('S3 with SSE-S3 encryption and 5-minute signed URLs')
    expect(screen.getByTestId('storage-note').textContent).toContain('IndexedDB')
  })

  it('keeps Tier 1 and Tier 2 wording visibly different', () => {
    renderApp('/')
    // Production has no time authority, so the landing page shows the label new captures actually get.
    expect(screen.getAllByText('Live Capture (hash-chain)').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Retroactive / Self-Reported EXIF').length).toBeGreaterThan(0)
  })

  it('opens the demo in one click with no authentication', async () => {
    renderApp('/')
    await userEvent.click(screen.getByTestId('launch-demo'))
    expect(await screen.findByText('Unit 4B — Move-Out Checkout Simulation')).toBeTruthy()
    expect(screen.getByTestId('demo-banner')).toBeTruthy()
  })
})

describe('sharing, on the report step', () => {
  it('shows the exact unacknowledged status and a copyable read-only share link', async () => {
    renderApp(`${DEMO}/report`)
    const label = await screen.findByTestId('share-status-label')
    expect(label.textContent).toBe('No acknowledgement recorded. Link shared by tenant (self-logged, UTC)')
    const link = screen.getByLabelText('Read-only landlord share link') as HTMLInputElement
    expect(link.readOnly).toBe(true)
    expect(link.value).toMatch(/\/share\/demo$/)
    expect(screen.getByTestId('share-status-bar').textContent).toContain('02 Sep 2025, 09:00 UTC')
  })

  it('revokes the link after a confirmation, and offers a new one', async () => {
    renderApp(`${DEMO}/report`)
    await screen.findByTestId('share-status-bar', undefined, { timeout: 8000 })
    await userEvent.click(await screen.findByRole('button', { name: /^Revoke/ }))
    expect(screen.getByTestId('share-status-label').textContent).not.toBe('Link revoked (UTC)')
    await userEvent.click(screen.getByRole('button', { name: /Confirm revoke/ }))
    await waitFor(() => expect(screen.getByTestId('share-status-label').textContent).toBe('Link revoked (UTC)'))
    expect(screen.getByRole('button', { name: /Create a new link/ })).toBeTruthy()
    expect(screen.queryByLabelText('Read-only landlord share link')).toBeNull()
  })
})

describe('baseline screen', () => {
  it('has a tab per room and badges Tier 1 and Tier 2 photos differently', async () => {
    renderApp(`${DEMO}/baseline`)
    await screen.findByTestId('documents-panel')
    for (const room of ['Living Room', 'Kitchen', 'Bedroom', 'Bathroom']) {
      expect(screen.getByRole('tab', { name: new RegExp(room) })).toBeTruthy()
    }
    // Living room: Tier 1 hash-chain fallback
    expect(within(screen.getAllByTestId('fixture-card')[0]).getByText('SHA-256 + hash chain')).toBeTruthy()
    await userEvent.click(screen.getByRole('tab', { name: /Kitchen/ }))
    expect(within(await screen.findByTestId('fixture-card')).getByText('SHA-256 + TSA (simulated)')).toBeTruthy()
    await userEvent.click(screen.getByRole('tab', { name: /Bathroom/ }))
    const card = await screen.findByTestId('fixture-card')
    expect(card.getAttribute('data-provenance')).toBe('retro_exif')
    expect(within(card).getByText('Retroactive / Self-Reported EXIF')).toBeTruthy()
    expect(within(card).queryByText(/RFC 3161 token/)).toBeNull()
  })

  it('opens the Tier 2 import dialog with the honest warning', async () => {
    renderApp(`${DEMO}/baseline`)
    await userEvent.click(await screen.findByRole('button', { name: 'Import older photos' }))
    expect(await screen.findByText(/These photos are labelled/)).toBeTruthy()
    expect(screen.getByText(/WhatsApp and many messaging apps strip EXIF/)).toBeTruthy()
  })
})

describe('audit screen', () => {
  it('shows the totals, the refund range, and a status for every assessment', async () => {
    renderApp(`${DEMO}/audit`)
    const bar = await screen.findByTestId('summary-bar')
    const text = (id: string) => within(bar).getByTestId(id).textContent!.replace(/\s/g, '')
    expect(text('stat-deposit')).toBe('₹1,20,000')
    expect(text('stat-claimed')).toBe('₹55,650')
    expect(text('stat-supported')).toBe('₹11,550')
    expect(text('stat-refund-low')).toBe('₹94,950')
    expect(text('stat-refund-high')).toBe('₹1,08,450')
    expect(bar.textContent).toContain('waiting for itemized invoices')
    const cards = screen.getAllByTestId('claim-card')
    expect(cards.map((c) => c.getAttribute('data-status')).sort()).toEqual([
      'contradicted_by_move_in_evidence',
      'documentation_pending',
      'documentation_pending',
      'documented',
      'documented',
      'not_supported_by_age_assumption',
    ])
    for (const label of ['Move-in record shows this already', 'Past its assumed useful life', 'Waiting for an itemized invoice', 'Supported after an age adjustment']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
    // No verdict language anywhere on the screen.
    expect(document.body.textContent).not.toMatch(/verdict|Approved|Disputed:/)
  })

  it('shows missing evidence on the charge it affects, and how each figure was worked out', async () => {
    renderApp(`${DEMO}/audit`)
    const paint = (await screen.findAllByTestId('claim-card')).find((c) => c.textContent!.includes('Repainting living room and bedroom'))!
    expect(within(paint).getByTestId('claim-missing').textContent).toContain('The invoice or receipt number for this charge')
    const steps = within(paint).getByTestId('claim-steps').textContent!
    expect(steps).toContain('Age adjustment')
    expect(steps).toContain('Waiting for documents')
    const counter = screen.getAllByTestId('claim-card').find((c) => c.textContent!.includes('countertop burn'))!
    expect(within(counter).queryByTestId('claim-missing')).toBeNull()
    // Optional suggestions (an uploaded copy of a matching invoice) do not clutter a supported charge.
    const towel = screen.getAllByTestId('claim-card').find((c) => c.textContent!.includes('towel rail'))!
    expect(within(towel).queryByTestId('claim-missing')).toBeNull()
  })

  it('recomputes the totals as soon as a claim is added', async () => {
    renderApp(`${DEMO}/audit`)
    await screen.findByTestId('summary-bar')
    await userEvent.click(screen.getByRole('button', { name: 'Add claim' }))
    await userEvent.type(await screen.findByLabelText('What is the charge for?'), 'Door lock')
    await userEvent.type(screen.getByLabelText('Amount claimed (₹)'), '600')
    await userEvent.click(screen.getByRole('button', { name: 'Add claim and audit' }))
    expect(await screen.findByText('Door lock')).toBeTruthy()
    expect(screen.getByTestId('stat-claimed').textContent!.replace(/\s/g, '')).toBe('₹56,250')
    expect(screen.getByTestId('stat-supported').textContent!.replace(/\s/g, '')).toBe('₹12,150')
    expect(screen.getByTestId('stat-refund-high').textContent!.replace(/\s/g, '')).toBe('₹1,07,850')
    expect(screen.getByTestId('stat-refund-low').textContent!.replace(/\s/g, '')).toBe('₹94,350')
  })

  it('rejects a claim with no amount instead of saving it', async () => {
    renderApp(`${DEMO}/audit`)
    await userEvent.click(await screen.findByRole('button', { name: 'Add claim' }))
    await userEvent.type(await screen.findByLabelText('What is the charge for?'), 'Mystery fee')
    await userEvent.click(screen.getByRole('button', { name: 'Add claim and audit' }))
    expect((await screen.findByRole('alert')).textContent).toContain('amount claimed')
    expect(screen.queryByText('Mystery fee')).toBeNull()
  })

  it('generates a polite itemization request for the painting charge that is waiting for an invoice', async () => {
    renderApp(`${DEMO}/audit`)
    const paint = (await screen.findAllByTestId('claim-card')).find((c) => c.textContent!.includes('Repainting living room and bedroom'))!
    await userEvent.click(within(paint).getByRole('button', { name: 'Request itemization' }))
    const message = ((await screen.findByTestId('itemization-message')) as HTMLTextAreaElement).value
    expect(message).toContain('Repainting living room and bedroom (₹18,000)')
    expect(message).toContain('a copy of the invoice or receipt')
    expect(message.toLowerCase()).toContain('thank you')
    expect(message).not.toContain('Deep cleaning')
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toContain('https://wa.me/?text=')
    expect(screen.getByRole('link', { name: /Email/ }).getAttribute('href')).toMatch(/^mailto:/)
  })

  it('purges all evidence only after the typed confirmation, and shows a receipt', async () => {
    renderApp(`${DEMO}/audit`)
    await userEvent.click(await screen.findByRole('button', { name: 'Purge All Property Evidence' }))
    const confirm = await screen.findByRole('button', { name: /Purge evidence/ })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    await userEvent.type(screen.getByLabelText(/Type PURGE/), 'purge')
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    await userEvent.clear(screen.getByLabelText(/Type PURGE/))
    await userEvent.type(screen.getByLabelText(/Type PURGE/), 'PURGE')
    await userEvent.click(confirm)
    expect((await screen.findByTestId('purge-receipt')).textContent).toMatch(/8 photo files and \d+ records deleted on \d{2} \w{3} \d{4}, \d{2}:\d{2} UTC/)
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByTestId('privacy-card').textContent).toContain('0 photos held')
  })
})

describe('report', () => {
  it('lists every claim with its assessment, proof IDs and the final refund', async () => {
    renderApp(`${DEMO}/report`)
    const report = await screen.findByTestId('report')
    expect(within(report).getAllByTestId('report-claim')).toHaveLength(6)
    expect(within(report).getByTestId('r-refund').textContent).toBe('₹94,950 to ₹1,08,450')
    expect(within(report).getByTestId('r-final-refund').textContent).toBe('₹1,08,450')
    expect(within(report).getByTestId('r-final-refund-low').textContent).toBe('₹94,950')
    expect(report.textContent).toMatch(/HP-[0-9A-F]{10}/)
    expect(report.textContent).toContain('not legal advice')
    expect(report.textContent).toContain('Retroactive / Self-Reported EXIF')
    expect(report.textContent).toContain('does not show when or where a photo was taken')
    // The demo report says its evidence is synthetic and browser-local, and never claims server or time-authority processing.
    expect(within(report).getByTestId('r-demo-processing').textContent).toMatch(/computed in this browser; nothing was uploaded, stored on a server or sent to a time authority/)
    expect(report.textContent).not.toContain('checked again by the server')
    expect(report.textContent).not.toContain('captured live in the app')
    expect(report.textContent).not.toMatch(/existed by \d/)
    expect(report.textContent).toContain('assessment-2.0.0')
    expect(report.textContent).not.toMatch(/verdict/i)
    expect(within(report).getByTestId('report-message').textContent).toContain('If matching invoices arrive for every charge above')
  })

  it('shows before and after photos with their hashes for the pre-existing claim', async () => {
    renderApp(`${DEMO}/report`)
    const claim = (await screen.findAllByTestId('report-claim')).find((c) => c.textContent!.includes('countertop burn'))!
    expect(within(claim).getAllByRole('img').length).toBe(2)
    expect(claim.textContent).toContain('Move-in')
    expect(claim.textContent).toContain('Move-out')
    expect(claim.textContent).toMatch(/SHA-256\s*[0-9a-f]{64}/)
  })
})

describe('shared landlord view', () => {
  it('renders the demo packet read-only and refuses unknown tokens', async () => {
    renderApp('/share/demo')
    expect(await screen.findByTestId('report')).toBeTruthy()
    expect(screen.getByText(/Read-only/)).toBeTruthy()
    cleanup()
    renderApp('/share/unknown-token')
    expect(await screen.findByText('This link cannot be opened')).toBeTruthy()
  })
})

describe('routing', () => {
  it('sends signed-out visitors away from private properties but never from the demo', async () => {
    renderApp('/property/abc/baseline')
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy()
    cleanup()
    renderApp(`${DEMO}/baseline`)
    expect(await screen.findByTestId('documents-panel')).toBeTruthy()
  })
})
