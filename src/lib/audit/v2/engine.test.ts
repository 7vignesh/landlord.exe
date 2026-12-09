import { describe, expect, it } from 'vitest'
import { sha256Hex } from '../../hash'
import { AuditInputError } from '../dates'
import { runAssessment } from './engine'
import { assessmentInputBytes, assessmentResultBytes, reproduce } from './rules'
import { INPUT_SCHEMA, RULES_VERSION, type AssessmentClaim, type AssessmentEvidence, type AssessmentInput } from './types'

const claim = (over: Partial<AssessmentClaim> & Pick<AssessmentClaim, 'id' | 'category' | 'amountCents'>): AssessmentClaim => ({
  description: over.id,
  defectTag: null,
  roomId: null,
  baselineItemId: null,
  moveOutItemId: null,
  invoiceRef: null,
  invoiceTotalCents: null,
  invoiceItemId: null,
  ageAtMoveInMonths: 0,
  ...over,
})
const photo = (id: string, roomId: string, tags: string[], tier: 1 | 2 = 1): AssessmentEvidence => ({ id, kind: 'photo', roomId, phase: 'move_in', tags, tier })
const input = (claims: AssessmentClaim[], over: Partial<AssessmentInput> = {}): AssessmentInput => ({
  schema: INPUT_SCHEMA,
  rulesVersion: RULES_VERSION,
  config: { itemizationThresholdCents: 5000, usefulLifeMonths: { painting: 36, carpet: 60 }, applyDepreciation: true },
  lease: { startISO: '2023-09-01', endISO: '2025-09-01', depositCents: 100_000 },
  claims,
  evidence: [photo('mi-1', 'kitchen', ['countertop-burn']), photo('mi-2', 'bath', ['tile-crack'], 2)],
  ...over,
})
const one = (c: AssessmentClaim, over: Partial<AssessmentInput> = {}) => runAssessment(input([c], over)).claims[0]

