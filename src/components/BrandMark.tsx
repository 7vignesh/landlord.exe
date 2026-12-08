import { cn } from '@/lib/utils'

/** The ClearDeposit seal: an obsidian tile with a shield and a signal-orange tick. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-7 shrink-0 rounded-[8px] dark:ring-1 dark:ring-hairline', className)}>
      <rect width="32" height="32" rx="8" fill="#18181B" />
      <path d="M16 6.5 24 9.5v6.2c0 4.9-3.3 8.6-8 9.8-4.7-1.2-8-4.9-8-9.8V9.5l8-3Z" fill="none" stroke="#FAFAFA" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="m12.4 15.9 2.5 2.5 4.9-5.1" fill="none" stroke="#F04E23" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
