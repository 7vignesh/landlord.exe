import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import type { PurgeReceipt } from '@/lib/repo'

export const PURGE_CONFIRMATION = 'PURGE'

/** Typed-confirmation purge of every photo, token, hash-chain row and share link for one property. */
export function PurgeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { ws, mutate, busy } = useWorkspace()
  const [typed, setTyped] = useState('')
  const [receipt, setReceipt] = useState<PurgeReceipt | null>(null)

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

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Purge all property evidence</DialogTitle>
          <DialogDescription>
            {receipt
              ? 'The evidence has been deleted.'
              : `This permanently deletes every photo, timestamp token, hash-chain entry and share link for “${ws.name}”. Your claims and lease details stay. It cannot be undone.`}
          </DialogDescription>
        </DialogHeader>

        {receipt ? (
          <Alert>
            <AlertTitle>Purge receipt</AlertTitle>
            <AlertDescription>
              <span data-testid="purge-receipt">
                {receipt.objectsDeleted} photo file{receipt.objectsDeleted === 1 ? '' : 's'} and {receipt.rowsDeleted} record{receipt.rowsDeleted === 1 ? '' : 's'} deleted on {formatUtc(receipt.atUtc)}.
              </span>{' '}
              The receipt stores counts and a time only, never content.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="purge-confirm">Type {PURGE_CONFIRMATION} to confirm</Label>
            <Input id="purge-confirm" value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}

        <DialogFooter>
          {receipt ? (
            <Button type="button" onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>
              <Button type="button" variant="destructive" disabled={typed !== PURGE_CONFIRMATION || busy} onClick={() => void purge()}>
                <Trash2 aria-hidden /> Purge evidence
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
