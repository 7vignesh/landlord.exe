import { describe, expect, it } from 'vitest'
import { buildItemizationRequest, formatCents, runAudit } from './index'
import { claim, input } from './fixtures'

describe('missing itemized invoice (disputed_unitemized)', () => {
  it('flags a charge at the threshold with no invoice and allows $0 until resolved', () => {
    const result = runAudit(input([claim({ id: 'c1', category: 'cleaning', amountCents: 5000 })]))
    const first = result.claims[0]
    expect(first.outcome).toBe('disputed_unitemized')
    expect(first.allowedCents).toBe(0)
    expect(first.itemization?.missing).toEqual(['invoice_reference', 'invoice_total'])
    expect(result.totals.pendingItemizationCents).toBe(5000)
    expect(result.totals.refundDueCents).toBe(240000)
  })

  it('does not flag one cent below the threshold', () => {
    const result = runAudit(input([claim({ id: 'c1', category: 'cleaning', amountCents: 4999 })]))
    expect(result.claims[0].outcome).toBe('approved')
  })

  it('flags an invoice whose total differs from the amount claimed', () => {
    const result = runAudit(
      input([claim({ id: 'c1', amountCents: 25000, invoice: { ref: 'INV-9', totalCents: 18000 } })]),
    )
    const first = result.claims[0]
    expect(first.outcome).toBe('disputed_unitemized')
    expect(first.itemization?.missing).toEqual(['invoice_total_mismatch'])
    expect(first.itemization?.invoiceTotalCents).toBe(18000)
  })

  it('treats a blank invoice reference as missing', () => {
    const result = runAudit(input([claim({ id: 'c1', amountCents: 9000, invoice: { ref: '   ', totalCents: 9000 } })]))
    expect(result.claims[0].itemization?.missing).toEqual(['invoice_reference'])
  })
})

describe('polite itemization request generator', () => {
  const result = runAudit(
    input([
      claim({ id: 'c1', description: 'Deep cleaning', category: 'cleaning', amountCents: 25000 }),
      claim({ id: 'c2', description: 'Carpet patch', category: 'other', amountCents: 12000, invoice: { ref: 'INV-3', totalCents: 9000 } }),
      claim({ id: 'c3', description: 'Towel rail', amountCents: 8500, invoice: { ref: 'PLB', totalCents: 8500 } }),
    ]),
  )

  it('asks only about the unitemized claims, naming each with its amount', () => {
    const request = buildItemizationRequest(result, {
      landlordName: 'Mr Rao',
      tenantName: 'Asha',
      propertyLabel: 'Unit 4B',
      replyByISO: '2025-09-15',
    })
    expect(request).not.toBeNull()
    expect(request!.claimIds).toEqual(['c1', 'c2'])
    expect(request!.body).toContain('Hello Mr Rao,')
    expect(request!.body).toContain('Deep cleaning ($250.00)')
    expect(request!.body).toContain('Carpet patch ($120.00)')
    expect(request!.body).not.toContain('Towel rail')
    expect(request!.body).toContain('the invoice total ($90.00)')
    expect(request!.body).toContain('amount claimed ($120.00)')
    expect(request!.body).toContain('by 2025-09-15')
    expect(request!.body.trimEnd().endsWith('Asha')).toBe(true)
    expect(request!.subject).toContain('itemized invoices')
  })

  it('stays courteous and makes no threats', () => {
    const body = buildItemizationRequest(result)!.body.toLowerCase()
    expect(body).toContain('thank you')
    expect(body).toContain('please')
    for (const word of ['sue', 'court', 'illegal', 'fraud', 'demand', 'lawyer']) {
      expect(body).not.toContain(word)
    }
  })

  it('uses singular wording for a single claim', () => {
    const single = runAudit(input([claim({ id: 'c1', description: 'Deep cleaning', amountCents: 25000 })]))
    const request = buildItemizationRequest(single)!
    expect(request.body).toContain('the following charge,')
    expect(request.subject).toContain('invoice:')
  })

  it('returns null when nothing needs itemization', () => {
    const clean = runAudit(input([claim({ id: 'c1', amountCents: 8500, invoice: { ref: 'PLB', totalCents: 8500 } })]))
    expect(buildItemizationRequest(clean)).toBeNull()
  })

  it('is deterministic', () => {
    expect(buildItemizationRequest(result, { tenantName: 'Asha' })).toEqual(
      buildItemizationRequest(result, { tenantName: 'Asha' }),
    )
  })
})

describe('formatCents', () => {
  it('formats with grouping and two decimals', () => {
    expect(formatCents(0)).toBe('$0.00')
    expect(formatCents(5)).toBe('$0.05')
    expect(formatCents(123456)).toBe('$1,234.56')
    expect(formatCents(-60000)).toBe('-$600.00')
    expect(formatCents(100000000, '₹')).toBe('₹1,000,000.00')
  })
})
