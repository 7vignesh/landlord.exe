import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, TriangleAlert } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { backend, backendConfigured, isLocalBackend } from '@/lib/backend'
import { DEMO_WORKSPACE_ID } from '@/lib/demo/seed'
import { cn } from '@/lib/utils'

const MIN_PASSWORD = 10

function friendly(error: { code?: string; message?: string; status?: number }): string {
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'That email and password do not match.'
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'An account with that email already exists. Try signing in.'
    case 'PASSWORD_TOO_SHORT':
      return `Use at least ${MIN_PASSWORD} characters for the password.`
  }
  if (error.status === 0) return 'Cannot reach the server. Is the local backend running?'
  return error.message ?? 'Something went wrong. Try again.'
}

export default function SignIn() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') && params.get('next')!.startsWith('/') ? params.get('next')! : '/properties'
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (auth.status === 'signed_in') return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (mode === 'up' && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for the password.`)
      return
    }
    setPending(true)
    try {
      const b = backend()
      const res =
        mode === 'up'
          ? await b.auth.signUp.email({ email, password, name: name || email.split('@')[0] })
          : await b.auth.signIn.email({ email, password })
      if (res.error) {
        setError(friendly(res.error))
        return
      }
      if (mode === 'up' && !res.data?.session) {
        setNotice(
          isLocalBackend()
            ? 'Account created. Check your email to verify it, then sign in. On the local stack, open Mailpit at http://localhost:8025.'
            : 'Account created. Check your email inbox for the verification link, then sign in.',
        )
        setMode('in')
        return
      }
      await auth.refresh()
      navigate(next, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-md px-4 py-10">
        <h1 className="text-2xl font-semibold text-ink">{mode === 'in' ? 'Sign in' : 'Create your account'}</h1>
        <p className="mt-1 text-sm text-ink-3">Keep your own properties and evidence. Or <Link className="text-ink underline underline-offset-2" to={`/property/${DEMO_WORKSPACE_ID}/baseline`}>try the demo</Link> with no account.</p>

        {!backendConfigured() && (
          <Alert className="mt-4">
            <TriangleAlert aria-hidden />
            <AlertTitle>Backend not connected</AlertTitle>
            <AlertDescription>Start the app with <code>aws amplifygen3 local run</code> so sign-in is available. The demo works without it.</AlertDescription>
          </Alert>
        )}

        <div role="tablist" aria-label="Account" className="mt-5 grid grid-cols-2 rounded-lg bg-muted p-1 text-sm font-medium">
          {(['in', 'up'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => { setMode(m); setError(null) }}
              className={cn('rounded-md py-1.5', mode === m ? 'bg-sheet text-ink ' : 'text-ink-3')}
            >
              {m === 'in' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-4 grid gap-4 rounded-xl border border-hairline bg-sheet p-4">
          {mode === 'up' && (
            <div className="grid gap-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" required autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            {mode === 'up' && <p className="text-xs text-ink-3">At least {MIN_PASSWORD} characters.</p>}
          </div>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
          <Button type="submit" disabled={pending || !backendConfigured()} className="h-10">
            {pending && <Loader2 className="animate-spin" aria-hidden />} {mode === 'in' ? 'Sign in' : 'Create account'}
          </Button>
        </form>
      </main>
    </div>
  )
}