describe('runAssessment: statuses', () => {
  it('a defect already on a linked move-in photo is contradicted, with the evidence and how it was matched', () => {
    const a = one(claim({ id: 'c', category: 'repair', amountCents: 9000, defectTag: 'Countertop-Burn ', baselineItemId: 'mi-1' }))
    expect(a).toMatchObject({ status: 'contradicted_by_move_in_evidence', supportedCents: 0, pendingCents: 0, contestedCents: 9000 })
    expect(a.evidence).toEqual([{ id: 'mi-1', role: 'move_in_record', basis: 'linked_item', tier: 1 }])
  })

  it('a room-and-tag match says so, and flags self-reported move-in evidence', () => {
    const a = one(claim({ id: 'c', category: 'repair', amountCents: 9000, defectTag: 'tile-crack', roomId: 'bath' }))
    expect(a.evidence[0]).toMatchObject({ basis: 'room_tag_match', tier: 2 })
    expect(a.flags).toContain('self_reported_move_in_evidence')
  })

  it('a defect with no move-in record for that room asks for one, without changing the numbers', () => {
    const a = one(claim({ id: 'c', category: 'repair', amountCents: 4000, defectTag: 'hole', roomId: 'bedroom' }))
    expect(a.status).toBe('documented')
    expect(a.missing).toContainEqual({ code: 'move_in_record', required: false })
  })

  it('an item past its assumed life is not supported, and the assumption is stated', () => {
    const a = one(claim({ id: 'c', category: 'painting', amountCents: 20_000, ageAtMoveInMonths: 12, invoiceRef: 'X', invoiceTotalCents: 20_000 }))
    expect(a).toMatchObject({ status: 'not_supported_by_age_assumption', supportedCents: 0, contestedCents: 20_000 })
    expect(a.assumptions[0]).toEqual({ code: 'useful_life', values: { category: 'painting', lifeMonths: 36, ageMonths: 36, ageAtMoveInMonths: 12, tenancyMonths: 24 } })
  })

  it('a partly aged item is supported at the reduced value, with the step that produced it', () => {
    const a = one(claim({ id: 'c', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 }))
    expect(a).toMatchObject({ status: 'documented', supportedCents: 36_000, contestedCents: 24_000 })
    expect(a.flags).toContain('age_reduction_applied')
    expect(a.steps.map((s) => [s.code, s.resultCents])).toEqual([['claimed', 60_000], ['age_adjusted', 36_000], ['supported', 36_000]])
  })

  it('a missing invoice makes the charge PENDING at its value, never zero', () => {
    const a = one(claim({ id: 'c', category: 'cleaning', amountCents: 7500 }))
    expect(a).toMatchObject({ status: 'documentation_pending', supportedCents: 0, pendingCents: 7500, contestedCents: 0 })
    expect(a.missing.filter((m) => m.required).map((m) => m.code)).toEqual(['invoice_reference', 'invoice_total'])
  })

  it('a pending charge that is also aged waits at its aged value', () => {
    const a = one(claim({ id: 'c', category: 'carpet', amountCents: 60_000 }))
    expect(a).toMatchObject({ status: 'documentation_pending', pendingCents: 36_000, contestedCents: 24_000 })
  })

  it('an invoice total that differs from the charge is pending and flagged', () => {
    const a = one(claim({ id: 'c', category: 'repair', amountCents: 9000, invoiceRef: 'INV-1', invoiceTotalCents: 8000 }))
    expect(a).toMatchObject({ status: 'documentation_pending', pendingCents: 9000 })
    expect(a.flags).toContain('invoice_total_mismatch')
  })

  it('the threshold is inclusive; one cent below needs no invoice', () => {
    expect(one(claim({ id: 'c', category: 'repair', amountCents: 5000 })).status).toBe('documentation_pending')
    expect(one(claim({ id: 'c', category: 'repair', amountCents: 4999 }))).toMatchObject({ status: 'documented', supportedCents: 4999, flags: ['below_itemization_threshold'] })
  })

  it('an attached invoice document is listed as evidence and stops the "upload a copy" prompt', () => {
    const doc: AssessmentEvidence = { id: 'inv-1', kind: 'invoice', roomId: null, phase: 'other', tags: [], tier: 2 }
    const a = one(claim({ id: 'c', category: 'repair', amountCents: 9000, invoiceRef: 'INV-1', invoiceTotalCents: 9000, invoiceItemId: 'inv-1' }), { evidence: [doc] })
    expect(a.evidence).toEqual([{ id: 'inv-1', role: 'invoice', basis: 'attached', tier: 2 }])
    expect(a.missing).toEqual([])
  })
})

describe('runAssessment: disputes without a move-in record', () => {
  it('with no move-in date, no age adjustment is made and the result says why', () => {
    const r = runAssessment(input([claim({ id: 'c', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 })], { lease: { startISO: null, endISO: '2025-09-01', depositCents: 100_000 }, evidence: [] }))
    expect(r.tenancyMonths).toBeNull()
    expect(r.claims[0]).toMatchObject({ status: 'documented', supportedCents: 60_000, flags: ['tenancy_unknown'] })
    expect(r.claims[0].assumptions[0].code).toBe('tenancy_unknown')
  })

  it('depreciation can be switched off, and that is stated', () => {
    const a = one(claim({ id: 'c', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 }), { config: { itemizationThresholdCents: 5000, usefulLifeMonths: { carpet: 60 }, applyDepreciation: false } })
    expect(a.supportedCents).toBe(60_000)
    expect(a.assumptions[0].code).toBe('depreciation_off')
  })
})

