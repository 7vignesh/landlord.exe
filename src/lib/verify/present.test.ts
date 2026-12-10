import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RULES_REGISTRY } from '../audit/v2'
import { LIVE_TSA_DISPLAY_LABELS, PROVENANCE_LABELS } from '../provenance'
import { VERIFIER_ANCHORS } from '../trustAnchors'
import { OVERALL, checkText, integrityAnswer, isDemonstration, itemTierText, itemTimeText, manifestTimeText, timeAnswer } from './present'
import { verifyBundle, type ItemResult, type VerificationResult } from './verifyBundle'

const pub = join(import.meta.dirname, '..', '..', '..', 'public', 'samples')
const read = (name: string) => new Uint8Array(readFileSync(join(pub, name)))
const options = { referenceTimeUtc: '2026-12-09T00:00:00Z', anchors: VERIFIER_ANCHORS, rules: RULES_REGISTRY }

/** Every piece of text the Verify page builds from a result. */
function allText(r: VerificationResult): string {
  return [
    OVERALL[r.integrity].title,
    ...Object.values(integrityAnswer(r)),
    ...Object.values(timeAnswer(r)),
    manifestTimeText(r),
    ...r.items.flatMap((i) => [itemTierText(i), itemTimeText(i) ?? '']),
    ...r.checks.map((c) => checkText(c, r)),
  ].join('\n')
}

describe('demonstration bundles are never worded as historical evidence', () => {
  it('the genuine sample: no "existed by", no "RFC 3161 timestamped" label, simulated times only', async () => {
    const r = await verifyBundle(read('unit-4b-sample-bundle.zip'), options)
    expect(isDemonstration(r)).toBe(true)
    const text = allText(r)
    expect(text).not.toMatch(/existed by/i)
    expect(text).not.toContain(PROVENANCE_LABELS.live_tsa)
    expect(text).toContain('demonstration token time')
    expect(text).toMatch(/simulated/)
    const demoItems = r.items.filter((i) => i.timeEvidence === 'rfc3161_demonstration')
    expect(demoItems.length).toBeGreaterThan(0)
    for (const i of demoItems) {
      expect(itemTierText(i)).toBe(LIVE_TSA_DISPLAY_LABELS.demonstration)
      expect(itemTimeText(i)).toMatch(/^demonstration token time .* \(simulated\)$/)
    }
  })

  it('answers the file question with files only, and keeps the demonstration headline', async () => {
    const r = await verifyBundle(read('unit-4b-sample-bundle.zip'), options)
    expect(integrityAnswer(r).heading).toBe('Files match the supplied fingerprints')
    expect(integrityAnswer(r).heading).not.toMatch(/timestamp|anchor/i)
    expect(integrityAnswer(r).body).toMatch(/does not prove authenticity/)
    expect(OVERALL[r.integrity].title).toBe('Demonstration only — not independently timestamped')
    expect(timeAnswer(r).heading).toBe('Demonstration timestamps only')
    expect(timeAnswer(r).tone).toBe('amber')
  })

  it('the tampered sample still fails, named as changed, with the real failure messages', async () => {
    const r = await verifyBundle(read('unit-4b-sample-bundle-tampered.zip'), options)
    expect(integrityAnswer(r)).toMatchObject({ tone: 'rose', heading: 'Changed or damaged' })
    expect(OVERALL[r.integrity].title).toBe('Changed or damaged')
    const failed = r.checks.filter((c) => c.status === 'fail')
    expect(failed.length).toBeGreaterThan(0)
    for (const c of failed) expect(checkText(c, r)).toBe(c.message)
    expect(allText(r)).not.toMatch(/existed by/i)
  })
})

describe('wording for non-demonstration time evidence', () => {
  const base = (over: Partial<ItemResult>): ItemResult => ({
    id: 'e1', path: 'evidence/a.jpg', kind: 'photo', acquisition: 'live_capture', tier: 1, tierLabel: PROVENANCE_LABELS.live_tsa,
    fileCheck: 'pass', timeEvidence: 'rfc3161_verified', existedByUtc: '2025-09-01T09:00:00Z',
    reportedDate: { value: '2025-09-01T09:00:00Z', source: 'device_clock' }, coveredByAnchor: false, flags: [], ...over,
  } as ItemResult)

  it('only a verified production token says "existed by"', () => {
    expect(itemTimeText(base({}))).toMatch(/^existed by .* \(independent timestamp\)$/)
    expect(itemTierText(base({}))).toBe(PROVENANCE_LABELS.live_tsa)
  })

  it('unverifiable and invalid tokens lose the "timestamped" label and give no time', () => {
    for (const [ev, label] of [['rfc3161_unverifiable', LIVE_TSA_DISPLAY_LABELS.unverified], ['rfc3161_invalid', LIVE_TSA_DISPLAY_LABELS.invalid]] as const) {
      const i = base({ timeEvidence: ev, existedByUtc: undefined })
      expect(itemTierText(i)).toBe(label)
      expect(itemTimeText(i)).toBeUndefined()
    }
  })

  it('Tier 2 labels pass through unchanged', () => {
    const i = base({ tier: 2, tierLabel: PROVENANCE_LABELS.retro_exif, timeEvidence: 'self_reported', existedByUtc: undefined })
    expect(itemTierText(i)).toBe(PROVENANCE_LABELS.retro_exif)
  })

  it('an unanchored, matching bundle is not called authentic or timestamped', () => {
    const r = { integrity: 'verified_unanchored', anchor: { status: 'not_applicable', code: 'no_anchor' }, items: [base({ timeEvidence: 'hash_chain_only', existedByUtc: undefined, tierLabel: PROVENANCE_LABELS.live_chain })], checks: [], reproducibility: 'reproduced' } as unknown as VerificationResult
    expect(OVERALL[r.integrity].title).toBe('Intact, but not anchored')
    expect(integrityAnswer(r).body).toMatch(/does not prove authenticity/)
    expect(timeAnswer(r)).toMatchObject({ heading: 'No independent timestamps', tone: 'slate' })
    expect(manifestTimeText(r)).toMatch(/not anchored/)
  })

  it('a bundle with no manifest anchor reads as no timestamps, not as unverifiable', () => {
    const r = { integrity: 'verified_unanchored', anchor: { status: 'indeterminate', code: 'anchor_missing' }, items: [base({ timeEvidence: 'self_reported', existedByUtc: undefined, tier: 2, tierLabel: PROVENANCE_LABELS.retro_exif })], checks: [], reproducibility: 'reproduced' } as unknown as VerificationResult
    expect(timeAnswer(r).heading).toBe('No independent timestamps')
    expect(manifestTimeText(r)).toBe('The manifest has no timestamp, so it is not anchored to an outside time.')
  })

  it('an anchor from an unknown authority is reported as could not be verified', () => {
    const r = { integrity: 'verified_unanchored', anchor: { status: 'indeterminate', code: 'untrusted_root' }, items: [], checks: [], reproducibility: 'reproduced' } as unknown as VerificationResult
    expect(timeAnswer(r).heading).toBe('Timestamps could not be verified')
  })
})
