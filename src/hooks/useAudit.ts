import { useMemo } from 'react'
import { AuditInputError } from '@/lib/audit'
import { assessmentInputFrom, runAssessment, type AssessmentInput, type AssessmentResult } from '@/lib/audit/v2'
import type { WorkspaceView } from '@/lib/repo'

export interface AssessmentState {
  input: AssessmentInput | null
  result: AssessmentResult | null
  error: string | null
}

/** The exact engine input for a workspace. The same function feeds the screen, the report and the exported bundle. */
export function assessmentInputOf(ws: WorkspaceView): AssessmentInput {
  return assessmentInputFrom({
    lease: ws.lease,
    config: ws.config,
    claims: ws.claims,
    evidence: ws.evidence.map((e) => ({ id: e.id, kind: e.kind, roomId: e.roomId || null, phase: e.phase, tags: e.tags, provenance: e.provenance })),
  })
}

export function assess(ws: WorkspaceView): AssessmentState {
  try {
    const input = assessmentInputOf(ws)
    return { input, result: runAssessment(input), error: null }
  } catch (e) {
    return { input: null, result: null, error: e instanceof AuditInputError ? e.message : 'The assessment could not run.' }
  }
}

/** Runs the deterministic assessment whenever the claims, dates or evidence change. */
export function useAssessment(ws: WorkspaceView): AssessmentState {
  return useMemo(() => assess(ws), [ws])
}
