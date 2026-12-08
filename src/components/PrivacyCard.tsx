import { useState } from 'react'
import { HardDrive, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react'
import { PurgeDialog } from '@/components/PurgeDialog'
import { Button } from '@/components/ui/button'
import { useWorkspace } from '@/hooks/useWorkspace'
import { resetDemo } from '@/lib/repo'

/** Retention control: what is held, where, and the one-click purge. */
export function PrivacyCard() {
  const { ws, reload } = useWorkspace()
  const [open, setOpen] = useState(false)
  const n = ws.evidence.length
  return (
    <section aria-labelledby="retention-heading" className="surface p-4 sm:p-5" data-testid="privacy-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className="eyebrow flex items-center gap-1.5"><ShieldAlert className="size-3.5" aria-hidden /> Retention</p>
          <h2 id="retention-heading" className="mt-0.5 text-base font-semibold">Privacy &amp; retention</h2>
          <p className="mt-1 text-sm text-ink-2">{n} photo{n === 1 ? '' : 's'} held for this property. {ws.storageLabel}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-3"><HardDrive className="size-3.5" aria-hidden /> The database keeps hashes and metadata only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ws.isDemo && (
            <Button type="button" variant="outline" onClick={() => { resetDemo(); void reload() }}><RotateCcw aria-hidden /> Restart demo data</Button>
          )}
          <Button type="button" variant="destructive" onClick={() => setOpen(true)} disabled={n === 0 && ws.share.events.length === 0}>
            <Trash2 aria-hidden /> Purge All Property Evidence
          </Button>
        </div>
      </div>
      <PurgeDialog open={open} onOpenChange={setOpen} />
    </section>
  )
}
