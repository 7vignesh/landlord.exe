import { describe, expect, it } from 'vitest'
import { proofSummary } from './proof'
import { LEGACY_TOKEN_NOTE, badgeTextFor, isServerValidated } from './provenance'
import type { EvidenceView } from './repo'

/** N2: a recorded token that this server never checked must never be shown as validated. */
const item = (timestamp: EvidenceView['timestamp']): EvidenceView => ({
  id: 'x', roomId: 'r', phase: 'move_in', sha256: 'a'.repeat(64), bytes: 1, mime: 'image/jpeg', capturedAtUtc: '2020-01-01T00:00:00.000Z',
  provenance: 'live_tsa', flags: [], tags: [], note: '', imageUrl: '', timestamp,
})
const legacy = { tsaName: 'DigiCert', genTimeUtc: '2020-01-01T00:00:01.000Z', simulated: false, tsrBase64: 'AAAA' }

describe('timestamp trust levels', () => {
  it('a legacy (or unlabelled) token is not server-validated, and says so', () => {
    expect(isServerValidated(legacy)).toBe(false)
    expect(isServerValidated({ ...legacy, validation: 'legacy_unvalidated' })).toBe(false)
    expect(proofSummary(item({ ...legacy, validation: 'legacy_unvalidated' }))).toContain(LEGACY_TOKEN_NOTE.toLowerCase())
    expect(proofSummary(item(legacy))).toContain(LEGACY_TOKEN_NOTE.toLowerCase())
    expect(badgeTextFor('live_tsa', { unvalidated: true })).toBe('SHA-256 + RFC 3161 token (not validated)')
  })

  it('only a server-validated real token counts as validated; demonstration tokens never do', () => {
    expect(isServerValidated({ ...legacy, validation: 'server_validated' })).toBe(true)
    expect(proofSummary(item({ ...legacy, validation: 'server_validated' }))).toContain('validated by this server')
    expect(isServerValidated({ ...legacy, simulated: true, validation: 'server_validated' })).toBe(false)
    expect(badgeTextFor('live_tsa', { simulated: true })).toBe('SHA-256 + TSA (simulated)')
    expect(badgeTextFor('live_tsa')).toBe('SHA-256 + RFC 3161 token')
  })
})
