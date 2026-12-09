import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkTsaSignerProfile, verifyTimestampToken, type TrustAnchor } from './tsr'

const dir = join(import.meta.dirname, '..', '..', '..', 'tests', 'fixtures', 'tsr')
const read = (name: string) => new Uint8Array(readFileSync(join(dir, name)))
const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as {
  files: Record<string, string>
  roots: Record<string, string>
  tokens: Record<string, { file: string }>
}
const reference = JSON.parse(readFileSync(join(dir, 'openssl-reference.json'), 'utf8')) as { results: Record<string, { ok: boolean }> }

/** PEM (as written by OpenSSL) to DER. */
function pemToDer(name: string): Uint8Array {
  const body = readFileSync(join(dir, name), 'utf8').replace(/-----[^-]+-----|\s+/g, '')
  return new Uint8Array(Buffer.from(body, 'base64'))
}
const anchor = (name: string, label: string): TrustAnchor => ({ name: label, der: pemToDer(name) })
const RSA = [anchor('rsa-root.crt', 'Fixture RSA Root')]
const EC = [anchor('ec-root.crt', 'Fixture EC Root')]
const EVIL = [anchor('evil-root.crt', 'Attacker Root')]
const HASH_A = read('file-a.bin')
const HASH_B = read('file-b.bin')
const token = (name: string) => read(index.tokens[name].file)

describe('verifyTimestampToken: tokens made by OpenSSL', () => {
  it('accepts a valid RSA token whose certificate leads to the configured root', async () => {
    const r = await verifyTimestampToken(token('rsa-valid'), HASH_A, RSA)
    expect(r).toMatchObject({ status: 'pass', code: 'ok', anchor: 'Fixture RSA Root', signer: 'Fixture RSA Test TSA' })
    expect(r.genTimeUtc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  })

  it('accepts SHA-384 signatures and ECDSA keys', async () => {
    expect((await verifyTimestampToken(token('rsa-sha384-valid'), HASH_A, RSA)).status).toBe('pass')
    expect((await verifyTimestampToken(token('ec-valid'), HASH_A, EC)).status).toBe('pass')
  })

  it('does not trust a certificate because the token includes it', async () => {
    const r = await verifyTimestampToken(token('evil-valid'), HASH_A, RSA)
    expect(r).toMatchObject({ status: 'indeterminate', code: 'untrusted_chain' })
    // The same token is fine for someone who chose to trust that root: trust comes only from the configured list.
    expect((await verifyTimestampToken(token('evil-valid'), HASH_A, EVIL)).status).toBe('pass')
  })

  it('fails a token that covers a different file', async () => {
    expect(await verifyTimestampToken(token('rsa-valid'), HASH_B, RSA)).toMatchObject({ status: 'fail', code: 'imprint_mismatch' })
  })

  it('fails when the signature or the signed time has been altered', async () => {
    expect(await verifyTimestampToken(token('rsa-bad-signature'), HASH_A, RSA)).toMatchObject({ status: 'fail', code: 'signature_invalid' })
    expect(await verifyTimestampToken(token('rsa-tampered-gentime'), HASH_A, RSA)).toMatchObject({ status: 'fail', code: 'signature_invalid' })
  })

  it('fails when the signing certificate had expired at the reported time', async () => {
    expect(await verifyTimestampToken(token('rsa-cert-expired'), HASH_A, RSA)).toMatchObject({ status: 'fail', code: 'certificate_not_valid_at_gen_time' })
  })

  it('says indeterminate or unsupported, never pass, when material is missing or unsupported', async () => {
    expect(await verifyTimestampToken(token('rsa-no-certs'), HASH_A, RSA)).toMatchObject({ status: 'indeterminate', code: 'signer_certificate_missing' })
    expect(await verifyTimestampToken(token('rsa-no-intermediate'), HASH_A, RSA)).toMatchObject({ status: 'indeterminate', code: 'untrusted_chain' })
    expect(await verifyTimestampToken(token('rsa-sha1-signature'), HASH_A, RSA)).toMatchObject({ status: 'unsupported', code: 'unsupported_algorithm' })
    expect(await verifyTimestampToken(token('rsa-truncated'), HASH_A, RSA)).toMatchObject({ status: 'indeterminate', code: 'unparseable_token' })
    expect(await verifyTimestampToken(token('not-der'), HASH_A, RSA)).toMatchObject({ status: 'indeterminate', code: 'unparseable_token' })
    expect(await verifyTimestampToken(new Uint8Array(0), HASH_A, RSA)).toMatchObject({ status: 'indeterminate' })
    expect(await verifyTimestampToken(new Uint8Array(70_000), HASH_A, RSA)).toMatchObject({ status: 'indeterminate' })
  })

  it('has no trust anchors configured: indeterminate, not pass', async () => {
    expect(await verifyTimestampToken(token('rsa-valid'), HASH_A, [])).toMatchObject({ status: 'indeterminate', code: 'no_trust_anchors' })
  })

  it('warns when the token claims a time after the reference time', async () => {
    const r = await verifyTimestampToken(token('rsa-valid'), HASH_A, RSA, { referenceTimeUtc: '2020-01-01T00:00:00Z' })
    expect(r.status).toBe('pass')
    expect(r.warnings.join(' ')).toMatch(/clock/)
  })
})

describe('agreement with OpenSSL (`openssl ts -verify`, recorded by scripts/openssl-reference.mjs)', () => {
  // OpenSSL accepts SHA-1 signatures; this verifier deliberately does not.
  const STRICTER = new Set(['rsa-sha1-signature'])

  for (const name of Object.keys(index.tokens)) {
    it(`${name}: same outcome as OpenSSL`, async () => {
      const roots = name.startsWith('ec-') ? EC : name.startsWith('evil-') ? EVIL : RSA
      const ours = await verifyTimestampToken(token(name), HASH_A, roots)
      const theirs = reference.results[name]
      if (STRICTER.has(name)) expect(ours.status).not.toBe('pass')
      else expect(ours.status === 'pass').toBe(theirs.ok)
    })
  }
})

describe('checkTsaSignerProfile', () => {
  const cert = (name: string) => {
    const parsed = asn1js.fromBER(pemToDer(name).slice().buffer as ArrayBuffer)
    return new pkijs.Certificate({ schema: parsed.result })
  }
  beforeAll(() => undefined)

  it('accepts a certificate with a critical, exclusive time-stamping key usage', () => {
    expect(checkTsaSignerProfile(cert('rsa-tsa.crt'))).toMatchObject({ ok: true })
  })
  it('rejects a certificate with no extended key usage', () => {
    expect(checkTsaSignerProfile(cert('rsa-plain.crt'))).toMatchObject({ ok: false, code: 'eku_missing' })
  })
  it('rejects a time-stamping key usage that is not marked critical', () => {
    expect(checkTsaSignerProfile(cert('rsa-eku-noncritical.crt'))).toMatchObject({ ok: false, code: 'eku_not_critical' })
  })
  it('rejects a certificate authority certificate as a signer', () => {
    expect(checkTsaSignerProfile(cert('rsa-inter.crt')).ok).toBe(false)
  })
})
