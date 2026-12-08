import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { backend, backendConfigured } from '@/lib/backend'

export interface SessionUser {
  id: string
  email?: string
  name?: string
}

interface AuthState {
  status: 'loading' | 'signed_out' | 'signed_in' | 'unavailable'
  user?: SessionUser
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/** Reads the Amplify session once on load and again after sign-in or sign-out. The demo never needs it. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>(backendConfigured() ? 'loading' : 'unavailable')
  const [user, setUser] = useState<SessionUser | undefined>()

  const refresh = useCallback(async () => {
    if (!backendConfigured()) {
      setStatus('unavailable')
      return
    }
    try {
      const { data } = await backend().auth.getSession()
      const u = data?.session?.user
      setUser(u ? { id: u.id, email: u.email ?? undefined, name: u.name ?? undefined } : undefined)
      setStatus(u ? 'signed_in' : 'signed_out')
    } catch {
      setUser(undefined)
      setStatus('signed_out')
    }
  }, [])

  const signOut = useCallback(async () => {
    if (backendConfigured()) await backend().auth.signOut()
    setUser(undefined)
    setStatus('signed_out')
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const value = useMemo(() => ({ status, user, refresh, signOut }), [status, user, refresh, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
