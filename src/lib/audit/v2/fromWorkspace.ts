import type { AuditConfig, Claim } from '../types'
import type { Provenance } from '../../provenance'
import { PROVENANCE_TIER } from '../../provenance'
import { INPUT_SCHEMA, RULES_VERSION, type AssessmentInput, type EvidenceKind, type RulesConfig } from './types'

export interface WorkspaceLike {
  lease: { startISO: string | null; endISO: string; depositCents: number }
  config: AuditConfig
  claims: readonly (Claim & { moveOutItemId?: string; invoiceItemId?: string })[]
  evidence: readonly { id: string; kind?: EvidenceKind; roomId: string | null; phase: 'move_in' | 'move_out' | 'other'; tags: string[]; provenance: Provenance }[]
}

export function rulesConfigFrom(config: AuditConfig): RulesConfig {
  return { itemizationThresholdCents: config.itemizationThresholdCents, usefulLifeMonths: { ...config.usefulLifeMonths }, applyDepreciation: true }
}

/**
 * The exact input the engine sees, with explicit nulls, sorted lists and trimmed text, so the same workspace
 * always produces the same bytes. Notes are left out: they never affect a figure, and they may be personal.
 */
export function assessmentInputFrom(ws: WorkspaceLike): AssessmentInput {
  const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null)
  return {
    schema: INPUT_SCHEMA,
    rulesVersion: RULES_VERSION,
    config: rulesConfigFrom(ws.config),
    lease: { startISO: ws.lease.startISO, endISO: ws.lease.endISO, depositCents: ws.lease.depositCents },
    claims: ws.claims.map((c) => ({
      id: c.id,
      description: c.description.trim(),
      category: c.category,
      amountCents: c.amountCents,
      defectTag: opt(c.defectTag),
      roomId: opt(c.roomId),
      baselineItemId: opt(c.baselineItemId),
      moveOutItemId: opt(c.moveOutItemId),
      invoiceRef: opt(c.invoice?.ref),
      invoiceTotalCents: c.invoice?.totalCents ?? null,
      invoiceItemId: opt(c.invoiceItemId),
      ageAtMoveInMonths: c.ageAtMoveInMonths ?? 0,
    })),
    evidence: [...ws.evidence]
      .map((e) => ({ id: e.id, kind: e.kind ?? ('photo' as const), roomId: e.roomId, phase: e.phase, tags: [...e.tags].sort(), tier: PROVENANCE_TIER[e.provenance] }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  }
}
