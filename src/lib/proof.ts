import { PROOF_ID_PREFIX } from './brand'
import { formatUtc, shortHash } from './format'
import { LEGACY_TOKEN_NOTE, isServerValidated } from './provenance'
import type { EvidenceView } from './repo'

/** A short, human-checkable proof ID derived from the file hash. */
export function proofId(item: Pick<EvidenceView, 'sha256'>): string {
  return `${PROOF_ID_PREFIX}-${item.sha256.slice(0, 10).toUpperCase()}`
}

/** What the timestamp or date for this item actually is, in one line. */
export function proofSummary(item: EvidenceView): string {
  if (item.provenance === 'live_tsa' && item.timestamp) {
    // A simulated demo token's time is a demonstration time, never a time the file is shown to have existed by.
    if (item.timestamp.simulated) return `Simulated RFC 3161 token · ${item.timestamp.tsaName} · demonstration time ${formatUtc(item.timestamp.genTimeUtc)}`
    const base = `RFC 3161 · ${item.timestamp.tsaName} · ${formatUtc(item.timestamp.genTimeUtc)}`
    return isServerValidated(item.timestamp) ? `${base} (validated by this server)` : `${base} (${LEGACY_TOKEN_NOTE.toLowerCase()})`
  }
  if (item.provenance === 'live_chain') {
    return item.chain
      ? `Hash chain #${item.chain.seq} · ${shortHash(item.chain.chainHash)} · captured ${formatUtc(item.capturedAtUtc)}`
      : `Hash chain · captured ${formatUtc(item.capturedAtUtc)}`
  }
  if (item.provenance === 'retro_exif') return `EXIF DateTimeOriginal ${item.exifDateTimeOriginal ?? ''} · self-reported`.trim()
  return `Date entered by the tenant: ${formatUtc(item.capturedAtUtc)} · self-reported`
}