describe('runAssessment: totals are a range', () => {
  it('reconciles, and gives the refund if pending charges are allowed and if they are not', () => {
    const r = runAssessment(input([
      claim({ id: 'a', category: 'repair', amountCents: 9000, defectTag: 'countertop-burn', baselineItemId: 'mi-1' }),
      claim({ id: 'b', category: 'cleaning', amountCents: 7500 }),
      claim({ id: 'c', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 }),
    ]))
    expect(r.totals).toEqual({
      depositCents: 100_000,
      claimedCents: 76_500,
      supportedCents: 36_000,
      pendingCents: 7500,
      contestedCents: 33_000,
      refundIfPendingAllowedCents: 56_500,
      refundIfOnlyDocumentedCents: 64_000,
    })
  })

  it('holds for generated inputs: parts add up, the range is ordered, nothing is negative per claim', () => {
    let seed = 42
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const cats = ['painting', 'carpet', 'flooring', 'appliance', 'blinds', 'cleaning', 'repair', 'other'] as const
    for (let run = 0; run < 300; run++) {
      const claims = Array.from({ length: 1 + rnd(8) }, (_, i) =>
        claim({
          id: `c${i}`,
          category: cats[rnd(cats.length)],
          amountCents: 1 + rnd(500_000),
          ageAtMoveInMonths: rnd(80),
          ...(rnd(2) ? { invoiceRef: 'R', invoiceTotalCents: rnd(3) ? null : 1 } : {}),
          ...(rnd(4) === 0 ? { defectTag: 'countertop-burn', roomId: 'kitchen' } : {}),
        }),
      )
      const r = runAssessment(input(claims, { lease: { startISO: rnd(3) ? '2022-01-15' : null, endISO: '2025-03-10', depositCents: rnd(1_000_000) } }))
      for (const c of r.claims) {
        expect(c.supportedCents + c.pendingCents + c.contestedCents).toBe(c.claimedCents)
        expect(Math.min(c.supportedCents, c.pendingCents, c.contestedCents)).toBeGreaterThanOrEqual(0)
      }
      const t = r.totals
      expect(t.supportedCents + t.pendingCents + t.contestedCents).toBe(t.claimedCents)
      expect(t.refundIfOnlyDocumentedCents - t.refundIfPendingAllowedCents).toBe(t.pendingCents)
    }
  })
})

describe('validation', () => {
  it('rejects floats, unknown categories, bad dates and duplicates', () => {
    expect(() => runAssessment(input([claim({ id: 'c', category: 'repair', amountCents: 10.5 })]))).toThrow(AuditInputError)
    expect(() => runAssessment(input([claim({ id: 'c', category: 'boat' as never, amountCents: 10 })]))).toThrow(AuditInputError)
    expect(() => runAssessment(input([], { lease: { startISO: '2025-09-02', endISO: '2025-09-01', depositCents: 0 } }))).toThrow(AuditInputError)
    expect(() => runAssessment(input([claim({ id: 'c', category: 'repair', amountCents: 1 }), claim({ id: 'c', category: 'repair', amountCents: 2 })]))).toThrow(AuditInputError)
    expect(() => runAssessment({ ...input([]), rulesVersion: 'assessment-9' as never })).toThrow(AuditInputError)
  })
})

describe('reproduction', () => {
  const fixture = input([
    claim({ id: 'a', category: 'repair', amountCents: 9000, defectTag: 'countertop-burn', baselineItemId: 'mi-1' }),
    claim({ id: 'b', category: 'cleaning', amountCents: 7500 }),
    claim({ id: 'c', category: 'carpet', amountCents: 60_000, invoiceRef: 'X', invoiceTotalCents: 60_000 }),
    claim({ id: 'd', category: 'painting', amountCents: 30_000, ageAtMoveInMonths: 20 }),
  ])

  it('re-running the stored input gives the stored result, byte for byte', () => {
    const stored = assessmentResultBytes(runAssessment(fixture))
    expect(Buffer.from(reproduce(assessmentInputBytes(fixture))).equals(Buffer.from(stored))).toBe(true)
  })

  it('refuses input that is not canonical', () => {
    const bytes = new TextEncoder().encode(` ${new TextDecoder().decode(assessmentInputBytes(fixture))}`)
    expect(() => reproduce(bytes)).toThrow()
  })

  // Golden values: if this fails, the rules changed. Do NOT update the hashes; add a new RULES_VERSION instead.
  it(`${RULES_VERSION} still produces the same result for a fixed input`, async () => {
    expect(await sha256Hex(assessmentInputBytes(fixture))).toBe(GOLDEN.input)
    expect(await sha256Hex(assessmentResultBytes(runAssessment(fixture)))).toBe(GOLDEN.result)
  })
})

const GOLDEN = {
  input: 'fa8087244e933c27d084b349bf8b78a76b53e20a0831768648edd09a99c60186',
  result: '78bbd869445ec580392a6bce87025aee1e41f462114ca5d220c49b5a5337564c',
}
