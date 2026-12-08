import { useMemo } from 'react'
import { AuditInputError, runAudit, type AuditResult } from '@/lib/audit'
import type { BaselineItem } from '@/lib/audit'
import type { WorkspaceView } from '@/lib/repo'

export interface AuditState {
  result: AuditResult | null
  error: string | null
}

export function baselineOf(ws: WorkspaceView): BaselineItem[] {
  return ws.evidence
    .filter((e) => e.phase === 'move_in')
    .map((e) => ({ id: e.id, roomId: e.roomId, tags: e.tags, note: e.note, provenance: e.provenance }))
}

/** Runs the deterministic audit engine whenever the claims, lease or baseline change. */
export function useAudit(ws: WorkspaceView): AuditState {
  return useMemo(() => {
    try {
      return {
        result: runAudit({ lease: ws.lease, baseline: baselineOf(ws), claims: ws.claims, config: ws.config }),
        error: null,
      }
    } catch (e) {
      return { result: null, error: e instanceof AuditInputError ? e.message : 'The audit could not run.' }
    }
  }, [ws])
}
