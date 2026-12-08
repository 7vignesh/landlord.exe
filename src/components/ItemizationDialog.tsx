import { useMemo, useState } from 'react'
import { Check, Copy, Mail, MessageCircle } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { buildItemizationRequest, type AuditResult } from '@/lib/audit'
import { copyText } from '@/lib/clipboard'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Slide-over with the polite "please send an itemized invoice" message, previewed as a chat message and as an email. */
export function ItemizationDialog({
  open,
  onOpenChange,
  result,
  claimIds,
  propertyLabel,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  result: AuditResult
  /** Limit the message to these claims. Default: every unitemized claim. */
  claimIds?: string[]
  propertyLabel: string
}) {
  const [landlord, setLandlord] = useState('')
  const [tenant, setTenant] = useState('')
  const [copied, setCopied] = useState(false)

  const subset = useMemo<AuditResult>(() => (claimIds ? { ...result, claims: result.claims.filter((c) => claimIds.includes(c.claimId)) } : result), [result, claimIds])
  const request = useMemo(
    () =>
      buildItemizationRequest(subset, {
        landlordName: landlord.trim() || undefined,
        tenantName: tenant.trim() || undefined,
        propertyLabel,
        format: formatMoney,
      }),
    [subset, landlord, tenant, propertyLabel],
  )
  const pending = subset.claims.filter((c) => c.outcome === 'disputed_unitemized')

  async function copy() {
    if (request && (await copyText(request.body))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const whatsapp = request ? `https://wa.me/?text=${encodeURIComponent(request.body)}` : '#'
  const mailto = request ? `mailto:?subject=${encodeURIComponent(request.subject)}&body=${encodeURIComponent(request.body)}` : '#'

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full sm:data-[side=right]:max-w-lg" data-testid="itemization-dialog">
        <SheetHeader className="border-b border-hairline p-5 pr-12">
          <p className="eyebrow">Polite request</p>
          <SheetTitle className="text-lg font-bold tracking-[-0.02em]">Request itemization</SheetTitle>
          <SheetDescription className="text-ink-3">A courteous message asking for the vendor invoice and breakdown. Preview it, then copy or open it in WhatsApp or email.</SheetDescription>
        </SheetHeader>

        {request ? (
          <div className="grid gap-5 p-5">
            <div>
              <p className="eyebrow">Charges in this request</p>
              <ul className="mt-1.5 divide-y divide-hairline rounded-lg border border-hairline">
                {pending.map((c) => (
                  <li key={c.claimId} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-ink-2">{c.description}</span>
                    <span className="figure shrink-0 text-ink">{formatMoney(c.claimedCents)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="it-landlord">Landlord name (optional)</Label><Input id="it-landlord" value={landlord} onChange={(e) => setLandlord(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="it-tenant">Your name (optional)</Label><Input id="it-tenant" value={tenant} onChange={(e) => setTenant(e.target.value)} /></div>
            </div>

            <Tabs defaultValue="chat" className="min-w-0">
              <TabsList className="w-full">
                <TabsTrigger value="chat"><MessageCircle aria-hidden /> Chat preview</TabsTrigger>
                <TabsTrigger value="email"><Mail aria-hidden /> Email preview</TabsTrigger>
              </TabsList>
              <TabsContent value="chat" className="mt-2">
                <Label htmlFor="it-message" className="sr-only">Message</Label>
                <div className="rounded-xl border border-hairline bg-paper p-2">
                  <Textarea
                    id="it-message"
                    readOnly
                    rows={13}
                    value={request.body}
                    className="resize-none rounded-lg rounded-tl-sm border-emerald-200 bg-emerald-50/50 text-[13px] leading-relaxed text-ink"
                    data-testid="itemization-message"
                  />
                </div>
              </TabsContent>
              <TabsContent value="email" className="mt-2">
                <div className="overflow-hidden rounded-xl border border-hairline">
                  <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 border-b border-hairline bg-paper px-3 py-2 text-xs">
                    <dt className="text-ink-3">To</dt>
                    <dd className="text-ink-2">{landlord.trim() || 'Your landlord'}</dd>
                    <dt className="text-ink-3">Subject</dt>
                    <dd className="font-semibold text-ink">{request.subject}</dd>
                  </dl>
                  <pre className="max-h-80 overflow-y-auto px-3 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2">{request.body}</pre>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        ) : (
          <p className="p-5 text-sm text-ink-2">Every charge has the paperwork it needs, so there is nothing to request.</p>
        )}

        {request && (
          <SheetFooter className="sticky bottom-0 mt-auto grid grid-cols-1 gap-2 border-t border-hairline bg-sheet p-4 sm:grid-cols-3">
            <Button type="button" onClick={() => void copy()} className={cn('h-10', copied && 'bg-emerald-600 text-white hover:bg-emerald-600')}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy message'}
            </Button>
            <a className={cn(buttonVariants({ variant: 'outline' }), 'h-10')} href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> WhatsApp</a>
            <a className={cn(buttonVariants({ variant: 'outline' }), 'h-10')} href={mailto}><Mail aria-hidden /> Email</a>
            <span className="sr-only" aria-live="polite">{copied ? 'Message copied to clipboard' : ''}</span>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  )
}
