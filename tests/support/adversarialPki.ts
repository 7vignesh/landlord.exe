/**
 * Builds throwaway PKIs with OpenSSL at test time and signs RFC 3161 tokens in-process, so the verifier can be checked
 * against certificate paths outside its supported profile. Nothing is committed and nothing touches a network.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'

export const OPENSSL = process.env.OPENSSL ?? (process.platform === 'win32' ? 'C:/msys64/ucrt64/bin/openssl.exe' : 'openssl')
export const opensslAvailable = (() => {
  try {
    return (process.platform !== 'win32' || existsSync(OPENSSL)) && spawnSync(OPENSSL, ['version']).status === 0
  } catch {
    return false
  }
})()

const ab = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer
const pemToDer = (pem: string) => new Uint8Array(Buffer.from(pem.replace(/-----[^-]+-----|\s+/g, ''), 'base64'))

const CNF = `[ca]
default_ca = CA_default
[CA_default]
dir = .
database = ./index.txt
new_certs_dir = ./newcerts
serial = ./serial
default_md = sha256
policy = policy_any
unique_subject = no
copy_extensions = none
[policy_any]
commonName = supplied
[req]
distinguished_name = dn
prompt = no
[dn]
CN = x
[root]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[inter]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[ca_pathlen0]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[ca_unknown_critical]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
1.3.6.1.4.1.55555.1 = critical,DER:05:00
[ca_name_constraints]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
nameConstraints = critical,permitted;DNS:example.com
[ca_malformed_nc]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
2.5.29.30 = critical,DER:04:01:00
[tsa]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,timeStamping
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
`

export class Pki {
  readonly dir = mkdtempSync(join(tmpdir(), 'cd-adv-pki-'))
  constructor() {
    writeFileSync(join(this.dir, 'ca.cnf'), CNF)
    writeFileSync(join(this.dir, 'index.txt'), '')
    writeFileSync(join(this.dir, 'serial'), '2000\n')
    mkdirSync(join(this.dir, 'newcerts'))
  }
  private ssl(args: string[]) {
    const r = spawnSync(OPENSSL, args, { cwd: this.dir, encoding: 'buffer' })
    if (r.status !== 0) throw new Error(`openssl ${args.join(' ')}: ${r.stderr.toString()}`)
    return r.stdout
  }
  /** Issues a certificate and returns its DER. `issuer` omitted = self-signed root. */
  issue(name: string, ext: string, opts: { issuer?: string; bits?: number; md?: string } = {}): Uint8Array {
    this.ssl(['genpkey', '-algorithm', 'RSA', '-pkeyopt', `rsa_keygen_bits:${opts.bits ?? 2048}`, '-out', `${name}.key`])
    this.ssl(['req', '-new', '-key', `${name}.key`, '-subj', `/CN=Adversarial ${name}`, '-out', `${name}.csr`, '-config', 'ca.cnf'])
    const args = ['ca', '-batch', '-config', 'ca.cnf', '-notext', '-in', `${name}.csr`, '-out', `${name}.crt`, '-extensions', ext, '-startdate', '20260101000000Z', '-enddate', '20360101000000Z', '-md', opts.md ?? 'sha256']
    if (opts.issuer) args.push('-keyfile', `${opts.issuer}.key`, '-cert', `${opts.issuer}.crt`)
    else args.push('-selfsign', '-keyfile', `${name}.key`)
    this.ssl(args)
    return pemToDer(readFileSync(join(this.dir, `${name}.crt`), 'utf8'))
  }
  pk8(name: string): Uint8Array {
    return new Uint8Array(this.ssl(['pkcs8', '-topk8', '-nocrypt', '-in', `${name}.key`, '-outform', 'DER']))
  }
  cleanup() {
    rmSync(this.dir, { recursive: true, force: true })
  }
}

const cert = (der: Uint8Array) => new pkijs.Certificate({ schema: asn1js.fromBER(ab(der)).result })

/** Signs a token over `data` with the given TSA key and certificate. `extraAttrValue` duplicates the contentType value. */
export async function signToken(args: { data: Uint8Array; tsaDer: Uint8Array; tsaPk8: Uint8Array; chain: Uint8Array[]; genTime: Date; duplicateAttributeValue?: boolean }) {
  const tsa = cert(args.tsaDer)
  const key = await crypto.subtle.importKey('pkcs8', ab(args.tsaPk8), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const imprint = new Uint8Array(await crypto.subtle.digest('SHA-256', ab(args.data)))
  const tst = new pkijs.TSTInfo({
    version: 1,
    policy: '1.2.3.4.1',
    messageImprint: new pkijs.MessageImprint({
      hashAlgorithm: new pkijs.AlgorithmIdentifier({ algorithmId: '2.16.840.1.101.3.4.2.1', algorithmParams: new asn1js.Null() }),
      hashedMessage: new asn1js.OctetString({ valueHex: ab(imprint) }),
    }),
    serialNumber: new asn1js.Integer({ value: 7 }),
    genTime: args.genTime,
  })
  const tstDer = tst.toSchema().toBER()
  const ctValues = [new asn1js.ObjectIdentifier({ value: '1.2.840.113549.1.9.16.1.4' })]
  if (args.duplicateAttributeValue) ctValues.push(new asn1js.ObjectIdentifier({ value: '1.2.840.113549.1.9.16.1.4' }))
  const attrs = [
    new pkijs.Attribute({ type: '1.2.840.113549.1.9.3', values: ctValues }),
    new pkijs.Attribute({ type: '1.2.840.113549.1.9.4', values: [new asn1js.OctetString({ valueHex: await crypto.subtle.digest('SHA-256', tstDer) })] }),
    new pkijs.Attribute({
      type: '1.2.840.113549.1.9.16.2.47',
      values: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.Sequence({ value: [new asn1js.OctetString({ valueHex: await crypto.subtle.digest('SHA-256', ab(args.tsaDer)) })] })] })] })],
    }),
  ]
  const signed = new pkijs.SignedData({
    version: 3,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: '1.2.840.113549.1.9.16.1.4', eContent: new asn1js.OctetString({ valueHex: tstDer }) }),
    signerInfos: [new pkijs.SignerInfo({ version: 1, sid: new pkijs.IssuerAndSerialNumber({ issuer: tsa.issuer, serialNumber: tsa.serialNumber }), signedAttrs: new pkijs.SignedAndUnsignedAttributes({ type: 0, attributes: attrs }) })],
    certificates: [tsa, ...args.chain.map(cert)],
  })
  await signed.sign(key, 0, 'SHA-256', tstDer)
  const resp = new pkijs.TimeStampResp({ status: new pkijs.PKIStatusInfo({ status: 0 }), timeStampToken: new pkijs.ContentInfo({ contentType: '1.2.840.113549.1.7.2', content: signed.toSchema(true) }) })
  return new Uint8Array(resp.toSchema().toBER())
}
