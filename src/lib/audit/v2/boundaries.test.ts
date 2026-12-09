import { describe, expect, it } from 'vitest'
import { depreciatedCents } from '../engine'
import { MAX_CENTS, runAssessment } from './engine'
import { INPUT_SCHEMA, RULES_VERSION, type AssessmentInput } from './types'

/** Regression tests for the pre-deployment audit: invalid dates and amounts beyond exact integer arithmetic. */
const base = (lease: Partial<AssessmentInput['lease']> = {}, claims: AssessmentInput['claims'] = []): AssessmentInput => ({
  schema: INPUT_SCHEMA,
  rulesVersion: RULES_VERSION,
  config: { itemizationThresholdCents: 100000, usefulLifeMonths: {}, applyDepreciation: true },
  lease: { startISO: null, endISO: '2025-09-01', depositCents: 100000, ...lease },
  claims,
  evidence: [],
})
const claim = (amountCents: number, id = 'c1'): AssessmentInput['claims'][number] => ({
  id, description: 'x', category: 'other', amountCents, defectTag: null, roomId: null, baselineItemId: null,
  moveOutItemId: null, invoiceRef: null, invoiceTotalCents: null, invoiceItemId: null, ageAtMoveInMonths: 0,
})

describe('assessment boundaries', () => {
  it('rejects impossible calendar dates even with no move-in date', () => {
    expect(() => runAssessment(base({ endISO: '2025-99-99' }))).toThrow(/calendar date/)
    expect(() => runAssessment(base({ endISO: '2025-02-30' }))).toThrow(/calendar date/)
    expect(() => runAssessment(base({ startISO: '2025-13-01' }))).toThrow(/calendar date/)
  })

  it('refuses amounts that could not be summed exactly instead of returning an inexact total', () => {
    const big = Number.MAX_SAFE_INTEGER
    expect(() => runAssessment(base({}, [claim(big, 'a'), claim(big, 'b'), claim(big, 'c')]))).toThrow(/between 1 and/)
    expect(() => runAssessment(base({ depositCents: big }))).toThrow(/between 0 and/)
  })

  it('keeps totals exact at the largest accepted amounts', () => {
    const r = runAssessment(base({ depositCents: MAX_CENTS }, [claim(MAX_CENTS, 'a'), claim(MAX_CENTS - 1, 'b')]))
    expect(r.totals.claimedCents).toBe(2 * MAX_CENTS - 1)
    expect(Number.isSafeInteger(r.totals.claimedCents)).toBe(true)
  })

  it('depreciates exactly at large values and unchanged for normal ones', () => {
    const big = Number.MAX_SAFE_INTEGER
    expect(depreciatedCents(big, 3, 1)).toBe(Number((2n * BigInt(big) * 2n + 3n) / 6n))
    expect(depreciatedCents(100001, 2, 1)).toBe(50001)
    expect(depreciatedCents(100000, 24, 24)).toBe(0)
  })
})
