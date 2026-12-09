/**
 * Regression tests for the audit's PKI-profile findings. Each case builds a certificate path outside the supported
 * profile and checks the verifier refuses it with an accurate status; a well-formed control path must still pass.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { Pki, opensslAvailable, signToken } from '../../../tests/support/adversarialPki'
import { checkPssParams, verifyTimestampToken, type TrustAnchor } from './tsr'

const DATA = new TextEncoder().encode('evidence bytes')
const GEN = new Date('2026-06-01T00:00:00Z')
const NOW = '2026-06-02T00:00:00Z'

describe.skipIf(!opensslAvailable)('supported TSA profile (adversarial paths)', () => {
  const pki = new Pki()
  let root: Uint8Array
  let anchors: TrustAnchor[]
  const chainTo = async (cas: { name: string; ext: string; bits?: number; md?: string }[], opts: { duplicateAttributeValue?: boolean } = {}) => {
    let issuer = 'root'
    const ders: Uint8Array[] = []
    for (const c of cas) {
      ders.unshift(pki.issue(c.name, c.ext, { issuer, bits: c.bits, md: c.md }))
      issuer = c.name
    }
    const tsaName = `tsa-${cas.map((c) => c.name).join('-')}`
    const tsaDer = pki.issue(tsaName, 'tsa', { issuer })
    const tsr = await signToken({ data: DATA, tsaDer, tsaPk8: pki.pk8(tsaName), chain: ders, genTime: GEN, ...opts })
    return verifyTimestampToken(tsr, DATA, anchors, { referenceTimeUtc: NOW })
  }

  beforeAll(() => {
    root = pki.issue('root', 'root')
    anchors = [{ name: 'Adversarial test root', kind: 'production', der: root }]
  }, 60_000)
  afterAll(() => pki.cleanup())

  it('control: a well-formed path passes', async () => {
    expect(await chainTo([{ name: 'good', ext: 'inter' }])).toMatchObject({ status: 'pass' })
  }, 30_000)

  it('refuses an intermediate with pathLenConstraint 0 that issued a subordinate CA', async () => {
    expect(await chainTo([{ name: 'pl0', ext: 'ca_pathlen0' }, { name: 'sub', ext: 'inter' }])).toMatchObject({ status: 'fail', code: 'path_length_exceeded' })
  }, 30_000)

  it('refuses an unknown critical extension', async () => {
    expect(await chainTo([{ name: 'unk', ext: 'ca_unknown_critical' }])).toMatchObject({ status: 'unsupported', code: 'unsupported_critical_extension' })
  }, 30_000)

  it('refuses critical name constraints (not evaluated by this verifier), well-formed or malformed', async () => {
    expect(await chainTo([{ name: 'nc', ext: 'ca_name_constraints' }])).toMatchObject({ status: 'unsupported', code: 'unsupported_critical_extension' })
    const malformed = await chainTo([{ name: 'ncbad', ext: 'ca_malformed_nc' }])
    expect(malformed.status).not.toBe('pass')
  }, 30_000)

  it('refuses a 1024-bit intermediate key', async () => {
    expect(await chainTo([{ name: 'weak', ext: 'inter', bits: 1024 }])).toMatchObject({ status: 'unsupported', code: 'weak_key' })
  }, 30_000)

  it('refuses an intermediate signed with SHA-1', async () => {
    const r = await chainTo([{ name: 'sha1', ext: 'inter', md: 'sha1' }])
    expect(r.status).not.toBe('pass')
    expect(['weak_certificate_signature', 'untrusted_chain']).toContain(r.code)
  }, 30_000)

  it('refuses a signed attribute with more than one value', async () => {
    expect(await chainTo([{ name: 'attr', ext: 'inter' }], { duplicateAttributeValue: true })).toMatchObject({ status: 'fail', code: 'multi_valued_signed_attribute' })
  }, 30_000)
})

describe('RSA-PSS parameters', () => {
  const alg = (oid: string, params?: asn1js.BaseBlock) => new pkijs.AlgorithmIdentifier({ algorithmId: oid, ...(params ? { algorithmParams: params } : {}) })
  const sha = (oid: string) => new pkijs.AlgorithmIdentifier({ algorithmId: oid, algorithmParams: new asn1js.Null() })
  const pss = (p: Partial<{ hash: string; mgf: string; mgfHash: string; salt: number; trailer: number }>) =>
    alg(
      '1.2.840.113549.1.1.10',
      new pkijs.RSASSAPSSParams({
        hashAlgorithm: sha(p.hash ?? '2.16.840.1.101.3.4.2.1'),
        maskGenAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: p.mgf ?? '1.2.840.113549.1.1.8', algorithmParams: sha(p.mgfHash ?? p.hash ?? '2.16.840.1.101.3.4.2.1').toSchema() }),
        saltLength: p.salt ?? 32,
        trailerField: p.trailer ?? 1,
      }).toSchema(),
    )

  it('accepts SHA-256 / MGF1-SHA-256 / salt 32 / trailer 1', () => expect(checkPssParams(pss({}))).toBeUndefined())
  it('refuses absent parameters (SHA-1 defaults)', () => expect(checkPssParams(alg('1.2.840.113549.1.1.10'))?.code).toBe('unsupported_pss_parameters'))
  it('refuses an unknown MGF', () => expect(checkPssParams(pss({ mgf: '1.2.3.4' }))?.code).toBe('unsupported_pss_parameters'))
  it('refuses an MGF hash that differs from the signature hash', () => expect(checkPssParams(pss({ mgfHash: '2.16.840.1.101.3.4.2.3' }))?.code).toBe('unsupported_pss_parameters'))
  it('refuses an invalid trailer field', () => expect(checkPssParams(pss({ trailer: 2 }))?.code).toBe('unsupported_pss_parameters'))
  it('refuses a short salt', () => expect(checkPssParams(pss({ salt: 8 }))?.code).toBe('unsupported_pss_parameters'))
  it('refuses SHA-1 as the PSS hash', () => expect(checkPssParams(pss({ hash: '1.3.14.3.2.26' }))?.code).toBe('unsupported_pss_parameters'))
  it('ignores non-PSS algorithms', () => expect(checkPssParams(alg('1.2.840.113549.1.1.11', new asn1js.Null()))).toBeUndefined())
})
