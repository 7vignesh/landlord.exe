import { useState } from 'react'
import { RotateCcw, ShieldAlert } from 'lucide-react'
import { PurgeDialog } from '@/components/PurgeDialog'
import { Button } from '@/components/ui/button'
import { useWorkspace } from '@/hooks/useWorkspace'
import { resetDemo } from '@/lib/repo'

/** Retention control: where files are kept, and the one-click purge. */
export function PrivacyCard() {
  const { ws, reload } = useWorkspace()
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="retention-heading" className="rounded-xl border border-slate-200 bg-white p-4" data-testid="privacy-card">
      <h2 id="retention-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900"><ShieldAlert className="size-4 text-slate-600" aria-hidden /> Privacy &amp; retention</h2>
      <p className="mt-1 text-sm text-slate-700">{ws.evidence.length} photo{ws.evidence.length === 1 ? '' : 's'} held for this property. {ws.storageLabel}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="destructive" onClick={() => setOpen(true)} disabled={ws.evidence.length === 0 && ws.share.events.length === 0}>
          Purge All Property Evidence
        </Button>
        {ws.isDemo && (
          <Button type="button" variant="outline" onClick={() => { resetDemo(); void reload() }}><RotateCcw aria-hidden /> Restart demo data</Button>
        )}
      </div>
      <PurgeDialog open={open} onOpenChange={setOpen} />
    </section>
  )
}
