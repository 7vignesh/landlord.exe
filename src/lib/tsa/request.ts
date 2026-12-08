import { bytesToBase64, bytesToHex, hexToBytes } from '../bytes'
import { encode } from './der'

/** id-sha256, 2.16.840.1.101.3.4.2.1 */
export const OID_SHA256 = '2.16.840.1.101.3.4.2.1'

export const TIMESTAMP_QUERY_CONTENT_TYPE = 'application/timestamp-query'
export const TIMESTAMP_REPLY_CONTENT_TYPE = 'application/timestamp-reply'

export interface TimeStampRequest {
  /** DER-encoded TimeStampReq, ready to POST as `application/timestamp-query`. */
  der: Uint8Array
  derBase64: string
  /** The nonce the TSA must echo back, lowercase hex of the unsigned integer. */
  nonceHex: string
}

/** 8 random bytes. Kept separate so `buildTimeStampReq` stays deterministic and testable. */
export function randomNonce(length = 8): Uint8Array {
  const nonce = new Uint8Array(length)
  crypto.getRandomValues(nonce)
  nonce[0] |= 0x01 // never all zero
  return nonce
}

/**
 * RFC 3161 TimeStampReq:
 *   SEQUENCE { version INTEGER 1, messageImprint { sha256 AlgorithmIdentifier, hash OCTET STRING },
 *              nonce INTEGER, certReq BOOLEAN }
 * `sha256Hex` is the SHA-256 of the evidence file. The file itself is never sent to the TSA.
 */
export function buildTimeStampReq(
  sha256Hex: string,
  nonce: Uint8Array,
  options: { certReq?: boolean } = {},
): TimeStampRequest {
  if (!/^[0-9a-f]{64}$/.test(sha256Hex)) throw new Error('sha256Hex must be 64 lowercase hex characters')
  if (nonce.length < 1 || nonce.length > 16) throw new Error('nonce must be 1 to 16 bytes')
  const der = encode.sequence(
    encode.integer(1),
    encode.sequence(
      encode.sequence(encode.oid(OID_SHA256), encode.null()),
      encode.octetString(hexToBytes(sha256Hex)),
    ),
    encode.integerFromBytes(nonce),
    encode.boolean(options.certReq ?? true),
  )
  return { der, derBase64: bytesToBase64(der), nonceHex: bytesToHex(trimLeadingZeros(nonce)) }
}

export function trimLeadingZeros(bytes: Uint8Array): Uint8Array {
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) start++
  return bytes.slice(start)
}
