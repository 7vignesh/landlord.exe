// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CompareSlider } from '@/components/CompareSlider'
import { GhostCapture, GHOST_DEFAULT, GHOST_MAX } from '@/components/GhostCapture'

afterEach(cleanup)

describe('CompareSlider', () => {
  const setup = () => render(<CompareSlider beforeSrc="/b.svg" afterSrc="/a.svg" alt="Kitchen" />)

  it('starts in the middle and is exposed as an accessible slider', () => {
    setup()
    const slider = screen.getByRole('slider', { name: 'Compare Move-in and Move-out photos' })
    expect(slider.getAttribute('aria-valuenow')).toBe('50')
    expect(slider.getAttribute('aria-valuemin')).toBe('0')
    expect(slider.getAttribute('aria-valuemax')).toBe('100')
    expect(slider.getAttribute('aria-valuetext')).toBe('50% Move-in, 50% Move-out')
  })

  it('moves with the arrow keys, bigger with Shift, and stops at the ends', async () => {
    setup()
    const slider = screen.getByRole('slider')
    slider.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(slider.getAttribute('aria-valuenow')).toBe('52')
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}')
    expect(slider.getAttribute('aria-valuenow')).toBe('62')
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(slider.getAttribute('aria-valuenow')).toBe('58')
    await userEvent.keyboard('{End}')
    expect(slider.getAttribute('aria-valuenow')).toBe('100')
    await userEvent.keyboard('{ArrowRight}')
    expect(slider.getAttribute('aria-valuenow')).toBe('100')
    await userEvent.keyboard('{Home}')
    expect(slider.getAttribute('aria-valuenow')).toBe('0')
  })

  it('reveals the move-in photo from the left by clipping it at the handle', async () => {
    setup()
    const before = screen.getByAltText('Kitchen: Move-in') as HTMLImageElement
    expect(before.style.clipPath).toBe('inset(0 50% 0 0)')
    screen.getByRole('slider').focus()
    await userEvent.keyboard('{End}')
    expect(before.style.clipPath).toBe('inset(0 0% 0 0)')
  })

  it('follows a drag across the photo', () => {
    setup()
    const box = screen.getByTestId('compare-slider')
    box.getBoundingClientRect = () => ({ left: 100, width: 200, top: 0, height: 150, right: 300, bottom: 150, x: 100, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(box, { clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(box, { clientX: 250, pointerId: 1 })
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('75')
    fireEvent.pointerUp(box, { pointerId: 1 })
    fireEvent.pointerMove(box, { clientX: 120, pointerId: 1 })
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('75')
  })

  it('explains itself when a photo is not on this device', () => {
    render(<CompareSlider beforeSrc="" afterSrc="/a.svg" alt="x" />)
    expect(screen.getByText(/stored on another device/)).toBeTruthy()
  })
})

// Base UI hides the thumb until it measures layout, which jsdom cannot do, so the role query cannot see it.
// The input is found by its aria-label instead; scripts/smoke.mjs checks the same slider by role in a real browser.
const opacityThumb = () => screen.getByLabelText('Ghost overlay opacity') as HTMLInputElement

describe('GhostCapture', () => {
  const setup = (onChange = vi.fn()) => {
    render(<GhostCapture baselineUrl="/demo/kitchen-move-in.svg" baselineAlt="Move-in kitchen" onChange={onChange} />)
    return onChange
  }

  it('overlays the move-in photo at 40% by default and caps the slider at 85%', () => {
    setup()
    expect(GHOST_DEFAULT).toBe(40)
    expect(GHOST_MAX).toBe(85)
    const overlay = screen.getByTestId('ghost-overlay') as HTMLImageElement
    expect(overlay.src).toContain('/demo/kitchen-move-in.svg')
    expect(overlay.style.opacity).toBe('0.4')
    const thumb = opacityThumb()
    expect(thumb.type).toBe('range')
    expect(thumb.min).toBe('0')
    expect(thumb.max).toBe('85')
    expect(thumb.getAttribute('aria-valuenow')).toBe('40')
  })

  it('changes the overlay opacity with the keyboard but never past 85%', async () => {
    setup()
    opacityThumb().focus()
    await userEvent.keyboard('{ArrowRight}')
    expect((screen.getByTestId('ghost-overlay') as HTMLImageElement).style.opacity).toBe('0.41')
    await userEvent.keyboard('{End}')
    expect((screen.getByTestId('ghost-overlay') as HTMLImageElement).style.opacity).toBe('0.85')
    await userEvent.keyboard('{Home}')
    expect((screen.getByTestId('ghost-overlay') as HTMLImageElement).style.opacity).toBe('0')
  })

  it('reports an uploaded photo to the parent and offers a retake', async () => {
    const onChange = setup()
    const file = new File([Uint8Array.of(1, 2, 3)], 'moveout.png', { type: 'image/png' })
    await userEvent.upload(screen.getByTestId('ghost-file'), file)
    expect(onChange).toHaveBeenLastCalledWith(file)
    expect(screen.getByAltText('Your move-out photo')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /Retake/ }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('can switch to a side-by-side layout with no overlay', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: /Side by side/ }))
    expect(screen.queryByTestId('ghost-overlay')).toBeNull()
    // Shown once in the bezel header and once as the figure caption for screen readers.
    expect(screen.getAllByText('Move-in').length).toBeGreaterThan(0)
    expect(screen.getByText('No move-out photo yet')).toBeTruthy()
  })

  it('tells the user when the camera is unavailable instead of failing', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: /Open camera/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/camera/i)
  })
})
