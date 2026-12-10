import { cn } from '@/lib/utils'
import { APP_NAME, APP_NAME_PARTS } from '@/lib/brand'

/**
 * The landlord.exe mark: a charcoal tile holding a lime receipt slip with a perforated bottom edge and two
 * charcoal lines. Original artwork; the same drawing is public/favicon.svg.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-7 shrink-0 rounded-[8px] dark:ring-1 dark:ring-hairline', className)}>
      <rect width="32" height="32" rx="8" fill="#151515" />
      <path d="M9 6.5h14v19l-2.33-1.6-2.34 1.6-2.33-1.6-2.33 1.6-2.34-1.6L9 25.5Z" fill="#C5F84B" />
      <path d="M12 11.5h8M12 15.5h5.5" stroke="#151515" strokeWidth="2" strokeLinecap="round" />
      <path d="m18.4 19.6 1.3 1.3 2.4-2.5" fill="none" stroke="#151515" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * The wordmark: "landlord" in the sans, ".exe" in the mono on a lime chip. Screen readers read the plain name.
 * It scales with the surrounding font size. `compact` shows only the mark below 380px wide (very small phones);
 * `compact="sm"` shows only the mark below the sm breakpoint, for headers with more controls.
 */
export function Wordmark({ className, mark = true, compact = false }: { className?: string; mark?: boolean; compact?: boolean | 'sm' }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-bold tracking-[-0.03em] text-ink', className)}>
      {mark && <BrandMark className="size-[1.75em]" />}
      <span aria-hidden className={cn('items-baseline', compact === 'sm' ? 'hidden sm:inline-flex' : compact ? 'hidden min-[380px]:inline-flex' : 'inline-flex')}>
        {APP_NAME_PARTS.base}
        <span className="wordmark-ext ml-px rounded-[0.3em] bg-lime px-[0.28em] py-[0.04em] text-[0.86em] tracking-[-0.02em] text-on-lime">{APP_NAME_PARTS.ext}</span>
      </span>
      <span className="sr-only">{APP_NAME}</span>
    </span>
  )
}