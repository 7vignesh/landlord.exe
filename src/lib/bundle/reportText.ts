import { CATEGORY_LABELS } from '../audit/labels'
import { MISSING_TEXT, describeAssumption, describeStep, explain, statusLabel, type Money } from '../audit/v2/describe'
import { buildSettlementProposal } from '../audit/v2/messages'
import type { AssessmentResult } from '../audit/v2/types'

/**
 * report.txt inside a bundle: the settlement report as plain text, readable in any editor and stable enough to
 * diff. Built only from the stored assessment result, so a reader can check it against audit/result.json.
 */
export function buildReportText(args: {
  result: AssessmentResult
  propertyLabel: string
  leaseStartISO: string | null
  leaseEndISO: string
  money: Money
  generatedAtUtc: string
}): string {
  const { result: r, money } = args
  const t = r.totals
  const line = (label: string, value: string) => `${label.padEnd(58, '.')} ${value}`
  const out = [
    'SECURITY DEPOSIT SETTLEMENT REPORT',
    `${args.propertyLabel}`,
    `Tenancy: ${args.leaseStartISO ?? 'move-in date not given'} to ${args.leaseEndISO}${r.tenancyMonths === null ? '' : ` (${r.tenancyMonths} months)`}`,
    `Prepared: ${args.generatedAtUtc}   Rules: ${r.rulesVersion}`,
    '',
    'SUMMARY',
    line('Deposit held', money(t.depositCents)),
    line('Deductions claimed', money(t.claimedCents)),
    line('Supported by what was provided', money(t.supportedCents)),
    line('Waiting for itemized invoices', money(t.pendingCents)),
    line('Not supported by the evidence or stated assumptions', money(t.contestedCents)),
    line('Refund if only documented charges are kept', money(t.refundIfOnlyDocumentedCents)),
    line('Refund if every pending charge is documented and kept', money(t.refundIfPendingAllowedCents)),
    '',
    'CHARGES',
  ]
  r.claims.forEach((c, i) => {
    out.push(
      '',
      `${String(i + 1).padStart(2, '0')}. ${c.description} (${CATEGORY_LABELS[c.category]}): ${money(c.claimedCents)} claimed`,
      `    ${statusLabel(c)}. ${explain(c, money)}`,
      `    Supported ${money(c.supportedCents)}; waiting ${money(c.pendingCents)}; not supported ${money(c.contestedCents)}.`,
      ...c.steps.map((s) => `    - ${describeStep(s, money)}`),
      ...c.assumptions.map((a) => `    Assumption: ${describeAssumption(a, money)}`),
      ...c.missing.map((m) => `    ${m.required ? 'Needed' : 'Optional'}: ${MISSING_TEXT[m.code]}`),
      ...(c.evidence.length ? [`    Evidence used: ${c.evidence.map((e) => `${e.id} (${e.role.replace(/_/g, ' ')}, ${e.basis.replace(/_/g, ' ')}, tier ${e.tier})`).join('; ')}`] : []),
    )
  })
  out.push(
    '',
    'PROPOSED MESSAGE TO THE LANDLORD',
    '',
    buildSettlementProposal(r, { propertyLabel: args.propertyLabel, format: money }).body,
    '',
    'This report is arithmetic over the evidence the tenant supplied and the assumptions listed above. It is not',
    'legal advice and does not predict any outcome. Deposit rules vary by jurisdiction.',
    '',
  )
  return out.join('\n')
}
