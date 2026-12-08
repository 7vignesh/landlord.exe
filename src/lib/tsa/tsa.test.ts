import { describe, expect, it } from 'vitest'
import { bytesToBase64, bytesToHex } from '../bytes'
import { sha256HexOfText } from '../hash'
import { encode } from './der'
import { OID_SHA256, buildTimeStampReq, parseTimeStampResp, verifyTimestampResponse } from './index'

const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' // SHA-256("abc")
const NONCE = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)

/** Builds a structurally valid TimeStampResp. Synthetic: the CMS signature is not real. */
function fakeResponse(opts: { hash?: string; nonce?: Uint8Array; status?: number; genTime?: string; alg?: string } = {}): Uint8Array {
  const status = opts.status ?? 0
  const statusInfo = encode.sequence(encode.integer(status))
  if (status > 1) return encode.sequence(statusInfo)
  const tst = encode.sequence(
    encode.integer(1),
    encode.oid('1.2.3.4.1'),
    encode.sequence(
      encode.sequence(encode.oid(opts.alg ?? OID_SHA256), encode.null()),
      encode.octetString(Uint8Array.from((opts.hash ?? HASH).match(/../g)!, (h) => parseInt(h, 16))),
    ),
    encode.integer(4242),
    encode.generalizedTime(opts.genTime ?? '20250901101530Z'),
    ...(opts.nonce ? [encode.integerFromBytes(opts.nonce)] : []),
  )
  const signedData = encode.sequence(
    encode.integer(3),
    encode.set(encode.sequence(encode.oid(OID_SHA256))),
    encode.sequence(encode.oid('1.2.840.113549.1.9.16.1.4'), encode.context0(encode.octetString(tst))),
  )
  const token = encode.sequence(encode.oid('1.2.840.113549.1.7.2'), encode.context0(signedData))
  return encode.sequence(statusInfo, token)
}

describe('SHA-256 (Web Crypto)', () => {
  it('matches the published test vectors', async () => {
    expect(await sha256HexOfText('abc')).toBe(HASH)
    expect(await sha256HexOfText('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
})

describe('RFC 3161 TimeStampReq builder', () => {
  it('produces the exact DER bytes for a known hash and nonce', () => {
    const req = buildTimeStampReq(HASH, NONCE)
    const expected =
      '3043' + // SEQUENCE, 67 bytes
      '020101' + // version 1
      '3031' + // messageImprint
      '300d06096086480165030402010500' + // AlgorithmIdentifier: sha256, NULL
      '0420' + HASH + // hash OCTET STRING
      '0208' + '0102030405060708' + // nonce
      '0101ff' // certReq TRUE
    expect(bytesToHex(req.der)).toBe(expected)
    expect(req.nonceHex).toBe('0102030405060708')
    expect(req.derBase64).toBe(bytesToBase64(req.der))
  })

  it('is deterministic for the same inputs', () => {
    expect(buildTimeStampReq(HASH, NONCE).der).toEqual(buildTimeStampReq(HASH, NONCE).der)
  })

  it('prefixes 0x00 when the nonce high bit is set and honours certReq=false', () => {
    const req = buildTimeStampReq(HASH, Uint8Array.of(0x80, 1), { certReq: false })
    const hex = bytesToHex(req.der)
    expect(hex).toContain('0203008001') // INTEGER with leading zero
    expect(hex.endsWith('010100')).toBe(true)
  })

  it('rejects a malformed hash', () => {
    expect(() => buildTimeStampReq('abc', NONCE)).toThrow()
    expect(() => buildTimeStampReq(HASH.toUpperCase(), NONCE)).toThrow()
  })
})

describe('RFC 3161 TimeStampResp parsing and verification', () => {
  it('extracts the token fields', () => {
    const parsed = parseTimeStampResp(fakeResponse({ nonce: NONCE, genTime: '20250901101530.250Z' }))
    expect(parsed.status).toBe(0)
    expect(parsed.statusText).toBe('granted')
    expect(parsed.token).toMatchObject({
      genTimeISO: '2025-09-01T10:15:30.250Z',
      policyOid: '1.2.3.4.1',
      hashAlgorithmOid: OID_SHA256,
      messageImprintHex: HASH,
      serialNumberHex: '1092', // 4242
      nonceHex: '0102030405060708',
    })
  })

  it('verifies a token that covers the file hash and echoes the nonce', () => {
    const req = buildTimeStampReq(HASH, NONCE)
    const result = verifyTimestampResponse(fakeResponse({ nonce: NONCE }), { sha256Hex: HASH, nonceHex: req.nonceHex })
    expect(result.ok).toBe(true)
    expect(result.genTimeISO).toBe('2025-09-01T10:15:30Z')
    expect(result.signatureValidated).toBe(false)
  })

  it('accepts the base64 form stored in PostgreSQL', () => {
    const b64 = bytesToBase64(fakeResponse())
    expect(verifyTimestampResponse(b64, { sha256Hex: HASH }).ok).toBe(true)
  })

  it('fails when the token covers a different file', () => {
    const other = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    const result = verifyTimestampResponse(fakeResponse({ hash: other }), { sha256Hex: HASH })
    expect(result.ok).toBe(false)
    expect(result.checks.find((c) => c.name === 'message_imprint')?.ok).toBe(false)
  })

  it('fails when the nonce differs or is absent', () => {
    expect(verifyTimestampResponse(fakeResponse({ nonce: Uint8Array.of(9, 9) }), { sha256Hex: HASH, nonceHex: '0102030405060708' }).ok).toBe(false)
    expect(verifyTimestampResponse(fakeResponse(), { sha256Hex: HASH, nonceHex: '0102030405060708' }).ok).toBe(false)
  })

  it('fails on a non-SHA-256 token', () => {
    expect(verifyTimestampResponse(fakeResponse({ alg: '1.3.14.3.2.26' }), { sha256Hex: HASH }).ok).toBe(false)
  })

  it('reports a rejected request', () => {
    const parsed = parseTimeStampResp(fakeResponse({ status: 2 }))
    expect(parsed).toEqual({ status: 2, statusText: 'rejection' })
    const result = verifyTimestampResponse(fakeResponse({ status: 2 }), { sha256Hex: HASH })
    expect(result.ok).toBe(false)
    expect(result.checks[0].detail).toContain('rejection')
  })

  it('returns a failed check, not an exception, for garbage', () => {
    const result = verifyTimestampResponse(Uint8Array.of(1, 2, 3), { sha256Hex: HASH })
    expect(result.ok).toBe(false)
    expect(result.checks[0].detail).toContain('Could not parse')
  })
})
