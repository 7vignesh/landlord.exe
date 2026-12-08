import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { applyTheme, readPreference, resolveTheme, savePreference, systemPrefersDark, watchSystemTheme, type ThemePreference } from '@/lib/theme'
import { cn } from '@/lib/utils'

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'system', label: 'System theme', icon: Monitor },
  { value: 'dark', label: 'Dark theme', icon: Moon },
]

/** Light / system / dark switch. The choice is saved on this device; "system" follows the OS live. */
export function ThemeToggle({ className }: { className?: string }) {
  const [pref, setPref] = useState<ThemePreference>(readPreference)

  // Keep <html> in step with the choice, and with the OS while the choice is "system".
  useEffect(() => {
    applyTheme(resolveTheme(pref, systemPrefersDark()))
    if (pref !== 'system') return
    return watchSystemTheme((dark) => applyTheme(resolveTheme('system', dark)))
  }, [pref])

  function choose(next: ThemePreference) {
    savePreference(next)
    setPref(next)
  }

  return (
    <div role="radiogroup" aria-label="Colour theme" className={cn('flex items-center gap-0.5 rounded-lg border border-hairline bg-sheet p-0.5', className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = pref === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => choose(value)}
            className={cn(
              'grid size-7 place-items-center rounded-md transition-colors duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none',
              active ? 'bg-primary text-primary-foreground' : 'text-ink-3 hover:bg-muted hover:text-ink',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
