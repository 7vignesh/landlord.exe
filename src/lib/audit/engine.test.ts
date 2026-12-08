import { describe, expect, it } from 'vitest'
import { AuditInputError, depreciatedCents, runAudit } from './index'
import { BASELINE, LEASE, claim, input } from './fixtures'

function only(claims: ReturnType<typeof claim>[], overrides = {}) {
  const result = runAudit(input(claims, overrides))
  return { result, first: result.claims[0] }
}

describe('pre-existing move-in defect rejection (disputed_preexisting)', () => {
  it('rejects a claim whose defect is on the referenced move-in item', () => {
    const { first, result } = only([
      claim({ id: 'c1', category: 'repair', amountCents: 18000, defectTag: 'countertop-burn', baselineItemId: 'mi-kitchen-1' }),
    ])
    expect(first.outcome).toBe('disputed_preexisting')
    expect(first.allowedCents).toBe(0)
    expect(first.disputedCents).toBe(18000)
    expect(first.reasons[0].code).toBe('preexisting_defect')
    expect(first.reasons[0].evidenceIds).toEqual(['mi-kitchen-1'])
    expect(result.totals.refundDueCents).toBe(LEASE.depositCents)
  })

  it('matches by room when no baseline item is named, ignoring case and spacing', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 9000, defectTag: '  WALL-scuff ', roomId: 'living' })])
    expect(first.outcome).toBe('disputed_preexisting')
    expect(first.reasons[0].evidenceIds).toEqual(['mi-living-1'])
  })

  it('does not match a defect recorded in a different room', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 9000, defectTag: 'wall-scuff', roomId: 'kitchen', invoice: { ref: 'R1', totalCents: 9000 } })])
    expect(first.outcome).toBe('approved')
  })

  it('needs a scope (item or room): a tag alone matches nothing', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 4000, defectTag: 'countertop-burn' })])
    expect(first.outcome).toBe('approved')
  })

  it('takes precedence over missing invoices and wear and tear', () => {
    const { first } = only([
      claim({ id: 'c1', category: 'painting', amountCents: 60000, defectTag: 'nail-holes', roomId: 'living', ageAtMoveInMonths: 0 }),
    ])
    expect(first.outcome).toBe('disputed_preexisting')
    expect(first.itemization).toBeUndefined()
  })

  it('flags when the only supporting move-in evidence is retroactive (Tier 2)', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 7000, defectTag: 'grout-stain', roomId: 'bath' })])
    expect(first.outcome).toBe('disputed_preexisting')
    const codes = first.reasons.map((r) => r.code)
    expect(codes).toContain('self_reported_baseline')
    expect(first.reasons.find((r) => r.code === 'self_reported_baseline')?.text).toContain('Retroactive / Self-Reported EXIF')
  })

  it('does not add the self-reported note for Tier 1 evidence', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 7000, defectTag: 'countertop-burn', roomId: 'kitchen' })])
    expect(first.reasons.map((r) => r.code)).not.toContain('self_reported_baseline')
  })
})

describe('tenancy-duration wear-and-tear rejection (disputed_wear_and_tear)', () => {
  it('rejects an item already past its useful life at move-out', () => {
    // blinds: life 60 months. 40 months old at move-in + 24 months of tenancy = 64.
    const { first } = only([
      claim({ id: 'c1', category: 'blinds', amountCents: 32000, ageAtMoveInMonths: 40, invoice: { ref: 'B-77', totalCents: 32000 } }),
    ])
    expect(first.outcome).toBe('disputed_wear_and_tear')
    expect(first.allowedCents).toBe(0)
    expect(first.disputedCents).toBe(32000)
    expect(first.reasons[0].code).toBe('wear_and_tear_full')
  })

  it('rejects when age equals the useful life exactly', () => {
    // painting: life 36. 12 months old at move-in + 24 months = 36.
    const { first } = only([claim({ id: 'c1', category: 'painting', amountCents: 60000, ageAtMoveInMonths: 12 })])
    expect(first.outcome).toBe('disputed_wear_and_tear')
  })

  it('rejects regardless of invoice quality (nothing to itemize when nothing is owed)', () => {
    const { first } = only([claim({ id: 'c1', category: 'painting', amountCents: 60000, ageAtMoveInMonths: 20 })])
    expect(first.outcome).toBe('disputed_wear_and_tear')
    expect(first.itemization).toBeUndefined()
  })

  it('depreciates part-way through the life as approved_reduced', () => {
    // painting: life 36, tenancy 24 -> 12/36 of 60000 remains
    const { first } = only([
      claim({ id: 'c1', category: 'painting', amountCents: 60000, invoice: { ref: 'INV-1042', totalCents: 60000 } }),
    ])
    expect(first.outcome).toBe('approved_reduced')
    expect(first.allowedCents).toBe(20000)
    expect(first.disputedCents).toBe(40000)
    expect(first.reasons.map((r) => r.code)).toContain('wear_and_tear_partial')
  })

  it('uses the tenancy length from the lease dates', () => {
    const short = { lease: { ...LEASE, endISO: '2024-03-01' } } // 6 months
    const { first, result } = only(
      [claim({ id: 'c1', category: 'carpet', amountCents: 120000, invoice: { ref: 'C1', totalCents: 120000 } })],
      short,
    )
    expect(result.tenancyMonths).toBe(6)
    expect(first.allowedCents).toBe(108000) // 54/60
  })

  it('does not depreciate categories without a useful life', () => {
    const { first } = only([claim({ id: 'c1', category: 'cleaning', amountCents: 4000 })])
    expect(first.outcome).toBe('approved')
    expect(first.allowedCents).toBe(4000)
  })

  it('rounds half up in integer cents', () => {
    expect(depreciatedCents(1, 2, 1)).toBe(1) // 0.5 -> 1
    expect(depreciatedCents(1, 3, 1)).toBe(1) // 0.667 -> 1
    expect(depreciatedCents(1, 3, 2)).toBe(0) // 0.333 -> 0
    expect(depreciatedCents(3, 4, 1)).toBe(2) // 2.25 -> 2
    expect(depreciatedCents(100, 36, 0)).toBe(100)
    expect(depreciatedCents(100, 36, 99)).toBe(0)
  })
})

