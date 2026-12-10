// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DEMO, preloadPages, renderApp } from './render'

// Regression: "Done" (and Cancel) used to close the photo dialogs without resetting them, so reopening
// "Take a new photo" showed the previous photo's result instead of a fresh capture.
beforeAll(preloadPages, 60_000)
afterEach(cleanup)

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5)
const photo = (name: string) => new File([PNG as BlobPart], name, { type: 'image/png' })
const cards = () => screen.queryAllByTestId('fixture-card').length

async function openCapture() {
  await userEvent.click(await screen.findByRole('button', { name: 'Take a new photo' }))
  return screen.findByRole('dialog')
}
async function captureOne(dialog: HTMLElement, name: string) {
  fireEvent.change(dialog.querySelector('#live-pick')!, { target: { files: [photo(name)] } })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save photo' }))
  return within(dialog).findByTestId('capture-result', undefined, { timeout: 10_000 })
}

describe('photo capture dialog lifecycle', () => {
  it('Done closes and resets: reopening starts a fresh capture, and exactly one photo was added', async () => {
    renderApp(`${DEMO}/baseline`)
    await screen.findAllByTestId('fixture-card')
    const before = cards()
    await captureOne(await openCapture(), 'first.png')
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(cards()).toBe(before + 1))

    const again = await openCapture()
    expect(within(again).queryByTestId('capture-result')).toBeNull()
    expect(within(again).queryByAltText('Selected photo preview')).toBeNull()
    expect(within(again).getByRole('button', { name: 'Save photo' })).toHaveProperty('disabled', true)
    expect(cards()).toBe(before + 1)
  }, 30_000)

  it('Add another continues in the same dialog and adds a second photo', async () => {
    renderApp(`${DEMO}/baseline`)
    await screen.findAllByTestId('fixture-card')
    const before = cards()
    const dialog = await openCapture()
    await captureOne(dialog, 'one.png')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add another' }))
    expect(within(dialog).queryByTestId('capture-result')).toBeNull()
    await captureOne(dialog, 'two.png')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(cards()).toBe(before + 2))
  }, 30_000)

  it('Escape and Cancel discard the draft; reopening is fresh and nothing was saved', async () => {
    renderApp(`${DEMO}/baseline`)
    await screen.findAllByTestId('fixture-card')
    const before = cards()
    let dialog = await openCapture()
    fireEvent.change(dialog.querySelector('#live-pick')!, { target: { files: [photo('draft.png')] } })
    await within(dialog).findByAltText('Selected photo preview')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    dialog = await openCapture()
    expect(within(dialog).queryByAltText('Selected photo preview')).toBeNull()
    fireEvent.change(dialog.querySelector('#live-pick')!, { target: { files: [photo('draft2.png')] } })
    await within(dialog).findByAltText('Selected photo preview')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    dialog = await openCapture()
    expect(within(dialog).queryByAltText('Selected photo preview')).toBeNull()
    expect(cards()).toBe(before)
  }, 30_000)

  it('the close button after saving also resets', async () => {
    renderApp(`${DEMO}/baseline`)
    await screen.findAllByTestId('fixture-card')
    const dialog = await openCapture()
    await captureOne(dialog, 'x.png')
    await userEvent.click(within(dialog).getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(await openCapture()).queryByTestId('capture-result')).toBeNull()
  }, 30_000)
})

describe('import older photos dialog lifecycle', () => {
  it('Cancel discards selected photos; reopening starts empty', async () => {
    renderApp(`${DEMO}/baseline`)
    await userEvent.click(await screen.findByRole('button', { name: 'Import older photos' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(dialog.querySelector('#retro-files')!, { target: { files: [photo('old.png')] } })
    await within(dialog).findByTestId('retro-draft', undefined, { timeout: 10_000 })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Import older photos' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryAllByTestId('retro-draft')).toHaveLength(0)
    expect(within(dialog).queryByTestId('import-result')).toBeNull()
  }, 30_000)
})
