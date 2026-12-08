import { createContext, useContext } from 'react'

export interface SessionUser {
  id: string
  email?: string
  name?: string
}

export interface AuthState {
  status: 'loading' | 'signed_out' | 'signed_in' | 'unavailable'
  user?: SessionUser
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
