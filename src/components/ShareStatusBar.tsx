import { useState } from 'react'
import { Check, Copy, Link2, Scale, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToneBadge } from '@/components/badges'
import { useNow } from '@/hooks/useNow'
import { useWorkspace } from '@/hooks/useWorkspace'
import { copyText } from '@/lib/clipboard'
import { formatUtc } from '@/lib/format'
import { deriveShareStatus, type ShareStatusKind } from '@/lib/share'
import { cn } from '@/lib/utils'

const TONE: Record<ShareStatusKind, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  no_link: 'slate',
  link_created: 'amber',
  awaiting: 'amber',
  unacknowledged: 'amber',
  opened: 'emerald',
  acknowledged: 'emerald',
  revoked: 'rose',
}

/** The landlord-acknowledgement notice strip: status, the UTC time it rests on, and the read-only share link. */
export function ShareStatusBar() {
  const { ws, mutate, busy } = useWorkspace()
  const now = useNow()
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const status = deriveShareStatus(ws.share.events, now)
  const token = ws.share.token
  const link = token ? `${window.location.origin}/share/${token}` : ''
  const hasLink = ws.share.events.some((e) => e.kind === 'created')
  const noticeSent = ws.share.events.some((e) => e.kind === 'notice_sent')

  async function copy() {
    const ok = await copyText(link)
    setCopied(ok ? 'copied' : 'failed')
    setTimeout(() => setCopied('idle'), 2000)
  }

  return (
    <section
      aria-label="Landlord acknowledgement"
      className="rounded-xl border border-hairline border-l-2 border-l-ink bg-sheet"
      data-testid="share-status-bar"
    >
      <div className="flex flex-col gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:gap-5">
        <div className="min-w-0 flex-1">
          <p className="eyebrow flex items-center gap-1.5"><Scale className="size-3.5" aria-hidden /> Notice · Landlord acknowledgement</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <ToneBadge tone={TONE[status.kind]} className="text-[12.5px]">
              <span data-testid="share-status-label">{status.label}</span>
            </ToneBadge>
            {status.atUtc && <span className="figure text-xs text-ink-3">Logged {formatUtc(status.atUtc)}</span>}
          </div>
        </div>

        {hasLink && link ? (
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center lg:w-[28rem]">
            <label className="sr-only" htmlFor="share-link">Read-only landlord share link</label>
            <div className="relative min-w-0 flex-1">
              <Link2 className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-ink-3" aria-hidden />
              <input
                id="share-link"
                readOnly
                value={link}
                onFocus={(e) => e.currentTarget.select()}
                className="figure h-9 w-full min-w-0 rounded-lg border border-hairline bg-paper pr-2 pl-8 text-xs text-ink-2 outline-none focus-visible:border-ink"
              />
            </div>
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void copy()} className={cn('h-9 min-w-24', copied === 'copied' && 'border-emerald-300 text-emerald-800')}>
                {copied === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />} {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy link'}
              </Button>
              {!noticeSent && (
                <Button type="button" size="sm" className="h-9" disabled={busy} onClick={() => void mutate((r) => r.markNoticeSent())}>
                  <Send aria-hidden /> Log notice sent
                </Button>
              )}
            </div>
            <span className="sr-only" aria-live="polite">{copied === 'copied' ? 'Link copied to clipboard' : ''}</span>
          </div>
        ) : hasLink ? (
          <p className="text-xs text-ink-3 lg:max-w-sm">The link was created on another device. Only its hash is stored, so the full link can be shown only where it was created.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-ink-3">Create a read-only link for your landlord. Opening it is logged in UTC.</p>
            <Button type="button" size="sm" disabled={busy} onClick={() => void mutate((r) => r.createShareLink())}>
              <Link2 aria-hidden /> Create share link
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