describe('valid tenant-caused damage (approved)', () => {
  it('approves the full amount of a supported repair', () => {
    const { first, result } = only([
      claim({ id: 'c1', category: 'repair', amountCents: 8500, invoice: { ref: 'PLB-204', totalCents: 8500 } }),
    ])
    expect(first.outcome).toBe('approved')
    expect(first.allowedCents).toBe(8500)
    expect(first.disputedCents).toBe(0)
    expect(result.totals.refundDueCents).toBe(240000 - 8500)
  })

  it('approves a charge below the itemization threshold without an invoice', () => {
    const { first } = only([claim({ id: 'c1', amountCents: 4999 })])
    expect(first.outcome).toBe('approved')
    expect(first.reasons.map((r) => r.code)).toContain('invoice_not_required')
  })

  it('reports a negative refund when approved deductions exceed the deposit', () => {
    const { result } = only(
      [claim({ id: 'c1', amountCents: 300000, invoice: { ref: 'BIG', totalCents: 300000 } })],
    )
    expect(result.totals.allowedCents).toBe(300000)
    expect(result.totals.refundDueCents).toBe(-60000)
  })
})

describe('totals and determinism', () => {
  const mixed = [
    claim({ id: 'a', category: 'painting', amountCents: 60000, invoice: { ref: 'INV-1', totalCents: 60000 } }),
    claim({ id: 'b', category: 'blinds', amountCents: 32000, ageAtMoveInMonths: 40 }),
    claim({ id: 'c', amountCents: 18000, defectTag: 'countertop-burn', baselineItemId: 'mi-kitchen-1' }),
    claim({ id: 'd', category: 'cleaning', amountCents: 25000 }),
    claim({ id: 'e', amountCents: 8500, invoice: { ref: 'PLB', totalCents: 8500 } }),
  ]

  it('produces each outcome once for the demo-style mix', () => {
    const { result } = only(mixed)
    expect(result.claims.map((c) => c.outcome)).toEqual([
      'approved_reduced',
      'disputed_wear_and_tear',
      'disputed_preexisting',
      'disputed_unitemized',
      'approved',
    ])
    expect(result.totals).toEqual({
      depositCents: 240000,
      claimedCents: 143500,
      allowedCents: 28500,
      disputedCents: 115000,
      pendingItemizationCents: 25000,
      refundDueCents: 211500,
    })
  })

  it('returns identical output for identical input and does not mutate it', () => {
    const data = input(mixed)
    const snapshot = JSON.stringify(data)
    const a = runAudit(data)
    const b = runAudit(data)
    expect(a).toEqual(b)
    expect(JSON.stringify(data)).toBe(snapshot)
  })

  it('keeps every amount reconciled over many generated claim sets', () => {
    let seed = 12345
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed
    }
    const categories = ['painting', 'carpet', 'flooring', 'appliance', 'blinds', 'cleaning', 'repair', 'other'] as const
    for (let run = 0; run < 200; run++) {
      const claims = Array.from({ length: 1 + (next() % 6) }, (_, i) => {
        const amountCents = 1 + (next() % 500000)
        const invoiced = next() % 2 === 0
        return claim({
          id: `g${i}`,
          category: categories[next() % categories.length],
          amountCents,
          ageAtMoveInMonths: next() % 90,
          defectTag: next() % 5 === 0 ? 'wall-scuff' : undefined,
          roomId: 'living',
          invoice: invoiced ? { ref: `R${i}`, totalCents: next() % 4 === 0 ? amountCents + 1 : amountCents } : undefined,
        })
      })
      const { claims: results, totals } = runAudit(input(claims))
      let allowed = 0
      for (const r of results) {
        expect(r.allowedCents).toBeGreaterThanOrEqual(0)
        expect(r.allowedCents).toBeLessThanOrEqual(r.claimedCents)
        expect(r.allowedCents + r.disputedCents).toBe(r.claimedCents)
        allowed += r.allowedCents
      }
      expect(totals.allowedCents).toBe(allowed)
      expect(totals.allowedCents + totals.disputedCents).toBe(totals.claimedCents)
      expect(totals.refundDueCents).toBe(totals.depositCents - totals.allowedCents)
    }
  })
})

describe('input validation', () => {
  it('rejects duplicate claim ids', () => {
    expect(() => runAudit(input([claim({ id: 'x' }), claim({ id: 'x' })]))).toThrow(AuditInputError)
  })
  it('rejects non-integer or non-positive cents', () => {
    expect(() => runAudit(input([claim({ id: 'x', amountCents: 10.5 })]))).toThrow(/integer/)
    expect(() => runAudit(input([claim({ id: 'x', amountCents: 0 })]))).toThrow(AuditInputError)
  })
  it('rejects a lease that ends before it starts', () => {
    expect(() => runAudit(input([], { lease: { ...LEASE, endISO: '2023-01-01' } }))).toThrow(/before/)
  })
  it('rejects an impossible calendar date', () => {
    expect(() => runAudit(input([], { lease: { ...LEASE, endISO: '2025-02-30' } }))).toThrow(/calendar date/)
  })
  it('accepts an audit with no claims', () => {
    const result = runAudit({ lease: LEASE, baseline: BASELINE, claims: [] })
    expect(result.totals.refundDueCents).toBe(LEASE.depositCents)
  })
})
