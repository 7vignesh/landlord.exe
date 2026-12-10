import { RotateCcw, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { actionableMessage } from '@/lib/errors'

/** An error shown where the action happened (inside the dialog), announced to screen readers, with a retry. */
export function ActionError({ message, onRetry, retryLabel = 'Try again' }: { message: string | null | undefined; onRetry?: () => void; retryLabel?: string }) {
  if (!message) return null
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" data-testid="action-error">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">That did not work</p>
        <p className="mt-0.5 break-words">{actionableMessage(message)}</p>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" className="mt-2 h-11 bg-sheet sm:h-8" onClick={onRetry}>
            <RotateCcw aria-hidden /> {retryLabel}
          </Button>
        )}
      </div>
    </div>
  )
}