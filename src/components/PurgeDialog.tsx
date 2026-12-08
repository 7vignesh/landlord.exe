import { useState } from 'react'
import { ShieldCheck, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import type { PurgeReceipt } from '@/lib/repo'
import { cn } from '@/lib/utils'

export const PURGE_CONFIRMATION = 'PURGE'

/** Typed-confirmation purge of every photo, token, hash-chain row and share link for one property. */
export function PurgeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { ws, mutate, busy } = useWorkspace()
  const [typed, setTyped] = useState('')
  const [receipt, setReceipt] = useState<PurgeReceipt | null>(null)
  const armed = typed === PURGE_CONFIRMATION

  function close(next: boolean) {
    if (!next) {
      setTyped('')
      setReceipt(null)
    }
    onOpenChange(next)
  }

  async function purge() {
    const result = await mutate((r) => r.purge())
    if (result.ok) setReceipt(result.value)
  }

  const items = [
    { label: 'Photo files', value: ws.evidence.length },
    { label: 'Share events', value: ws.share.events.length },
  ]

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold tracking-[-0.02em]">{receipt ? 'Evidence purged' : 'Purge all property evidence'}</DialogTitle>
          <DialogDescription className="text-ink-3">
            {receipt
              ? 'Everything below was deleted. Claims and lease details stay.'
              : `Permanently deletes every photo, timestamp token, hash-chain entry and share link for “${ws.name}”. Claims and lease details stay. This cannot be undone.`}
          </DialogDescription>
        </DialogHeader>

        {receipt ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
            <p className="eyebrow flex items-center gap-1.5 text-emerald-800"><ShieldCheck className="size-3.5" aria-hidden /> Purge receipt</p>
            <p className="mt-1.5 text-sm text-ink" data-testid="purge-receipt">
              <span className="figure">{receipt.objectsDeleted}</span> photo file{receipt.objectsDeleted === 1 ? '' : 's'} and <span className="figure">{receipt.rowsDeleted}</span> record{receipt.rowsDeleted === 1 ? '' : 's'} deleted on <span className="figure">{formatUtc(receipt.atUtc)}</span>.
            </p>
            <p className="mt-1 text-xs text-ink-3">The receipt stores counts and a time only, never content.</p>
          </div>
        ) : (
          <div className="grid gap-4">
            <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-hairline">
              {items.map((it, i) => (
                <div key={it.label} className={cn('px-3 py-2', i > 0 && 'border-l border-hairline')}>
                  <dt className="eyebrow">{it.label}</dt>
                  <dd className="figure mt-0.5 text-lg font-medium text-rose-700">{it.value}</dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-1.5">
              <Label htmlFor="purge-confirm">Type {PURGE_CONFIRMATION} to confirm</Label>
              <input
                id="purge-confirm"
                value={typed}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(e) => setTyped(e.target.value)}
                className={cn(
                  'figure h-10 w-full rounded-lg border bg-sheet px-3 text-sm tracking-[0.2em] text-ink outline-none transition-colors duration-150',
                  armed ? 'border-rose-400 ring-2 ring-rose-100' : 'border-hairline focus-visible:border-ink',
                )}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          {receipt ? (
            <Button type="button" onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>
              <Button
                type="button"
                disabled={!armed || busy}
                onClick={() => void purge()}
                className="bg-rose-700 text-white hover:bg-rose-800 disabled:bg-rose-700/40"
              >
                <Trash2 aria-hidden /> Purge evidence
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
