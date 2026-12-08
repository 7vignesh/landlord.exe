import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { repositoryFor, type WorkspaceRepository, type WorkspaceView } from '@/lib/repo'

interface WorkspaceState {
  ws: WorkspaceView
  repo: WorkspaceRepository
  /** Runs a repository change, then reloads. Resolves false (and sets `error`) if it fails. */
  mutate: <T>(action: (repo: WorkspaceRepository) => Promise<T>) => Promise<{ ok: true; value: T } | { ok: false }>
  busy: boolean
  error: string | null
  clearError: () => void
  reload: () => Promise<void>
}

const WorkspaceContext = createContext<WorkspaceState | null>(null)

export function WorkspaceProvider({ id, children, fallback }: { id: string; children: ReactNode; fallback: (state: { loading: boolean; error: string | null }) => ReactNode }) {
  const repo = useMemo(() => repositoryFor(id), [id])
  const [ws, setWs] = useState<WorkspaceView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const alive = useRef(true)

  const reload = useCallback(async () => {
    try {
      const view = await repo.load()
      if (alive.current) {
        setWs(view)
        setLoadError(null)
      }
    } catch (e) {
      if (alive.current) setLoadError(e instanceof Error ? e.message : 'Could not load this property')
    }
  }, [repo])

  useEffect(() => {
    alive.current = true
    setWs(null)
    void reload()
    return () => {
      alive.current = false
    }
  }, [reload])

  const mutate = useCallback<WorkspaceState['mutate']>(
    async (action) => {
      setBusy(true)
      setError(null)
      try {
        const value = await action(repo)
        await reload()
        return { ok: true, value }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong')
        return { ok: false }
      } finally {
        if (alive.current) setBusy(false)
      }
    },
    [repo, reload],
  )

  const value = useMemo(
    () => (ws ? { ws, repo, mutate, busy, error, clearError: () => setError(null), reload } : null),
    [ws, repo, mutate, busy, error, reload],
  )

  if (!value) return <>{fallback({ loading: !loadError, error: loadError })}</>
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used inside <WorkspaceProvider>')
  return ctx
}
