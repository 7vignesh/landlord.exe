import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The calibrated photo-inspection bezel: an obsidian frame so photos read with true contrast
 * on the warm paper workspace. `controls` float inside the viewport; `header` and `footer` sit above and below it,
 * still inside the bezel. Labels go in the header, never on the photo, so they cannot cover the photo's own content.
 */
export function PhotoStage({ children, controls, header, footer, className }: { children: ReactNode; controls?: ReactNode; header?: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-[20px] bg-obsidian p-1.5 text-snow sm:p-2', className)}>
      {header && <div className="px-1.5 pt-0.5 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-300 uppercase sm:px-2">{header}</div>}
      <div className="relative overflow-hidden rounded-[14px]">
        {children}
        {controls && <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">{controls}</div>}
      </div>
      {footer && <div className="px-2.5 pt-2.5 pb-1.5 sm:px-3">{footer}</div>}
    </div>
  )
}

/** Segmented control that floats over the photo. */
export function StagePill<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; short?: string; icon: ReactNode }[]
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="pointer-events-auto flex max-w-full gap-0.5 rounded-full border border-white/10 bg-obsidian/90 p-1 backdrop-blur-sm">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            aria-label={o.short ? o.label : undefined}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex h-11 min-w-0 items-center gap-1.5 rounded-full px-3 sm:h-8 text-xs font-semibold whitespace-nowrap transition-colors duration-150 ease-out [&_svg]:size-3.5 [&_svg]:shrink-0',
              'focus-visible:ring-2 focus-visible:ring-signal focus-visible:outline-none',
              active ? 'bg-paper text-ink' : 'text-zinc-300 hover:bg-sheet/10 hover:text-white',
            )}
          >
            {o.icon}
            {o.short ? (
              <>
                <span className="sm:hidden" aria-hidden>{o.short}</span>
                <span className="hidden sm:inline" aria-hidden>{o.label}</span>
              </>
            ) : (
              o.label
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Rule-of-thirds and centre guides in the signal colour, used while aligning a ghost overlay. */
export function AlignmentGuides() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className="absolute inset-y-0 left-1/3 w-px bg-signal/35" />
      <div className="absolute inset-y-0 left-2/3 w-px bg-signal/35" />
      <div className="absolute inset-x-0 top-1/3 h-px bg-signal/35" />
      <div className="absolute inset-x-0 top-2/3 h-px bg-signal/35" />
      <div className="absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2">
        <div className="absolute top-1/2 left-0 h-px w-full bg-signal" />
        <div className="absolute top-0 left-1/2 h-full w-px bg-signal" />
      </div>
    </div>
  )
}
