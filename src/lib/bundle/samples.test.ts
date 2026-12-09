import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RULES_REGISTRY } from '../audit/v2'
import { VERIFIER_ANCHORS } from '../trustAnchors'
import { verifyBundle } from '../verify/verifyBundle'

const pub = join(import.meta.dirname, '..', '..', '..', 'public', 'samples')
const read = (name: string) => new Uint8Array(readFileSync(join(pub, name)))
const options = { referenceTimeUtc: '2026-12-09T00:00:00Z', anchors: VERIFIER_ANCHORS, rules: RULES_REGISTRY }

describe('the committed sample bundles, checked exactly as the Verify page checks them', () => {
  it('the genuine sample verifies on all three axes, as demonstration evidence', async () => {
    const r = await verifyBundle(read('unit-4b-sample-bundle.zip'), options)
    expect(r.integrity).toBe('verified_demonstration')
    expect(r.anchor).toMatchObject({ status: 'pass', kind: 'demonstration' })
    expect(r.reproducibility).toBe('reproduced')
    const byId = Object.fromEntries(r.items.map((i) => [i.id, i.timeEvidence]))
    expect(byId['mi-living-1']).toBe('hash_chain_only')
    expect(byId['mi-kitchen-1']).toBe('rfc3161_demonstration')
    expect(byId['mi-bathroom-1']).toBe('self_reported')
    // Nothing in a sample is ever presented as independent time evidence.
    expect(r.items.some((i) => i.timeEvidence === 'rfc3161_verified')).toBe(false)
    expect(r.checks.filter((c) => c.status === 'fail')).toEqual([])
  })

  it('the tampered sample fails and names the edited photo', async () => {
    const r = await verifyBundle(read('unit-4b-sample-bundle-tampered.zip'), options)
    expect(r.integrity).toBe('failed')
    const failures = r.checks.filter((c) => c.status === 'fail')
    expect(failures.map((c) => [c.code, c.path])).toContainEqual(['hash_mismatch', 'evidence/mi-kitchen-1.svg'])
    expect(r.items.find((i) => i.id === 'mi-kitchen-1')?.fileCheck).toBe('fail')
  })
})
