import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthContext, type AuthState, type SessionUser } from '@/hooks/useAuth'
import { backend, backendConfigured } from '@/lib/backend'

type Session = { status: AuthState['status']; user?: SessionUser }

async function readSession(): Promise<Session> {
  if (!backendConfigured()) return { status: 'unavailable' }
  try {
    const { data } = await backend().auth.getSession()
    const u = data?.session?.user
    return u ? { status: 'signed_in', user: { id: u.id, email: u.email ?? undefined, name: u.name ?? undefined } } : { status: 'signed_out' }
  } catch {
    return { status: 'signed_out' }
  }
}

/** Reads the Amplify session on load and after sign-in or sign-out. The demo never needs it. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>(() => ({ status: backendConfigured() ? 'loading' : 'unavailable' }))

  const refresh = useCallback(async () => setSession(await readSession()), [])

  const signOut = useCallback(async () => {
    if (backendConfigured()) await backend().auth.signOut()
    setSession({ status: 'signed_out' })
  }, [])

  useEffect(() => {
    if (!backendConfigured()) return
    let active = true
    void readSession().then((s) => {
      if (active) setSession(s)
    })
    return () => {
      active = false
    }
  }, [])

  const value = useMemo<AuthState>(() => ({ ...session, refresh, signOut }), [session, refresh, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
