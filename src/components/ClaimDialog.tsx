import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useWorkspace } from '@/hooks/useWorkspace'
import { CATEGORY_LABELS, type ClaimCategory } from '@/lib/audit'
import { centsToInput, parseMoneyToCents } from '@/lib/format'
import type { ClaimView } from '@/lib/repo'

/** Add or edit one landlord deduction. Saving re-runs the audit immediately. */
export function ClaimDialog({ open, onOpenChange, claim }: { open: boolean; onOpenChange: (o: boolean) => void; claim?: ClaimView }) {
  const { ws, mutate, busy } = useWorkspace()
  const [description, setDescription] = useState(claim?.description ?? '')
  const [category, setCategory] = useState<ClaimCategory>(claim?.category ?? 'repair')
  const [amount, setAmount] = useState(claim ? centsToInput(claim.amountCents) : '')
  const [roomId, setRoomId] = useState(claim?.roomId ?? '')
  const [defectTag, setDefectTag] = useState(claim?.defectTag ?? '')
  const [baselineId, setBaselineId] = useState(claim?.baselineItemId ?? '')
  const [moveOutId, setMoveOutId] = useState(claim?.moveOutItemId ?? '')
  const [invoiceRef, setInvoiceRef] = useState(claim?.invoice?.ref ?? '')
  const [invoiceTotal, setInvoiceTotal] = useState(claim?.invoice?.totalCents !== undefined ? centsToInput(claim.invoice.totalCents) : '')
  const [age, setAge] = useState(String(claim?.ageAtMoveInMonths ?? 0))
  const [error, setError] = useState<string | null>(null)

  const roomName = (id: string) => ws.rooms.find((r) => r.id === id)?.name ?? ''
  const baseline = ws.evidence.filter((e) => e.phase === 'move_in')
  const moveOut = ws.evidence.filter((e) => e.phase === 'move_out')
  const knownTags = Array.from(new Set(baseline.filter((e) => !roomId || e.roomId === roomId).flatMap((e) => e.tags)))
  const depreciates = ws.config.usefulLifeMonths[category] !== undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    const amountCents = parseMoneyToCents(amount)
    const totalCents = invoiceTotal.trim() ? parseMoneyToCents(invoiceTotal) : undefined
    const ageMonths = Number(age)
    if (!description.trim()) return setError('Describe the charge, for example “Repainting living room”.')
    if (amountCents === undefined || amountCents <= 0) return setError('Enter the amount claimed in rupees, for example 18000.')
    if (invoiceTotal.trim() && totalCents === undefined) return setError('The invoice total must be an amount in rupees.')
    if (!Number.isInteger(ageMonths) || ageMonths < 0) return setError('Age must be a whole number of months, or 0.')

    const next: ClaimView = {
      id: claim?.id ?? crypto.randomUUID(),
      description: description.trim(),
      category,
      amountCents,
      defectTag: defectTag.trim() || undefined,
      roomId: roomId || undefined,
      baselineItemId: baselineId || undefined,
      moveOutItemId: moveOutId || undefined,
      invoice: invoiceRef.trim() || totalCents !== undefined ? { ref: invoiceRef.trim() || undefined, totalCents } : undefined,
      ageAtMoveInMonths: depreciates ? ageMonths : 0,
      landlordNote: claim?.landlordNote,
    }
    const out = await mutate((repo) => repo.saveClaim(next))
    if (out.ok) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{claim ? 'Edit claim' : 'Add a landlord claim'}</DialogTitle>
            <DialogDescription>Enter one deduction exactly as your landlord listed it. The audit updates as soon as you save.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-1.5">
            <Label htmlFor="claim-desc">What is the charge for?</Label>
            <Input id="claim-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Repainting living room" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="claim-category">Type of work</Label>
              <NativeSelect id="claim-category" value={category} onChange={(e) => setCategory(e.target.value as ClaimCategory)}>
                {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="claim-amount">Amount claimed (₹)</Label>
              <Input id="claim-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="18000" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="claim-room">Room</Label>
              <NativeSelect id="claim-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                <option value="">Not specified</option>
                {ws.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="claim-defect">Damage the landlord cites</Label>
              <Input id="claim-defect" list="known-defect-tags" value={defectTag} onChange={(e) => setDefectTag(e.target.value)} placeholder="countertop-burn" />
              <datalist id="known-defect-tags">{knownTags.map((t) => <option key={t} value={t} />)}</datalist>
            </div>
          </div>
          <p className="-mt-2 text-xs text-slate-600">If this matches a defect you tagged at move-in (pick the room or the photo below), the charge is flagged as pre-existing.</p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="claim-baseline">Move-in photo it relates to</Label>
              <NativeSelect id="claim-baseline" value={baselineId} onChange={(e) => setBaselineId(e.target.value)}>
                <option value="">None selected</option>
                {baseline.map((b) => <option key={b.id} value={b.id}>{roomName(b.roomId)}: {b.note || 'Untitled'}</option>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="claim-moveout">Move-out photo it relates to</Label>
              <NativeSelect id="claim-moveout" value={moveOutId} onChange={(e) => setMoveOutId(e.target.value)}>
                <option value="">None selected</option>
                {moveOut.map((m) => <option key={m.id} value={m.id}>{roomName(m.roomId)}: {m.note || 'Untitled'}</option>)}
              </NativeSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="claim-invoice-ref">Invoice or receipt number</Label>
              <Input id="claim-invoice-ref" value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="Leave blank if none was given" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="claim-invoice-total">Invoice total (₹)</Label>
              <Input id="claim-invoice-total" inputMode="decimal" value={invoiceTotal} onChange={(e) => setInvoiceTotal(e.target.value)} />
            </div>
          </div>

          {depreciates && (
            <div className="grid gap-1.5">
              <Label htmlFor="claim-age">How old was it at move-in (months)?</Label>
              <Input id="claim-age" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} />
              <p className="text-xs text-slate-600">0 if it was new. Older items have less value left to charge for.</p>
            </div>
          )}

          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{claim ? 'Save changes' : 'Add claim and audit'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
