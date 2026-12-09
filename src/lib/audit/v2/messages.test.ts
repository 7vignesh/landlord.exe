import { describe, expect, it } from 'vitest'
import { formatCents } from '../itemization'
import { runAssessment } from './engine'
import { buildItemizationRequest, buildSettlementProposal } from './messages'
import { INPUT_SCHEMA, RULES_VERSION, type AssessmentClaim, type AssessmentInput } from './types'

const c = (over: Partial<AssessmentClaim> & Pick<AssessmentClaim, 'id' | 'category' | 'amountCents' | 'description'>): AssessmentClaim => ({
  defectTag: null, roomId: null, baselineItemId: null, moveOutItemId: null, invoiceRef: null, invoiceTotalCents: null, invoiceItemId: null, ageAtMoveInMonths: 0, ...over,
})
const input: AssessmentInput = {
  schema: INPUT_SCHEMA,
  rulesVersion: RULES_VERSION,
  config: { itemizationThresholdCents: 5000, usefulLifeMonths: { carpet: 60 }, applyDepreciation: true },
  lease: { startISO: '2023-09-01', endISO: '2025-09-01', depositCents: 100_000 },
  claims: [
    c({ id: 'burn', description: 'Countertop burn', category: 'repair', amountCents: 9000, defectTag: 'burn', baselineItemId: 'mi-1' }),
    c({ id: 'clean', description: 'Deep cleaning', category: 'cleaning', amountCents: 7500 }),
    c({ id: 'carpet', description: 'Carpet', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 }),
    c({ id: 'mismatch', description: 'Door repair', category: 'repair', amountCents: 9000, invoiceRef: 'D-1', invoiceTotalCents: 8000 }),
  ],
  evidence: [{ id: 'mi-1', kind: 'photo', roomId: 'k', phase: 'move_in', tags: ['burn'], tier: 1 }],
}
const result = runAssessment(input)
const fmt = (n: number) => formatCents(n)

describe('settlement proposal', () => {
  const p = buildSettlementProposal(result, { propertyLabel: 'Flat 2', format: fmt })

  it('states the range and what it depends on, with figures from the totals', () => {
    expect(p.body).toContain(`deductions of ${fmt(36_000)} now, and the return of ${fmt(64_000)}`)
    expect(p.body).toContain(`at most ${fmt(36_000 + 16_500)}, and ${fmt(100_000 - 36_000 - 16_500)} would be returned`)
  })

  it('separates accepted, questioned and pending charges', () => {
    expect(p.body).toMatch(/Charges I accept:\n- Carpet: \$360\.00 \(of \$600\.00 claimed/)
    expect(p.body).toMatch(/Charges I ask you to reconsider:\n- Countertop burn/)
    expect(p.body).toMatch(/once I have an itemized invoice:\n- Deep cleaning: \$75\.00\n- Door repair: \$90\.00/)
  })

  it('makes no legal claims or threats', () => {
    expect(p.body).not.toMatch(/legal|law|court|tribunal|entitled|must|demand|guarantee/i)
  })
})

describe('itemization request', () => {
  it('asks for exactly what is missing on each pending charge', () => {
    const r = buildItemizationRequest(result, { format: fmt })!
    expect(r.claimIds).toEqual(['clean', 'mismatch'])
    expect(r.body).toContain('1. Deep cleaning ($75.00): could you please send a copy of the invoice or receipt (or its reference number) and the invoice total?')
    expect(r.body).toContain('2. Door repair ($90.00): could you please send an explanation of the difference between the invoice total and the amount charged?')
  })

  it('can be limited to chosen claims, and is null when nothing is pending', () => {
    expect(buildItemizationRequest(result, { claimIds: ['mismatch'] })!.claimIds).toEqual(['mismatch'])
    expect(buildItemizationRequest(result, { claimIds: ['carpet'] })).toBeNull()
  })
})
