/**
 * A time-stamping authority for tests and for the sample bundles. It signs real RFC 3161 tokens with the
 * throwaway "ClearDeposit Demonstration" PKI from tests/fixtures/tsr (its private key is committed on purpose).
 * Tokens from it are accepted by the verifier only under a `demonstration` trust anchor and are reported as
 * such. Never import this from application code.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import type { TrustAnchor } from '../../src/lib/verify/tsr'

const dir = join(import.meta.dirname, '..', 'fixtures', 'tsr')
const OID_SHA256 = '2.16.840.1.101.3.4.2.1'
const OID_TST_INFO = '1.2.840.113549.1.9.16.1.4'
const OID_SIGNED_DATA = '1.2.840.113549.1.7.2'
const OID_ESS_V2 = '1.2.840.113549.1.9.16.2.47'

const pemToDer = (name: string): Uint8Array => new Uint8Array(Buffer.from(readFileSync(join(dir, name), 'utf8').replace(/-----[^-]+-----|\s+/g, ''), 'base64'))
const ab = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer
const cert = (der: Uint8Array) => new pkijs.Certificate({ schema: asn1js.fromBER(ab(der)).result })

export const DEMO_ANCHOR: TrustAnchor = { name: 'ClearDeposit Demonstration Authority', kind: 'demonstration', der: pemToDer('demo-root.crt') }

export interface StampOptions {
  genTime: Date
  /** Omit the intermediate certificate from the token. */
  omitIntermediate?: boolean
  serial?: number
}

let counter = 1

/** Creates a signer. Returns a function that stamps arbitrary bytes. */
export async function demoAuthority() {
  const tsaDer = pemToDer('demo-tsa.crt')
  const interDer = pemToDer('demo-inter.crt')
  const tsa = cert(tsaDer)
  const inter = cert(interDer)
  const key = await crypto.subtle.importKey('pkcs8', ab(new Uint8Array(readFileSync(join(dir, 'demo-tsa.pk8')))), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const tsaCertSha256 = new Uint8Array(await crypto.subtle.digest('SHA-256', ab(tsaDer)))

  return async function stamp(data: Uint8Array, options: StampOptions): Promise<Uint8Array> {
    const imprint = new Uint8Array(await crypto.subtle.digest('SHA-256', ab(data)))
    const tst = new pkijs.TSTInfo({
      version: 1,
      policy: '1.2.3.4.1',
      messageImprint: new pkijs.MessageImprint({
        hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: OID_SHA256, algorithmParams: new asn1js.Null() }),
        hashedMessage: new asn1js.OctetString({ valueHex: ab(imprint) }),
      }),
      serialNumber: new asn1js.Integer({ value: options.serial ?? counter++ }),
      genTime: options.genTime,
    })
    const tstDer = tst.toSchema().toBER()
    const tstDigest = await crypto.subtle.digest('SHA-256', tstDer)

    // contentType and messageDigest are required signed attributes; PKI.js does not add them itself.
    const contentTypeAttr = new pkijs.Attribute({ type: '1.2.840.113549.1.9.3', values: [new asn1js.ObjectIdentifier({ value: OID_TST_INFO })] })
    const digestAttr = new pkijs.Attribute({ type: '1.2.840.113549.1.9.4', values: [new asn1js.OctetString({ valueHex: tstDigest })] })
    // signingCertificateV2 { certs { ESSCertIDv2 { certHash } } } with the default SHA-256
    const essAttr = new pkijs.Attribute({
      type: OID_ESS_V2,
      values: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: ab(tsaCertSha256) })] })] })] })],
    })
    const signed = new pkijs.SignedData({
      version: 3,
      encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID_TST_INFO, eContent: new asn1js.OctetString({ valueHex: tstDer }) }),
      signerInfos: [
        new pkijs.SignerInfo({
          version: 1,
          sid: new pkijs.IssuerAndSerialNumber({ issuer: tsa.issuer, serialNumber: tsa.serialNumber }),
          signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes: [contentTypeAttr, digestAttr, essAttr] }),
        }),
      ],
      certificates: options.omitIntermediate ? [tsa] : [tsa, inter],
    })
    await signed.sign(key, 0, 'SHA-256', tstDer)
    const resp = new pkijs.TimeStampResp({
      status: new pkijs.PKIStatusInfo({ status: 0 }),
      timeStampToken: new pkijs.ContentInfo({ contentType: OID_SIGNED_DATA, content: signed.toSchema(true) }),
    })
    return new Uint8Array(resp.toSchema().toBER())
  }
}
