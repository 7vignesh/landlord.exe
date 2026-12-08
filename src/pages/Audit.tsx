import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileQuestion, FileText, Plus, TriangleAlert } from 'lucide-react'
import { ClaimCard } from '@/components/ClaimCard'
import { ClaimDialog } from '@/components/ClaimDialog'
import { ItemizationDialog } from '@/components/ItemizationDialog'
import { PrivacyCard } from '@/components/PrivacyCard'
import { SummaryBar } from '@/components/SummaryBar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { useAudit } from '@/hooks/useAudit'
import { useWorkspace } from '@/hooks/useWorkspace'
import type { ClaimView } from '@/lib/repo'
import { cn } from '@/lib/utils'

export default function Audit() {
  const { ws, mutate, busy } = useWorkspace()
  const { result, error } = useAudit(ws)
  const [editing, setEditing] = useState<ClaimView | 'new' | null>(null)
  const [itemize, setItemize] = useState<string[] | null>(null)

  const pending = result?.claims.filter((c) => c.outcome === 'disputed_unitemized') ?? []

  return (
    <div className="grid grid-cols-1 gap-4">
      {result && <SummaryBar totals={result.totals} />}
      {error && (
        <Alert variant="destructive" role="alert">
          <TriangleAlert aria-hidden />
          <AlertTitle>The audit could not run</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="claims-heading" className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="claims-heading" className="text-lg font-semibold text-slate-900">Landlord deduction claims</h2>
            <p className="text-sm text-slate-600">Fixed rules over your evidence: the same input always gives the same answer.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pending.length > 0 && (
              <Button type="button" variant="outline" onClick={() => setItemize(pending.map((c) => c.claimId))}>
                <FileQuestion aria-hidden /> Request itemization ({pending.length})
              </Button>
            )}
            <Button type="button" onClick={() => setEditing('new')}><Plus aria-hidden /> Add claim</Button>
          </div>
        </div>

        {result && result.claims.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-700">
            No claims yet. Add each deduction your landlord listed to see what you actually owe.
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {result?.claims.map((r) => {
            const claim = ws.claims.find((c) => c.id === r.claimId)
            if (!claim) return null
            return (
              <ClaimCard
                key={claim.id}
                claim={claim}
                result={r}
                evidence={ws.evidence}
                busy={busy}
                onEdit={() => setEditing(claim)}
                onDelete={() => void mutate((repo) => repo.removeClaim(claim.id))}
                onItemize={() => setItemize([claim.id])}
              />
            )
          })}
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <div>
          <h2 className="text-base font-semibold text-emerald-950">Polite settlement packet</h2>
          <p className="text-sm text-emerald-950/80">Photos, proof IDs, line-by-line verdicts and the final refund in one printable report.</p>
        </div>
        <Link to="../report" className={cn(buttonVariants({ size: 'lg' }), 'h-10')} data-testid="open-report"><FileText aria-hidden /> Open settlement report</Link>
      </section>

      <PrivacyCard />

      {editing && (
        <ClaimDialog key={editing === 'new' ? 'new' : editing.id} open claim={editing === 'new' ? undefined : editing} onOpenChange={(o) => !o && setEditing(null)} />
      )}
      {itemize && result && (
        <ItemizationDialog open onOpenChange={(o) => !o && setItemize(null)} result={result} claimIds={itemize} propertyLabel={ws.name} />
      )}
    </div>
  )
}
