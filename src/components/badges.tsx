import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, History, Link2, ShieldAlert, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Tone } from '@/lib/audit'
import { STATUS_TONES, statusLabel, type ClaimAssessment } from '@/lib/audit/v2'
import { LEGACY_TOKEN_NOTE, badgeTextFor, isRetroactive, isServerValidated } from '@/lib/provenance'
import type { EvidenceView } from '@/lib/repo'

export type BadgeTone = Tone | 'slate'

const TONE_CLASS: Record<BadgeTone, string> = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-300 bg-amber-50 text-amber-900',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  slate: 'border-hairline bg-muted text-ink-2',
}

/** A status pill. Colour carries meaning only: emerald stands, amber needs attention, rose disputed, zinc neutral. */
export function ToneBadge({ tone, children, className, title }: { tone: BadgeTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex w-fit max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs leading-snug font-semibold whitespace-normal',
        '[&>svg]:size-3 [&>svg]:shrink-0',
        TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/** Tier 1 (emerald or neutral) and Tier 2 (amber) never share a look. */
export function ProvenanceBadge({ item, className }: { item: Pick<EvidenceView, 'provenance' | 'timestamp'>; className?: string }) {
  const simulated = Boolean(item.timestamp?.simulated)
  // A real token this server never verified (recorded before validation existed) is shown as such, never as verified.
  const unvalidated = item.provenance === 'live_tsa' && !simulated && !isServerValidated(item.timestamp)
  const text = badgeTextFor(item.provenance, { simulated, unvalidated })
  if (isRetroactive(item.provenance)) {
    return (
      <ToneBadge tone="amber" className={className} title="Imported after the fact. The date is self-reported, not independently timestamped.">
        <History aria-hidden /> {text}
      </ToneBadge>
    )
  }
  if (item.provenance === 'live_chain') {
    return (
      <ToneBadge tone="slate" className={className} title="Linked into this workspace's hash chain. Shows order, not an external time.">
        <Link2 aria-hidden /> {text}
      </ToneBadge>
    )
  }
  if (unvalidated) {
    return (
      <ToneBadge tone="amber" className={className} title={`${LEGACY_TOKEN_NOTE}. It can still be checked independently in an exported bundle.`}>
        <ShieldCheck aria-hidden /> {text}
      </ToneBadge>
    )
  }
  return (
    <ToneBadge tone={simulated ? 'slate' : 'emerald'} className={className} title={simulated ? 'Demo data: this timestamp token is simulated.' : 'Hash covered by an RFC 3161 token that this server verified against the file and its configured time-stamping roots.'}>
      <ShieldCheck aria-hidden /> {text}
    </ToneBadge>
  )
}

/** The assessment of one claim. Words carry the meaning; colour only repeats it. */
export function StatusBadge({ assessment, className }: { assessment: Pick<ClaimAssessment, 'status' | 'flags'>; className?: string }) {
  const tone = STATUS_TONES[assessment.status]
  const Icon = tone === 'emerald' ? ShieldAlert : tone === 'amber' ? AlertTriangle : CheckCircle2
  return (
    <ToneBadge tone={tone} className={className}>
      <Icon aria-hidden /> {statusLabel(assessment)}
    </ToneBadge>
  )
}
