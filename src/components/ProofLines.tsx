import { formatUtc, shortHash } from '@/lib/format'
import { RETRO_FLAG_TEXT, type RetroFlag } from '@/lib/exif'
import { isRetroactive } from '@/lib/provenance'
import type { EvidenceView } from '@/lib/repo'

/** A short, human-checkable proof ID derived from the file hash. */
export function proofId(item: Pick<EvidenceView, 'sha256'>): string {
  return `HP-${item.sha256.slice(0, 10).toUpperCase()}`
}

/** What the timestamp or date for this item actually is, in one line. */
export function proofSummary(item: EvidenceView): string {
  if (item.provenance === 'live_tsa' && item.timestamp) {
    const base = `RFC 3161 · ${item.timestamp.tsaName} · ${formatUtc(item.timestamp.genTimeUtc)}`
    return item.timestamp.simulated ? `${base} (simulated demo token)` : base
  }
  if (item.provenance === 'live_chain') {
    return item.chain
      ? `Hash chain #${item.chain.seq} · ${shortHash(item.chain.chainHash)} · captured ${formatUtc(item.capturedAtUtc)}`
      : `Hash chain · captured ${formatUtc(item.capturedAtUtc)}`
  }
  if (item.provenance === 'retro_exif') return `EXIF DateTimeOriginal ${item.exifDateTimeOriginal ?? ''} · self-reported`.trim()
  return `Date entered by the tenant: ${formatUtc(item.capturedAtUtc)} · self-reported`
}

export function ProofLines({ item, compact = false }: { item: EvidenceView; compact?: boolean }) {
  const retro = isRetroactive(item.provenance)
  return (
    <dl className="grid gap-1 text-xs text-slate-700">
      <div>
        <dt className="inline font-medium text-slate-900">Proof ID </dt>
        <dd className="inline font-mono">{proofId(item)}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-slate-900">SHA-256 </dt>
        <dd className={compact ? 'inline font-mono' : 'inline font-mono break-all'} title={item.sha256}>{compact ? shortHash(item.sha256, 16) : item.sha256}</dd>
      </div>
      <div>
        <dt className="inline font-medium text-slate-900">{retro ? 'Date ' : 'Time proof '}</dt>
        <dd className="inline">{proofSummary(item)}</dd>
      </div>
      {item.flags.length > 0 && (
        <div className="mt-0.5 rounded bg-amber-50 px-2 py-1 text-amber-900">
          {item.flags.map((f) => (
            <p key={f}>{RETRO_FLAG_TEXT[f as RetroFlag] ?? f}</p>
          ))}
        </div>
      )}
    </dl>
  )
}
