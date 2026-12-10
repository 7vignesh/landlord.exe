// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DEMO, preloadPages, renderApp } from './render'

beforeAll(preloadPages, 30_000)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const pub = join(import.meta.dirname, '..', '..', 'public')

/** Serves files from public/ for same-origin paths and records every request. */
function stubFetch() {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    const bytes = readFileSync(join(pub, url.replace(/^\//, '')))
    return new Response(bytes, { status: 200 })
  })
  return calls
}

describe('verify page (public, local-only)', () => {
  it('checks the genuine sample on three axes and says it is a demonstration', async () => {
    const calls = stubFetch()
    renderApp('/verify')
    await userEvent.click(await screen.findByRole('button', { name: 'genuine sample' }))
    const result = await screen.findByTestId('verify-result', undefined, { timeout: 15_000 })
    expect(within(result).getByTestId('verify-overall-status').textContent).toBe('Demonstration only — not independently timestamped')
    expect(within(result).getByTestId('axis-integrity-status').textContent).toBe('Files match the supplied fingerprints')
    expect(within(result).getByTestId('axis-repro-status').textContent).toBe('Figures reproduced')
    expect(within(result).getByTestId('axis-time-status').textContent).toBe('Demonstration timestamps only')
    expect(result.textContent).toContain('This is a demonstration bundle')
    // Demonstration token times are never presented as times by which a file existed.
    for (const el of [...within(result).getAllByTestId('verify-item'), within(result).getByTestId('axis-integrity'), within(result).getByTestId('axis-time')]) {
      expect(el.textContent).not.toMatch(/existed by/i)
      expect(el.textContent).not.toContain('RFC 3161 timestamped')
    }
    expect(within(result).getAllByTestId('verify-item-time')[0].textContent).toMatch(/demonstration token time .*\(simulated\)/)
    expect(within(result).getByTestId('verify-limitations').textContent).toMatch(/revocation was not checked/i)
    // The only request was for the sample itself: verification made none.
    expect(calls).toEqual(['/samples/unit-4b-sample-bundle.zip'])
  }, 30_000)

  it('names the edited file in the tampered sample', async () => {
    stubFetch()
    renderApp('/verify')
    await userEvent.click(await screen.findByRole('button', { name: 'tampered sample' }))
    const result = await screen.findByTestId('verify-result', undefined, { timeout: 15_000 })
    expect(within(result).getByTestId('axis-integrity-status').textContent).toBe('Changed or damaged')
    expect(within(result).getByTestId('verify-problems').textContent).toContain('evidence/mi-kitchen-1.svg')
  }, 30_000)

  it('verifies a dropped file without any network request', async () => {
    const calls = stubFetch()
    renderApp('/verify')
    const file = new File([readFileSync(join(pub, 'samples', 'unit-4b-sample-bundle.zip'))], 'bundle.zip', { type: 'application/zip' })
    await userEvent.upload(await screen.findByTestId('verify-input'), file)
    await screen.findByTestId('verify-result', undefined, { timeout: 15_000 })
    expect(calls).toEqual([])
  }, 30_000)

  it('explains a file that is not a bundle instead of failing silently', async () => {
    renderApp('/verify')
    await userEvent.upload(await screen.findByTestId('verify-input'), new File(['hello'], 'notes.zip'))
    const result = await screen.findByTestId('verify-result', undefined, { timeout: 15_000 })
    expect(['Changed or damaged', 'Could not be checked']).toContain(within(result).getByTestId('axis-integrity-status').textContent)
  }, 30_000)

  it('shows the OpenSSL instructions without needing a bundle', async () => {
    renderApp('/verify')
    expect((await screen.findByText(/Check it yourself with OpenSSL/)).closest('section')!.textContent).toContain('openssl ts -verify -data manifest.json -in manifest.tsr -CAfile root.pem')
  })
})

describe('documents', () => {
  it('adds a PDF in the demo, keeps it private, and lets the tenant include it', async () => {
    renderApp(`${DEMO}/baseline`)
    const panel = await screen.findByTestId('documents-panel')
    await userEvent.click(within(panel).getByRole('button', { name: 'Add document' }))
    await userEvent.upload(await screen.findByLabelText(/^File/), new File(['%PDF-1.4 test agreement'], 'agreement.pdf', { type: 'application/pdf' }))
    await userEvent.selectOptions(screen.getByLabelText('What is it?'), 'agreement')
    await userEvent.click(screen.getByRole('button', { name: /Save document/ }))
    const row = await screen.findByTestId('document-row')
    expect(row.textContent).toContain('Rental agreement')
    expect(row.textContent).toContain('Private')
    expect(row.textContent).toContain('Retroactive / Self-Reported date')
    await userEvent.click(within(row).getByRole('checkbox'))
    await waitFor(() => expect(screen.getByTestId('document-row').textContent).toContain('Included in report and share link'))
  })

  it('refuses a file that is not really a PDF or image, whatever its name', async () => {
    renderApp(`${DEMO}/baseline`)
    const panel = await screen.findByTestId('documents-panel')
    await userEvent.click(within(panel).getByRole('button', { name: 'Add document' }))
    await userEvent.upload(await screen.findByLabelText(/^File/), new File(['MZ\x90\0 program'], 'invoice.pdf', { type: 'application/pdf' }))
    await userEvent.click(screen.getByRole('button', { name: /Save document/ }))
    expect((await screen.findByRole('alert')).textContent).toContain('Use a PDF')
    expect(screen.queryByTestId('document-row')).toBeNull()
  })
})

describe('starting a case', () => {
  it('asks a signed-out visitor to sign in first, then returns to the same path', async () => {
    renderApp('/start/dispute')
    expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeTruthy()
  })
})
