import { useState } from 'react'
import { BellRing, Check, Copy, Link2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToneBadge } from '@/components/badges'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import { deriveShareStatus, type ShareStatusKind } from '@/lib/share'
import { copyText } from '@/lib/clipboard'

const TONE: Record<ShareStatusKind, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  no_link: 'slate',
  link_created: 'amber',
  awaiting: 'amber',
  unacknowledged: 'amber',
  opened: 'emerald',
  acknowledged: 'emerald',
  revoked: 'rose',
}

/** Persistent landlord acknowledgement status plus a copyable, read-only share link. */
export function ShareStatusBar() {
  const { ws, mutate, busy } = useWorkspace()
  const [copied, setCopied] = useState(false)
  const status = deriveShareStatus(ws.share.events, new Date().toISOString())
  const token = ws.share.token
  const link = token ? `${window.location.origin}/share/${token}` : ''
  const hasLink = ws.share.events.some((e) => e.kind === 'created')
  const noticeSent = ws.share.events.some((e) => e.kind === 'notice_sent')

  async function copy() {
    if (await copyText(link)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <section aria-label="Landlord acknowledgement" className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4" data-testid="share-status-bar">
      <div className="flex flex-wrap items-center gap-2">
        <BellRing className="size-4 text-slate-500" aria-hidden />
        <h2 className="text-sm font-semibold text-slate-900">Landlord acknowledgement</h2>
        <ToneBadge tone={TONE[status.kind]} className="text-[13px]">
          <span data-testid="share-status-label">{status.label}</span>
        </ToneBadge>
        {status.atUtc && <span className="tabular text-xs text-slate-600">{formatUtc(status.atUtc)}</span>}
      </div>

      {hasLink && link ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="share-link">Read-only landlord share link</label>
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute top-2 left-2.5 size-4 text-slate-400" aria-hidden />
            <Input id="share-link" readOnly value={link} className="h-8 bg-slate-50 pl-8 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={copy}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy link'}
            </Button>
            {!noticeSent && (
              <Button type="button" size="sm" disabled={busy} onClick={() => void mutate((r) => r.markNoticeSent())}>
                <Send aria-hidden /> Log notice sent
              </Button>
            )}
          </div>
        </div>
      ) : hasLink ? (
        <p className="mt-2 text-xs text-slate-600">The link was created on another device. Only a hash is stored, so the full link can only be shown where it was created.</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-xs text-slate-600">Create a read-only link for your landlord. Opening it is logged in UTC.</p>
          <Button type="button" size="sm" disabled={busy} onClick={() => void mutate((r) => r.createShareLink())}>
            <Link2 aria-hidden /> Create share link
          </Button>
        </div>
      )}
    </section>
  )
}
