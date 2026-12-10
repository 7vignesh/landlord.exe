import type { WorkspaceMode, WorkspaceView } from './repo'

export type WorkspaceStep = 'baseline' | 'move-out' | 'evidence' | 'audit' | 'report'

export interface StepDef {
  to: WorkspaceStep
  label: string
  /** For the compact phone tabs. */
  short: string
}

/**
 * Protect: document the place from move-in, then compare at move-out.
 * Dispute: start from the deductions already made; add whatever evidence exists; no move-in record needed.
 */
export const STEPS_BY_MODE: Readonly<Record<WorkspaceMode, readonly StepDef[]>> = {
  protect: [
    { to: 'baseline', label: 'Move-in', short: 'Move-in' },
    { to: 'move-out', label: 'Move-out', short: 'Move-out' },
    { to: 'audit', label: 'Deductions', short: 'Deductions' },
    { to: 'report', label: 'Report & share', short: 'Report' },
  ],
  dispute: [
    { to: 'audit', label: 'Deductions', short: 'Deductions' },
    { to: 'evidence', label: 'Evidence', short: 'Evidence' },
    { to: 'report', label: 'Report & share', short: 'Report' },
  ],
}

export function stepsFor(mode: WorkspaceMode): readonly StepDef[] {
  return STEPS_BY_MODE[mode]
}

export function firstStep(mode: WorkspaceMode): WorkspaceStep {
  return STEPS_BY_MODE[mode][0].to
}

/** Which steps already have their work done, derived from the workspace itself. */
export function stepCompletion(ws: WorkspaceView): Record<WorkspaceStep, boolean> {
  const photos = ws.evidence.filter((e) => (e.kind ?? 'photo') === 'photo')
  const baseline = photos.filter((e) => e.phase === 'move_in')
  const matched = baseline.filter((b) => photos.some((e) => e.phase === 'move_out' && e.baselineItemId === b.id))
  return {
    baseline: baseline.length > 0,
    'move-out': baseline.length > 0 && matched.length === baseline.length,
    evidence: ws.evidence.length > 0,
    audit: ws.claims.length > 0,
    report: false,
  }
}
