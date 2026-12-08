import { describe, expect, it } from 'vitest'
import { buildItemizationRequest, buildSettlementProposal, runAudit } from './index'
import { demoAuditInput, getDemoWorkspace } from '../demo/seed'
import { formatMoney } from '../format'
import { claim, input } from './fixtures'

const demoResult = runAudit(demoAuditInput(getDemoWorkspace()))

describe('settlement proposal', () => {
  const proposal = buildSettlementProposal(demoResult, { landlordName: 'Mr Rao', tenantName: 'Asha', propertyLabel: 'Unit 4B', format: formatMoney })

  it('states the refund and the deductions with Indian digit grouping', () => {
    expect(proposal.body).toContain('Hello Mr Rao,')
    expect(proposal.body).toContain('₹11,550')
    expect(proposal.body).toContain('₹1,08,450 of the ₹1,20,000 deposit')
    expect(proposal.body.trimEnd().endsWith('Asha')).toBe(true)
  })

  it('separates accepted, reconsider and pending-invoice charges', () => {
    const body = proposal.body
    expect(body.indexOf('Charges I am happy to accept')).toBeGreaterThan(-1)
    expect(body.indexOf('Charges I ask you to reconsider')).toBeGreaterThan(body.indexOf('happy to accept'))
    expect(body.indexOf('Charges I can review once I have an itemized invoice')).toBeGreaterThan(body.indexOf('reconsider'))
    expect(body).toContain('Replace damaged bedroom laminate section (₹9,000 after allowing for the age of the item)')
    expect(body).toContain('Kitchen countertop burn repair')
    expect(body).toContain('[Disputed: Pre-Existing Defect]')
    expect(body).toContain('[Disputed: Normal Wear & Tear]')
    expect(body).toContain('Repainting living room and bedroom: ₹18,000')
    expect(body).toContain('subject to the invoices above')
  })

  it('is polite and makes no threats', () => {
    const body = proposal.body.toLowerCase()
    for (const word of ['sue', 'court', 'illegal', 'fraud', 'lawyer', 'demand']) expect(body).not.toContain(word)
  })

  it('is deterministic and omits empty sections', () => {
    expect(buildSettlementProposal(demoResult, { format: formatMoney })).toEqual(buildSettlementProposal(demoResult, { format: formatMoney }))
    const simple = runAudit(input([claim({ id: 'a', amountCents: 8500, invoice: { ref: 'X', totalCents: 8500 } })]))
    const body = buildSettlementProposal(simple).body
    expect(body).not.toContain('reconsider')
    expect(body).not.toContain('itemized invoice:')
  })

  it('reports a shortfall when approved deductions exceed the deposit', () => {
    const over = runAudit(input([claim({ id: 'a', amountCents: 300000, invoice: { ref: 'X', totalCents: 300000 } })]))
    expect(buildSettlementProposal(over).body).toContain('more than the')
  })
})

describe('itemization request with an Indian-format money formatter', () => {
  it('names the painting claim in rupees and asks for a vendor invoice', () => {
    const request = buildItemizationRequest(demoResult, { format: formatMoney, tenantName: 'Asha', landlordName: 'Mr Rao', propertyLabel: 'Unit 4B' })!
    expect(request.claimIds).toEqual(['claim-paint', 'claim-cleaning'])
    expect(request.body).toContain('Repainting living room and bedroom (₹18,000)')
    expect(request.body).toContain('a copy of the invoice or receipt')
    expect(request.body).toContain('the invoice total')
    expect(request.body).toContain('Deep cleaning (₹7,500)')
  })
})
