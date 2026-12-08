import { hexToBytes } from '../bytes'
import { encode } from './der'
import { OID_SHA256 } from './request'

/**
 * Builds a structurally valid RFC 3161 TimeStampResp for tests. SYNTHETIC: the CMS signature
 * is absent, so it only exercises parsing and the imprint/nonce checks, never trust.
 */
export function fakeTimeStampResponse(
  opts: { hash?: string; nonce?: Uint8Array; status?: number; genTime?: string; alg?: string } = {},
): Uint8Array {
  const hash = opts.hash ?? 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  const status = opts.status ?? 0
  const statusInfo = encode.sequence(encode.integer(status))
  if (status > 1) return encode.sequence(statusInfo)
  const tst = encode.sequence(
    encode.integer(1),
    encode.oid('1.2.3.4.1'),
    encode.sequence(encode.sequence(encode.oid(opts.alg ?? OID_SHA256), encode.null()), encode.octetString(hexToBytes(hash))),
    encode.integer(4242),
    encode.generalizedTime(opts.genTime ?? '20250901101530Z'),
    ...(opts.nonce ? [encode.integerFromBytes(opts.nonce)] : []),
  )
  const signedData = encode.sequence(
    encode.integer(3),
    encode.set(encode.sequence(encode.oid(OID_SHA256))),
    encode.sequence(encode.oid('1.2.840.113549.1.9.16.1.4'), encode.context0(encode.octetString(tst))),
  )
  return encode.sequence(statusInfo, encode.sequence(encode.oid('1.2.840.113549.1.7.2'), encode.context0(signedData)))
}
