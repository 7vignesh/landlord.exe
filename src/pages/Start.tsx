import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { parseMoneyToCents } from '@/lib/format'
import { createProperty } from '@/lib/repo/backendRepo'
import type { WorkspaceMode } from '@/lib/repo'
import { firstStep } from '@/lib/workspaceSteps'

const COPY: Record<WorkspaceMode, { eyebrow: string; title: string; body: string; endLabel: string; submit: string }> = {
  protect: {
    eyebrow: 'Protect',
    title: 'Document a place you are moving into',
    body: 'Photograph each room now, while the condition is fresh. At move-out you compare the same angles, and any deduction can be checked against them.',
    endLabel: 'Lease end or expected move-out',
    submit: 'Start documenting',
  },
  dispute: {
    eyebrow: 'Dispute',
    title: 'Review deductions from your deposit',
    body: 'You do not need move-in photos to start. Enter what the landlord charged, add whatever you have (the statement, receipts, old photos), and see which charges are supported.',
    endLabel: 'Move-out date',
    submit: 'Start reviewing',
  },
}

/** The one form between choosing a path and doing the work. Rooms are created automatically. */
export default function Start() {
  const { mode: param } = useParams()
  const mode: WorkspaceMode | undefined = param === 'protect' || param === 'dispute' ? param : undefined
  const auth = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [deposit, setDeposit] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (!mode) return <Navigate to="/" replace />
  if (auth.status === 'loading') return <Shell><p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking sign-in…</p></Shell>
  if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent(`/start/${mode}`)}`} replace />
  const copy = COPY[mode]

  async function submit(e: FormEvent) {
    e.preventDefault()
    const depositCents = parseMoneyToCents(deposit)
    if (!name.trim()) return setError('Give the place a name you will recognise, for example "Flat 12, Green Park".')
    if (depositCents === undefined) return setError('Enter the deposit in rupees, for example 120000.')
    if (!end) return setError(`Enter the ${copy.endLabel.toLowerCase()}.`)
    if (mode === 'protect' && !start) return setError('Enter the move-in date.')
    if (start && end <= start) return setError('The move-out date must be after the move-in date.')
    setPending(true)
    setError(null)
    try {
      const id = await createProperty({ mode: mode!, name: name.trim(), addressLabel: '', leaseStart: start || null, leaseEnd: end, depositCents })
      navigate(`/property/${id}/${firstStep(mode!)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create it. Try again.')
      setPending(false)
    }
  }

  return (
    <Shell>
      <Link to="/" className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ml-2' })}><ArrowLeft aria-hidden /> Back</Link>
      <p className="eyebrow mt-4">{copy.eyebrow}</p>
      <h1 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-balance">{copy.title}</h1>
      <p className="mt-2 text-sm text-ink-2">{copy.body}</p>
      <form onSubmit={(e) => void submit(e)} className="surface mt-6 grid gap-4 p-4 sm:p-5" noValidate>
        <div className="grid gap-1.5">
          <Label htmlFor="s-name">Which place?</Label>
          <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Flat 12, Green Park" autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="s-deposit">Security deposit paid (₹)</Label>
          <Input id="s-deposit" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="120000" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="s-start">Move-in date{mode === 'dispute' ? ' (if you know it)' : ''}</Label>
            <Input id="s-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-end">{copy.endLabel}</Label>
            <Input id="s-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        {mode === 'dispute' && (
          <p className="-mt-1 text-xs text-ink-3">The move-in date is used to adjust replacement charges for an item's age. Without it, no age adjustment is made, and the report says so.</p>
        )}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <Button type="submit" size="lg" className="h-11" disabled={pending}>{pending && <Loader2 className="animate-spin" aria-hidden />} {copy.submit}</Button>
      </form>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-lg px-4 py-8">{children}</main>
    </div>
  )
}
