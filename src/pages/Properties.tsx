import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Building2, Loader2, Plus } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { formatDate, formatMoney, parseMoneyToCents } from '@/lib/format'
import { createProperty, listProperties, type PropertySummary } from '@/lib/repo/backendRepo'

export default function Properties() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [items, setItems] = useState<PropertySummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (auth.status !== 'signed_in') return
    let active = true
    listProperties().then(
      (list) => {
        if (active) {
          setItems(list)
          setError(null)
        }
      },
      (e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Could not load your properties')
      },
    )
    return () => {
      active = false
    }
  }, [auth.status])

  if (auth.status === 'loading') return <Shell><p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking sign-in…</p></Shell>
  if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent('/properties')}`} replace />

  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold text-ink">My Properties</h1>
          <p className="text-sm text-ink-3">Signed in as {auth.user?.email ?? auth.user?.name}</p>
        </div>
        <Button type="button" onClick={() => setOpen(true)}><Plus aria-hidden /> Add property</Button>
      </div>

      {error && (
        <Alert variant="destructive" className="mt-4" role="alert">
          <AlertTitle>Could not load properties</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {items === null && !error && <p className="mt-6 flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading…</p>}

      {items?.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-strong bg-sheet p-8 text-center">
          <Building2 className="mx-auto size-8 text-ink-3" aria-hidden />
          <p className="mt-2 font-medium text-ink">No properties yet</p>
          <p className="text-sm text-ink-3">Add the place you rent, then record its condition room by room.</p>
          <Link to={`/property/${DEMO_WORKSPACE_ID}/baseline`} className={buttonVariants({ variant: 'link' })}>Or look at the demo first</Link>
        </div>
      )}

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {items?.map((p) => (
          <li key={p.id}>
            <Link to={`/property/${p.id}/baseline`} className="block rounded-xl border border-hairline bg-sheet p-4 transition-colors hover:border-ink-3">
              <h2 className="font-semibold text-ink">{p.name}</h2>
              {p.addressLabel && <p className="text-sm text-ink-3">{p.addressLabel}</p>}
              <p className="mt-2 text-sm text-ink-2">{formatDate(p.leaseStart)} to {formatDate(p.leaseEnd)} · deposit {formatMoney(p.depositCents)}</p>
            </Link>
          </li>
        ))}
      </ul>

      <AddPropertyDialog open={open} onOpenChange={setOpen} onCreated={(id) => navigate(`/property/${id}/baseline`)} />
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-4 py-8">{children}</main>
    </div>
  )
}

function AddPropertyDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [deposit, setDeposit] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const depositCents = parseMoneyToCents(deposit)
    if (!name.trim()) return setError('Give the property a name.')
    if (!start || !end || end <= start) return setError('The lease end date must be after the start date.')
    if (depositCents === undefined) return setError('Enter the deposit in rupees, for example 120000.')
    setPending(true)
    setError(null)
    try {
      const id = await createProperty({ name: name.trim(), addressLabel: address.trim(), leaseStart: start, leaseEnd: end, depositCents })
      onOpenChange(false)
      onCreated(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the property')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a property</DialogTitle>
            <DialogDescription>Rooms are created for you: Living Room, Kitchen, Bedroom and Bathroom.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="p-name">Name</Label><Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Flat 12, Green Park" /></div>
          <div className="grid gap-1.5"><Label htmlFor="p-address">Address (optional)</Label><Input id="p-address" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><Label htmlFor="p-start">Lease start</Label><Input id="p-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="p-end">Move-out / lease end</Label><Input id="p-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="p-deposit">Security deposit (₹)</Label><Input id="p-deposit" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="120000" /></div>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden />} Create property</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
