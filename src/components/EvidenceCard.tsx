import { useState } from 'react'
import { ImageOff, Trash2 } from 'lucide-react'
import { ProvenanceBadge } from '@/components/badges'
import { ProofLines } from '@/components/ProofLines'
import { Button } from '@/components/ui/button'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import type { EvidenceView } from '@/lib/repo'

/** One fixture photo with its provenance badge, tags and proof lines. */
export function EvidenceCard({ item, title }: { item: EvidenceView; title?: string }) {
  const { mutate, busy } = useWorkspace()
  const [confirming, setConfirming] = useState(false)

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="fixture-card" data-provenance={item.provenance}>
      {item.imageUrl ? (
        <img src={item.imageUrl} alt={item.note || 'Fixture photo'} className="aspect-[4/3] w-full bg-slate-100 object-cover" loading="lazy" />
      ) : (
        <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-slate-100 text-xs text-slate-600">
          <ImageOff className="size-5" aria-hidden /> This photo is stored on another device
        </div>
      )}
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="line-clamp-2 text-sm font-semibold break-words text-slate-900">{title ?? (item.note || 'Untitled fixture')}</h3>
            <p className="text-xs text-slate-600">{formatUtc(item.capturedAtUtc)}</p>
          </div>
          {confirming ? (
            <div className="flex shrink-0 gap-1">
              <Button type="button" size="xs" variant="destructive" disabled={busy} onClick={() => void mutate((r) => r.removeEvidence(item.id))}>Remove</Button>
              <Button type="button" size="xs" variant="outline" onClick={() => setConfirming(false)}>Keep</Button>
            </div>
          ) : (
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove photo: ${item.note || 'untitled'}`} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>

        <ProvenanceBadge item={item} />

        {item.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Defects already present">
            {item.tags.map((t) => (
              <li key={t} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{t}</li>
            ))}
          </ul>
        )}

        <details className="group text-xs">
          <summary className="cursor-pointer text-emerald-800 select-none">Proof details</summary>
          <div className="mt-2"><ProofLines item={item} /></div>
        </details>
      </div>
    </article>
  )
}
