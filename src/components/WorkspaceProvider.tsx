import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { WorkspaceContext, type WorkspaceState } from '@/hooks/useWorkspace'
import { repositoryFor, type WorkspaceView } from '@/lib/repo'

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

/**
 * Loads one property and offers `mutate` for changes. Mount it with `key={id}` so switching
 * property starts from a clean state.
 */
export function WorkspaceProvider({
  id,
  children,
  fallback,
}: {
  id: string
  children: ReactNode
  fallback: (state: { loading: boolean; error: string | null }) => ReactNode
}) {
  const repo = useMemo(() => repositoryFor(id), [id])
  const [ws, setWs] = useState<WorkspaceView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    repo.load().then(
      (view) => active && setWs(view),
      (e: unknown) => active && setLoadError(message(e, 'Could not load this property')),
    )
    return () => {
      active = false
    }
  }, [repo])

  const reload = useCallback(async () => {
    try {
      setWs(await repo.load())
      setLoadError(null)
    } catch (e) {
      setLoadError(message(e, 'Could not load this property'))
    }
  }, [repo])

  const mutate = useCallback<WorkspaceState['mutate']>(
    async (action) => {
      setBusy(true)
      setError(null)
      try {
        const value = await action(repo)
        await reload()
        return { ok: true, value }
      } catch (e) {
        const text = message(e, 'Something went wrong')
        setError(text)
        return { ok: false, error: text }
      } finally {
        setBusy(false)
      }
    },
    [repo, reload],
  )

  const clearError = useCallback(() => setError(null), [])
  const value = useMemo<WorkspaceState | null>(
    () => (ws ? { ws, repo, mutate, busy, error, clearError, reload } : null),
    [ws, repo, mutate, busy, error, clearError, reload],
  )

  if (!value) return <>{fallback({ loading: !loadError, error: loadError })}</>
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}
