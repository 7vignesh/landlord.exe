import { RETRO_FLAG_TEXT, type RetroFlag } from '@/lib/exif'
import { shortHash } from '@/lib/format'
import { proofId, proofSummary } from '@/lib/proof'
import { isRetroactive } from '@/lib/provenance'
import type { EvidenceView } from '@/lib/repo'

/** The proof ledger for one photo: proof ID, SHA-256 digest and the time proof, as aligned mono rows. */
export function ProofLines({ item, compact = false }: { item: EvidenceView; compact?: boolean }) {
  const retro = isRetroactive(item.provenance)
  return (
    <div className="grid gap-1.5">
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-ink-3">Proof ID</dt>
        <dd className="figure text-ink">{proofId(item)}</dd>
        <dt className="text-ink-3">SHA-256</dt>
        <dd className={compact ? 'figure truncate text-ink-2' : 'figure break-all text-ink-2'} title={item.sha256}>
          {compact ? shortHash(item.sha256, 16) : item.sha256}
        </dd>
        <dt className="text-ink-3">{retro ? 'Date' : item.timestamp?.simulated ? 'Demo token' : 'Time proof'}</dt>
        <dd className="figure text-ink-2">{proofSummary(item)}</dd>
      </dl>
      {item.flags.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900">
          {item.flags.map((f) => (
            <p key={f}>{RETRO_FLAG_TEXT[f as RetroFlag] ?? f}</p>
          ))}
        </div>
      )}
    </div>
  )
}
