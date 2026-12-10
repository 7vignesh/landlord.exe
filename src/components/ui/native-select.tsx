import * as React from 'react'
import { cn } from '@/lib/utils'

/** A styled native <select>. Native menus are the most reliable control on phones and with assistive tech. */
export function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        'h-11 w-full min-w-0 rounded-lg border border-field bg-sheet px-3 sm:h-10 text-base text-ink outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}
