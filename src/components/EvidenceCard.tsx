import { useState } from 'react'
import { ChevronDown, ImageOff, Trash2 } from 'lucide-react'
import { ProvenanceBadge } from '@/components/badges'
import { ProofLines } from '@/components/ProofLines'
import { Button } from '@/components/ui/button'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import { proofId } from '@/lib/proof'
import type { EvidenceView } from '@/lib/repo'

/** One fixture photo with a scannable metadata block: provenance pill, hash prefix, capture time, defect tags. */
export function EvidenceCard({ item, title }: { item: EvidenceView; title?: string }) {
  const { mutate, busy } = useWorkspace()
  const [confirming, setConfirming] = useState(false)
  const label = title ?? (item.note || 'Untitled fixture')

  return (
    <article className="group surface flex h-full min-w-0 flex-col overflow-hidden transition-colors duration-150 hover:border-strong" data-testid="fixture-card" data-provenance={item.provenance}>
      <div className="relative bg-obsidian">
        {item.imageUrl ? (
          <img src={item.imageUrl} alt={item.note || 'Fixture photo'} className="aspect-[4/3] w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-muted text-xs text-ink-3">
            <ImageOff className="size-5" aria-hidden /> This photo is stored on another device
          </div>
        )}
        <span className="figure absolute bottom-2 left-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[11px] text-snow">{proofId(item)}</span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 min-w-0 text-sm leading-snug font-semibold break-words">{label}</h3>
          {confirming ? (
            <div className="flex shrink-0 gap-1">
              <Button type="button" size="xs" variant="destructive" className="h-11 px-3 sm:h-6 sm:px-2" disabled={busy} onClick={() => void mutate((r) => r.removeEvidence(item.id))}>Remove</Button>
              <Button type="button" size="xs" variant="outline" className="h-11 px-3 sm:h-6 sm:px-2" onClick={() => setConfirming(false)}>Keep</Button>
            </div>
          ) : (
            <Button type="button" size="icon-sm" variant="ghost" className="-mt-1 -mr-1 size-11 text-ink-3 sm:size-7" aria-label={`Remove photo: ${item.note || 'untitled'}`} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>

        <ProvenanceBadge item={item} />

        <dl className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-2 gap-y-1 border-t border-hairline pt-2.5 text-xs">
          <dt className="text-ink-3">Captured</dt>
          <dd className="figure truncate text-ink-2">{formatUtc(item.capturedAtUtc)}</dd>
          {item.tags.length > 0 && (
            <>
              <dt className="text-ink-3">Defects</dt>
              <dd>
                <ul className="flex flex-wrap gap-1" aria-label="Defects already present">
                  {item.tags.map((t) => (
                    <li key={t} className="figure rounded border border-hairline bg-paper px-1.5 py-px text-[11px] text-ink-2">{t}</li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>

        <details className="group/details mt-auto text-xs">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6 text-ink select-none [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-3.5 transition-transform duration-150 group-open/details:rotate-180 motion-reduce:transition-none" aria-hidden /> Technical details
          </summary>
          <div className="mt-2 rounded-lg border border-hairline bg-paper p-2.5"><ProofLines item={item} /></div>
        </details>
      </div>
    </article>
  )
}
