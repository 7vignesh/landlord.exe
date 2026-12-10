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
    eyebrow: "I'm moving in",
    title: 'Document a new rental',
    body: 'Photograph each room now, while the condition is fresh. At move-out you line up the same shots, and any deduction can be checked against them.',
    endLabel: 'Lease end or expected move-out',
    submit: 'Start documenting',
  },
  dispute: {
    eyebrow: "I'm moving out",
    title: 'Review the deductions from your deposit',
    body: 'You do not need move-in photos to start. Enter what you were charged, add whatever you have (the statement, receipts, older photos), and see which charges hold up.',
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
  const [errorField, setErrorField] = useState<'name' | 'deposit' | 'start' | 'end' | null>(null)
  const [pending, setPending] = useState(false)

  if (!mode) return <Navigate to="/" replace />
  if (auth.status === 'loading') return <Shell><p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" aria-hidden /> Checking sign-in…</p></Shell>
  if (auth.status !== 'signed_in') return <Navigate to={`/signin?next=${encodeURIComponent(`/start/${mode}`)}`} replace />
  const copy = COPY[mode]

  async function submit(e: FormEvent) {
    e.preventDefault()
    const depositCents = parseMoneyToCents(deposit)
    // One problem at a time, shown under its field and focused, so it is never missed.
    const problem = (field: 'name' | 'deposit' | 'start' | 'end', message: string) => {
      setError(message)
      setErrorField(field)
      document.getElementById(`s-${field}`)?.focus()
    }
    if (!name.trim()) return problem('name', 'Give the place a name you will recognise, for example "Flat 12, Green Park".')
    if (depositCents === undefined) return problem('deposit', 'Enter the deposit in rupees, for example 120000.')
    if (mode === 'protect' && !start) return problem('start', 'Enter the move-in date.')
    if (!end) return problem('end', `Enter the ${copy.endLabel.toLowerCase()}.`)
    if (start && end <= start) return problem('end', 'The move-out date must be after the move-in date.')
    setErrorField(null)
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

  const field = (id: 'name' | 'deposit' | 'start' | 'end', hint?: string) => ({
    'aria-invalid': errorField === id ? true : undefined,
    'aria-describedby': [hint ? `s-${id}-hint` : '', errorField === id ? 's-error' : ''].filter(Boolean).join(' ') || undefined,
  })
  const err = (id: 'name' | 'deposit' | 'start' | 'end') =>
    errorField === id && error ? <p id="s-error" role="alert" className="text-sm font-medium text-rose-700">{error}</p> : null
  const req = <span className="text-rose-700" aria-hidden> *</span>

  return (
    <Shell>
      <Link to="/properties" className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ml-2 h-11 sm:h-8' })}><ArrowLeft aria-hidden /> Back</Link>
      <p className="eyebrow mt-4">{copy.eyebrow}</p>
      <h1 className="mt-1 text-3xl font-bold tracking-[-0.035em] text-balance">{copy.title}</h1>
      <p className="mt-2 text-ink-2">{copy.body}</p>
      <form onSubmit={(e) => void submit(e)} className="mt-6 grid gap-5 rounded-2xl border border-hairline bg-sheet p-5 sm:p-6" noValidate aria-describedby="s-required">
        <p id="s-required" className="-mb-1 text-xs text-ink-3">Fields marked <span className="text-rose-700">*</span> are required.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="s-name">Which place?{req}</Label>
          <Input id="s-name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" {...field('name', 'hint')} />
          <p id="s-name-hint" className="text-xs text-ink-3">A name you will recognise, e.g. Flat 12, Green Park.</p>
          {err('name')}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="s-deposit">Security deposit paid (₹){req}</Label>
          <Input id="s-deposit" required inputMode="decimal" className="figure" value={deposit} onChange={(e) => setDeposit(e.target.value)} {...field('deposit', 'hint')} />
          <p id="s-deposit-hint" className="text-xs text-ink-3">In rupees, e.g. 120000.</p>
          {err('deposit')}
        </div>
        <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2 sm:gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="s-start">Move-in date{mode === 'dispute' ? ' (if you know it)' : req}</Label>
            <Input id="s-start" type="date" required={mode === 'protect'} value={start} onChange={(e) => setStart(e.target.value)} {...field('start')} />
            {err('start')}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-end">{copy.endLabel}{req}</Label>
            <Input id="s-end" type="date" required value={end} onChange={(e) => setEnd(e.target.value)} {...field('end')} />
            {err('end')}
          </div>
        </div>
        {mode === 'dispute' && (
          <p className="-mt-2 text-xs text-ink-3">The move-in date is used to adjust replacement charges for an item&apos;s age. Without it, no age adjustment is made, and the report says so.</p>
        )}
        {error && !errorField && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
        <Button type="submit" size="lg" className="h-12" disabled={pending} aria-busy={pending || undefined}>{pending && <Loader2 className="animate-spin" aria-hidden />} {copy.submit}</Button>
      </form>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl px-4 pt-6 pb-16 sm:pt-10">{children}</main>
    </div>
  )
}
