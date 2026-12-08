// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeToggle } from '@/components/ThemeToggle'
import { THEME_STORAGE_KEY } from '@/lib/theme'

/** A controllable prefers-color-scheme media query. */
function mockSystem(dark: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  const mq = {
    matches: dark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) => listeners.delete(fn),
  }
  vi.spyOn(window, 'matchMedia').mockImplementation(() => mq as unknown as MediaQueryList)
  return {
    flip(next: boolean) {
      mq.matches = next
      listeners.forEach((fn) => fn({ matches: next } as MediaQueryListEvent))
    },
    listeners,
  }
}

const isDark = () => document.documentElement.classList.contains('dark')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.className = ''
})

describe('ThemeToggle', () => {
  it('offers light, system and dark, with system selected by default', () => {
    mockSystem(false)
    render(<ThemeToggle />)
    const group = screen.getByRole('radiogroup', { name: 'Colour theme' })
    expect(group).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'System theme' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Light theme' }).getAttribute('aria-checked')).toBe('false')
    expect(isDark()).toBe(false)
  })

  it('follows a dark OS preference in system mode, live', () => {
    const system = mockSystem(true)
    render(<ThemeToggle />)
    expect(isDark()).toBe(true)
    system.flip(false)
    expect(isDark()).toBe(false)
    system.flip(true)
    expect(isDark()).toBe(true)
  })

  it('switches to dark, remembers it, and stops following the OS', async () => {
    const system = mockSystem(false)
    render(<ThemeToggle />)
    await userEvent.click(screen.getByRole('radio', { name: 'Dark theme' }))
    expect(isDark()).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(screen.getByRole('radio', { name: 'Dark theme' }).getAttribute('aria-checked')).toBe('true')
    expect(system.listeners.size).toBe(0)
    system.flip(false)
    expect(isDark()).toBe(true)
  })

  it('restores a saved choice on the next visit', () => {
    mockSystem(true)
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    render(<ThemeToggle />)
    expect(isDark()).toBe(false)
    expect(screen.getByRole('radio', { name: 'Light theme' }).getAttribute('aria-checked')).toBe('true')
  })

  it('going back to system clears the saved choice', async () => {
    mockSystem(false)
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    render(<ThemeToggle />)
    await userEvent.click(screen.getByRole('radio', { name: 'System theme' }))
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(isDark()).toBe(false)
  })
})
