import { base64ToBytes, bytesToHex } from '../bytes'
import { TAG, DerError, decodeOid, expectTag, readChildren, readTlv } from './der'
import { OID_SHA256, trimLeadingZeros } from './request'

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2'
const OID_TST_INFO = '1.2.840.113549.1.9.16.1.4'

const STATUS_TEXT: Record<number, string> = {
  0: 'granted',
  1: 'grantedWithMods',
  2: 'rejection',
  3: 'waiting',
  4: 'revocationWarning',
  5: 'revocationNotification',
}

export interface TimestampToken {
  /** UTC instant the TSA reports, ISO-8601 with a Z suffix. */
  genTimeISO: string
  policyOid: string
  hashAlgorithmOid: string
  messageImprintHex: string
  serialNumberHex: string
  nonceHex?: string
}

export interface ParsedTimeStampResp {
  status: number
  statusText: string
  token?: TimestampToken
}

function readUnsignedHex(content: Uint8Array): string {
  return bytesToHex(trimLeadingZeros(content))
}

/** GeneralizedTime `YYYYMMDDHHMMSS[.f+]Z` to ISO-8601 UTC. */
export function generalizedTimeToIso(value: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\.\d+)?Z$/.exec(value)
  if (!m) throw new DerError(`Unsupported GeneralizedTime "${value}"`)
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7] ?? ''}Z`
}

function parseTstInfo(bytes: Uint8Array): TimestampToken {
  const children = readChildren(expectTag(readTlv(bytes), TAG.SEQUENCE, 'TSTInfo').value)
  // version, policy, messageImprint, serialNumber, genTime, [accuracy], [ordering], [nonce], ...
  expectTag(children[0], TAG.INTEGER, 'TSTInfo version')
  const policy = expectTag(children[1], TAG.OID, 'TSTInfo policy')
  const imprint = readChildren(expectTag(children[2], TAG.SEQUENCE, 'messageImprint').value)
  const algorithm = readChildren(expectTag(imprint[0], TAG.SEQUENCE, 'hash AlgorithmIdentifier').value)
  const hashOid = expectTag(algorithm[0], TAG.OID, 'hash algorithm OID')
  const hash = expectTag(imprint[1], TAG.OCTET_STRING, 'hashed message')
  const serial = expectTag(children[3], TAG.INTEGER, 'serialNumber')
  const genTime = expectTag(children[4], TAG.GENERALIZED_TIME, 'genTime')

  let nonceHex: string | undefined
  for (const extra of children.slice(5)) {
    if (extra.tag === TAG.INTEGER) {
      nonceHex = readUnsignedHex(extra.value)
      break
    }
  }
  return {
    genTimeISO: generalizedTimeToIso(new TextDecoder().decode(genTime.value)),
    policyOid: decodeOid(policy.value),
    hashAlgorithmOid: decodeOid(hashOid.value),
    messageImprintHex: bytesToHex(hash.value),
    serialNumberHex: readUnsignedHex(serial.value),
    nonceHex,
  }
}

/**
 * Parses an RFC 3161 TimeStampResp (the content of a `.tsr`) and extracts the TSTInfo.
 * It reads the structure only. It does NOT validate the CMS signature or the TSA certificate chain.
 */
export function parseTimeStampResp(bytes: Uint8Array): ParsedTimeStampResp {
  const resp = readChildren(expectTag(readTlv(bytes), TAG.SEQUENCE, 'TimeStampResp').value)
  const statusInfo = readChildren(expectTag(resp[0], TAG.SEQUENCE, 'PKIStatusInfo').value)
  const statusBytes = expectTag(statusInfo[0], TAG.INTEGER, 'PKIStatus').value
  const status = statusBytes.length === 1 ? statusBytes[0] : -1
  const statusText = STATUS_TEXT[status] ?? 'unknown'
  if (status !== 0 && status !== 1) return { status, statusText }

  const contentInfo = readChildren(expectTag(resp[1], TAG.SEQUENCE, 'timeStampToken').value)
  const contentType = decodeOid(expectTag(contentInfo[0], TAG.OID, 'ContentInfo type').value)
  if (contentType !== OID_SIGNED_DATA) throw new DerError(`Token is not CMS SignedData (${contentType})`)
  const signedData = readChildren(
    expectTag(readTlv(expectTag(contentInfo[1], TAG.CONTEXT_0, 'SignedData wrapper').value), TAG.SEQUENCE, 'SignedData').value,
  )
  // version, digestAlgorithms, encapContentInfo, ...
  const encap = readChildren(expectTag(signedData[2], TAG.SEQUENCE, 'EncapsulatedContentInfo').value)
  const encapType = decodeOid(expectTag(encap[0], TAG.OID, 'eContentType').value)
  if (encapType !== OID_TST_INFO) throw new DerError(`Token content is not TSTInfo (${encapType})`)
  const tstInfoOctets = expectTag(readTlv(expectTag(encap[1], TAG.CONTEXT_0, 'eContent wrapper').value), TAG.OCTET_STRING, 'eContent')
  return { status, statusText, token: parseTstInfo(tstInfoOctets.value) }
}

export interface VerificationCheck {
  name: 'status' | 'hash_algorithm' | 'message_imprint' | 'nonce' | 'gen_time'
  ok: boolean
  detail: string
}

export interface TimestampVerification {
  /** All structural checks passed. This does NOT mean the signature or certificate chain was validated. */
  ok: boolean
  checks: VerificationCheck[]
  genTimeISO?: string
  /** Always false: in-app verification checks the token's contents, not the TSA's signature. */
  signatureValidated: false
}

export const VERIFICATION_LIMITATION =
  'Token stored; the TSA signature and certificate chain were not validated in-app. Verify the .tsr with OpenSSL (openssl ts -verify) against the TSA’s CA.'

/**
 * Checks a `.tsr` against the file hash it was requested for (and the request nonce, when known).
 * Accepts the raw bytes or the base64 stored in PostgreSQL.
 */
export function verifyTimestampResponse(
  tsr: Uint8Array | string,
  expected: { sha256Hex: string; nonceHex?: string },
): TimestampVerification {
  const checks: VerificationCheck[] = []
  let parsed: ParsedTimeStampResp
  try {
    parsed = parseTimeStampResp(typeof tsr === 'string' ? base64ToBytes(tsr) : tsr)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unreadable'
    return { ok: false, signatureValidated: false, checks: [{ name: 'status', ok: false, detail: `Could not parse the timestamp response: ${detail}` }] }
  }

  const granted = parsed.status === 0 || parsed.status === 1
  checks.push({ name: 'status', ok: granted, detail: `TSA status: ${parsed.statusText}` })
  const token = parsed.token
  if (!granted || !token) return { ok: false, signatureValidated: false, checks }

  checks.push({
    name: 'hash_algorithm',
    ok: token.hashAlgorithmOid === OID_SHA256,
    detail: token.hashAlgorithmOid === OID_SHA256 ? 'SHA-256' : `Unexpected algorithm ${token.hashAlgorithmOid}`,
  })
  const imprintOk = token.messageImprintHex === expected.sha256Hex.toLowerCase()
  checks.push({
    name: 'message_imprint',
    ok: imprintOk,
    detail: imprintOk ? 'Token covers this file’s SHA-256' : 'Token covers a different hash than this file',
  })
  if (expected.nonceHex !== undefined) {
    const want = bytesToHex(trimLeadingZeros(Uint8Array.from(expected.nonceHex.match(/../g) ?? [], (h) => parseInt(h, 16))))
    const nonceOk = token.nonceHex === want
    checks.push({ name: 'nonce', ok: nonceOk, detail: nonceOk ? 'Nonce matches the request' : 'Nonce missing or different from the request' })
  }
  checks.push({ name: 'gen_time', ok: !Number.isNaN(Date.parse(token.genTimeISO)), detail: `TSA time ${token.genTimeISO}` })

  return { ok: checks.every((c) => c.ok), checks, genTimeISO: token.genTimeISO, signatureValidated: false }
}
