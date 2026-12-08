import { useMemo, useState } from 'react'
import { Check, Copy, Mail, MessageCircle } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { buildItemizationRequest, type AuditResult } from '@/lib/audit'
import { copyText } from '@/lib/clipboard'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

/** The polite "please send an itemized invoice" message, ready to paste into WhatsApp or email. */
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

  const request = useMemo(() => {
    const subset: AuditResult = claimIds ? { ...result, claims: result.claims.filter((c) => claimIds.includes(c.claimId)) } : result
    return buildItemizationRequest(subset, {
      landlordName: landlord.trim() || undefined,
      tenantName: tenant.trim() || undefined,
      propertyLabel,
      format: formatMoney,
    })
  }, [result, claimIds, landlord, tenant, propertyLabel])

  async function copy() {
    if (request && (await copyText(request.body))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const whatsapp = request ? `https://wa.me/?text=${encodeURIComponent(request.body)}` : '#'
  const mailto = request ? `mailto:?subject=${encodeURIComponent(request.subject)}&body=${encodeURIComponent(request.body)}` : '#'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-lg" data-testid="itemization-dialog">
        <DialogHeader>
          <DialogTitle>Request itemization</DialogTitle>
          <DialogDescription>A courteous message asking for the invoice and breakdown. Copy it, or open it in WhatsApp or your email app.</DialogDescription>
        </DialogHeader>

        {request ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="it-landlord">Landlord name (optional)</Label><Input id="it-landlord" value={landlord} onChange={(e) => setLandlord(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor="it-tenant">Your name (optional)</Label><Input id="it-tenant" value={tenant} onChange={(e) => setTenant(e.target.value)} /></div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="it-message">Message</Label>
              <Textarea id="it-message" readOnly rows={12} value={request.body} className="font-sans text-[13px] leading-relaxed" data-testid="itemization-message" />
            </div>
            <DialogFooter className="gap-2 sm:flex-wrap">
              <Button type="button" onClick={() => void copy()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy message'}</Button>
              <a className={cn(buttonVariants({ variant: 'outline' }))} href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> WhatsApp</a>
              <a className={cn(buttonVariants({ variant: 'outline' }))} href={mailto}><Mail aria-hidden /> Email</a>
            </DialogFooter>
          </>
        ) : (
          <p className="text-sm text-slate-700">Every charge has the paperwork it needs, so there is nothing to request.</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
