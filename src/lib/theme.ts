/**
 * Light / dark / system theme. The inline script in index.html applies the saved theme before the
 * first paint (no flash); this module owns the same logic for the running app. Keep the two in sync.
 */
export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

/** Kept from ClearDeposit so saved preferences survive the rename. */
export const THEME_STORAGE_KEY = 'cleardeposit-theme'
export const THEME_COLORS: Readonly<Record<ResolvedTheme, string>> = { light: '#F5F4EF', dark: '#121211' }

const PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system']
const DARK_QUERY = '(prefers-color-scheme: dark)'

export function readPreference(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): ThemePreference {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY)
    return PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : 'system'
  } catch {
    return 'system'
  }
}

export function savePreference(pref: ThemePreference, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage()): void {
  try {
    if (pref === 'system') storage?.removeItem(THEME_STORAGE_KEY)
    else storage?.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // Private mode or storage disabled: the choice lasts for this page only.
  }
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

export function resolveTheme(pref: ThemePreference, prefersDark: boolean): ResolvedTheme {
  return pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref
}

/** Puts the resolved theme on <html>: the `dark` class, `color-scheme`, and the browser UI colour. */
export function applyTheme(theme: ResolvedTheme, doc: Document = document): void {
  const root = doc.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme])
}

/** Calls `onChange` when the OS switches between light and dark. Returns an unsubscribe function. */
export function watchSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(DARK_QUERY)
  const handler = (e: MediaQueryListEvent) => onChange(e.matches)
  mq.addEventListener?.('change', handler)
  return () => mq.removeEventListener?.('change', handler)
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}
