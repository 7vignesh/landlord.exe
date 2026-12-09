import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, FileQuestion, FileText, Plus, TriangleAlert } from 'lucide-react'
import { ClaimCard } from '@/components/ClaimCard'
import { ClaimDialog } from '@/components/ClaimDialog'
import { ItemizationDialog } from '@/components/ItemizationDialog'
import { PrivacyCard } from '@/components/PrivacyCard'
import { SummaryBar } from '@/components/SummaryBar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { useAssessment } from '@/hooks/useAudit'
import { useWorkspace } from '@/hooks/useWorkspace'
import type { ClaimView } from '@/lib/repo'
import { cn } from '@/lib/utils'

export default function Audit() {
  const { ws, mutate, busy } = useWorkspace()
  const { result, error } = useAssessment(ws)
  const [editing, setEditing] = useState<ClaimView | 'new' | null>(null)
  const [itemize, setItemize] = useState<string[] | null>(null)

  const pending = result?.claims.filter((c) => c.status === 'documentation_pending') ?? []

  // A flex column (not a grid) so the ledger strip can stay sticky while the claims scroll under it.
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {result && <SummaryBar totals={result.totals} />}
      {error && (
        <Alert variant="destructive" role="alert">
          <TriangleAlert aria-hidden />
          <AlertTitle>The assessment could not run</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="claims-heading" className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Step 03</p>
            <h2 id="claims-heading" className="mt-0.5 text-xl font-bold tracking-[-0.02em]">Deductions</h2>
            <p className="mt-0.5 text-sm text-ink-3">Each charge is checked against your photos, documents and dates by fixed, published rules. The same input always gives the same figures.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pending.length > 0 && (
              <Button type="button" variant="outline" onClick={() => setItemize(pending.map((c) => c.claimId))}>
                <FileQuestion aria-hidden /> Request itemization <span className="figure rounded-md bg-amber-100 px-1.5 text-[11px] text-amber-900">{pending.length}</span>
              </Button>
            )}
            <Button type="button" onClick={() => setEditing('new')}><Plus aria-hidden /> Add claim</Button>
          </div>
        </div>

        {result && result.claims.length === 0 && (
          <div className="rounded-xl border border-dashed border-strong bg-sheet p-6 text-center text-sm text-ink-2">
            No charges yet. Add each deduction your landlord listed, as written on their statement.
          </div>
        )}

        <div className="grid grid-cols-1 gap-3">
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

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-obsidian p-5 text-snow dark:border dark:border-hairline">
        <div className="min-w-0">
          <p className="figure text-xs text-zinc-400">Step 04</p>
          <h2 className="text-base font-semibold text-snow">Polite settlement packet</h2>
          <p className="mt-0.5 text-sm text-zinc-300">Photos, documents, line-by-line assessments and the refund range in one printable report, plus a bundle anyone can verify.</p>
        </div>
        <Link to="../report" className={cn(buttonVariants({ size: 'lg' }), 'h-11 bg-snow text-obsidian hover:bg-white')} data-testid="open-report">
          <FileText aria-hidden /> Open settlement report <ArrowRight aria-hidden />
        </Link>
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
