import type { WorkspaceView } from './repo'

export const WORKSPACE_STEPS = [
  { to: 'baseline', n: '01', label: 'Baseline' },
  { to: 'move-out', n: '02', label: 'Move-Out Diff' },
  { to: 'audit', n: '03', label: 'Deduction Audit' },
  { to: 'report', n: '04', label: 'Settlement Report' },
] as const

export type WorkspaceStep = (typeof WORKSPACE_STEPS)[number]['to']

/** Which steps already have their work done, derived from the workspace itself. */
export function stepCompletion(ws: WorkspaceView): Record<WorkspaceStep, boolean> {
  const baseline = ws.evidence.filter((e) => e.phase === 'move_in')
  const matched = baseline.filter((b) => ws.evidence.some((e) => e.phase === 'move_out' && e.baselineItemId === b.id))
  return {
    baseline: baseline.length > 0,
    'move-out': baseline.length > 0 && matched.length === baseline.length,
    audit: ws.claims.length > 0,
    report: false,
  }
}
