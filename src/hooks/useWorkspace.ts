import { createContext, useContext } from 'react'
import type { WorkspaceRepository, WorkspaceView } from '@/lib/repo'

export interface WorkspaceState {
  ws: WorkspaceView
  repo: WorkspaceRepository
  /** Runs a repository change, then reloads. Resolves `{ ok: false }` (and sets `error`) if it fails. */
  mutate: <T>(action: (repo: WorkspaceRepository) => Promise<T>) => Promise<{ ok: true; value: T } | { ok: false; error: string }>
  busy: boolean
  error: string | null
  clearError: () => void
  reload: () => Promise<void>
}

export const WorkspaceContext = createContext<WorkspaceState | null>(null)

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used inside <WorkspaceProvider>')
  return ctx
}
