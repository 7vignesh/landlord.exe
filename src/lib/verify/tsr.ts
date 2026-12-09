/**
 * RFC 3161 time-stamp token verification.
 *
 * ASN.1, CMS and X.509 handling comes from PKI.js; this file adds the checks a time-stamp needs that a generic
 * CMS verifier does not do, and decides what counts as pass, fail or indeterminate:
 *
 *   pass           every check below succeeded
 *   fail           the token is wrong: bad signature, wrong imprint, wrong certificate purpose, not valid at genTime
 *   indeterminate  we cannot say: unreadable, no certificate, no path to a trust anchor
 *   unsupported    the token is built in a way this verifier does not accept (algorithm, key size, structure)
 *
 * Trust: only the anchors passed in are trusted. Certificates inside the token (or the archive) are used to
 * BUILD a path and are never trusted on their own. Revocation is not checked (no network, and OCSP/CRL data is
 * usually absent), and callers must say so. Certificates are checked as of the token's genTime, not today.
 *
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */
import * as asn1js from 'asn1js'
import * as pkijs from 'pkijs'
import { bytesToHex } from '../bytes'

export interface TrustAnchor {
  /** Shown in results. */
  name: string
  /**
   * production roots are real time-stamping authorities. demonstration roots belong to a throwaway authority
   * made for the sample bundles; a token under one passes but is never reported as independent time evidence.
   */
  kind?: 'production' | 'demonstration'
  /** The certificate, DER. */
  der: Uint8Array
}

export type TokenStatus = 'pass' | 'fail' | 'indeterminate' | 'unsupported'

export interface TokenResult {
  status: TokenStatus
  /** Stable machine-readable reason. */
  code: string
  message: string
  genTimeUtc?: string
  policyOid?: string
  serialHex?: string
  /** Common name of the signer certificate. */
  signer?: string
  /** Name of the trust anchor the path ended at. */
  anchor?: string
  anchorKind?: 'production' | 'demonstration'
  warnings: string[]
}

export const MAX_TOKEN_BYTES = 64 * 1024
const MAX_EMBEDDED_CERTS = 10
const MAX_PATH_LENGTH = 5

const OID = {
  signedData: '1.2.840.113549.1.7.2',
  tstInfo: '1.2.840.113549.1.9.16.1.4',
  contentType: '1.2.840.113549.1.9.3',
  sha256: '2.16.840.1.101.3.4.2.1',
  sha384: '2.16.840.1.101.3.4.2.2',
  sha512: '2.16.840.1.101.3.4.2.3',
  sha1: '1.3.14.3.2.26',
  essSigningCertV1: '1.2.840.113549.1.9.16.2.12',
  essSigningCertV2: '1.2.840.113549.1.9.16.2.47',
  extKeyUsage: '2.5.29.37',
  keyUsage: '2.5.29.15',
  basicConstraints: '2.5.29.19',
  subjectKeyId: '2.5.29.14',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  rsaEncryption: '1.2.840.113549.1.1.1',
  rsaPss: '1.2.840.113549.1.1.10',
  sha256WithRsa: '1.2.840.113549.1.1.11',
  sha384WithRsa: '1.2.840.113549.1.1.12',
  sha512WithRsa: '1.2.840.113549.1.1.13',
  ecdsaSha256: '1.2.840.10045.4.3.2',
  ecdsaSha384: '1.2.840.10045.4.3.3',
  ecdsaSha512: '1.2.840.10045.4.3.4',
  ecPublicKey: '1.2.840.10045.2.1',
  p256: '1.2.840.10045.3.1.7',
  p384: '1.3.132.0.34',
} as const

const DIGEST_OIDS = new Set<string>([OID.sha256, OID.sha384, OID.sha512])
const SIGNATURE_OIDS = new Set<string>([
  OID.rsaEncryption, OID.rsaPss, OID.sha256WithRsa, OID.sha384WithRsa, OID.sha512WithRsa,
  OID.ecdsaSha256, OID.ecdsaSha384, OID.ecdsaSha512,
])
const DIGEST_NAMES: Record<string, string> = { [OID.sha256]: 'SHA-256', [OID.sha384]: 'SHA-384', [OID.sha512]: 'SHA-512' }

function result(status: TokenStatus, code: string, message: string, extra: Partial<TokenResult> = {}): TokenResult {
  return { status, code, message, warnings: [], ...extra }
}

const toBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer

async function digest(name: string, bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(name, toBuffer(bytes)))
}

function parseCertificate(der: Uint8Array): pkijs.Certificate {
  const parsed = asn1js.fromBER(toBuffer(der))
  if (parsed.offset === -1) throw new Error('unreadable certificate')
  return new pkijs.Certificate({ schema: parsed.result })
}

function commonName(cert: pkijs.Certificate): string | undefined {
  return cert.subject.typesAndValues.find((t) => t.type === '2.5.4.3')?.value.valueBlock.value
}

function extension(cert: pkijs.Certificate, oid: string) {
  return cert.extensions?.find((e) => e.extnID === oid)
}

export interface ProfileCheck {
  ok: boolean
  code: string
  message: string
}

/**
 * What RFC 3161 section 2.3 asks of the certificate that signs time-stamps: its extended key usage is
 * critical and names time stamping only; it is not a CA; its key may be used for signatures.
 */
export function checkTsaSignerProfile(cert: pkijs.Certificate): ProfileCheck {
  const eku = extension(cert, OID.extKeyUsage)
  if (!eku) return { ok: false, code: 'eku_missing', message: 'The signing certificate has no extended key usage, so it is not a time-stamping certificate.' }
  const usages = (eku.parsedValue as pkijs.ExtKeyUsage | undefined)?.keyPurposes ?? []
  if (!usages.includes(OID.timeStamping)) return { ok: false, code: 'eku_not_timestamping', message: 'The signing certificate is not allowed to sign time-stamps.' }
  if (usages.length !== 1) return { ok: false, code: 'eku_not_exclusive', message: 'A time-stamping certificate must be valid for time stamping only.' }
  if (!eku.critical) return { ok: false, code: 'eku_not_critical', message: 'The time-stamping key usage must be marked critical.' }

  const bc = extension(cert, OID.basicConstraints)?.parsedValue as pkijs.BasicConstraints | undefined
  if (bc?.cA) return { ok: false, code: 'signer_is_ca', message: 'The signing certificate is a certificate authority.' }

  const ku = extension(cert, OID.keyUsage)?.parsedValue as { valueBlock: { valueHexView: Uint8Array } } | undefined
  if (ku) {
    const bits = ku.valueBlock.valueHexView[0] ?? 0
    // bit 0 digitalSignature (0x80) or bit 1 contentCommitment/nonRepudiation (0x40)
    if ((bits & 0xc0) === 0) return { ok: false, code: 'key_usage', message: 'The signing certificate may not be used for signatures.' }
  }
  return { ok: true, code: 'ok', message: 'ok' }
}

function keyStrength(cert: pkijs.Certificate): ProfileCheck {
  const spki = cert.subjectPublicKeyInfo
  const alg = spki.algorithm.algorithmId
  if (alg === OID.rsaEncryption || alg === OID.rsaPss) {
    const key = spki.parsedKey as pkijs.RSAPublicKey | undefined
    const modulus = key?.modulus.valueBlock.valueHexView
    if (!modulus) return { ok: false, code: 'unsupported_key', message: 'Could not read the RSA key.' }
    let start = 0
    while (start < modulus.length - 1 && modulus[start] === 0) start++
    const bits = (modulus.length - start) * 8
    return bits >= 2048 ? { ok: true, code: 'ok', message: 'ok' } : { ok: false, code: 'weak_key', message: `The RSA key is ${bits} bits; at least 2048 are required.` }
  }
  if (alg === OID.ecPublicKey) {
    const curve = (spki.algorithm.algorithmParams as asn1js.ObjectIdentifier | undefined)?.valueBlock.toString()
    return curve === OID.p256 || curve === OID.p384
      ? { ok: true, code: 'ok', message: 'ok' }
      : { ok: false, code: 'unsupported_curve', message: 'Only the P-256 and P-384 curves are supported.' }
  }
  return { ok: false, code: 'unsupported_key', message: `Unsupported key type ${alg}.` }
}

function validAt(cert: pkijs.Certificate, at: Date): boolean {
  return cert.notBefore.value.getTime() <= at.getTime() && at.getTime() <= cert.notAfter.value.getTime()
}

/*
 * The supported TSA profile (docs/trust-list.md, "Supported profile"):
 *  - path: signer, at most 3 intermediates, root; every issuer is a CA with keyCertSign; pathLenConstraint honoured;
 *  - keys: RSA >= 2048 or EC P-256/P-384, for every certificate in the path, not only the signer;
 *  - certificate signatures: SHA-256/384/512 with RSA (PKCS#1 v1.5 or PSS) or ECDSA; never SHA-1 or MD5;
 *  - critical extensions: only basicConstraints, keyUsage and extendedKeyUsage. Anything else critical (including
 *    name constraints and policy constraints, which this verifier does not evaluate) is refused as unsupported;
 *  - RSA-PSS: explicit SHA-2 hash, MGF1 with the same hash, salt at least the hash length, trailer field 1;
 *  - signed attributes: each type once, each with exactly one value.
 */
const SUPPORTED_CRITICAL = new Set<string>([OID.basicConstraints, OID.keyUsage, OID.extKeyUsage])
const CERT_SIGNATURE_OIDS = new Set<string>([OID.rsaPss, OID.sha256WithRsa, OID.sha384WithRsa, OID.sha512WithRsa, OID.ecdsaSha256, OID.ecdsaSha384, OID.ecdsaSha512])
const MGF1 = '1.2.840.113549.1.1.8'
const HASH_BYTES: Record<string, number> = { [OID.sha256]: 32, [OID.sha384]: 48, [OID.sha512]: 64 }
type Problem = { status: TokenStatus; code: string; message: string }

/** Returns a problem for unsupported or invalid RSA-PSS parameters, or undefined (also for non-PSS algorithms). */
export function checkPssParams(alg: pkijs.AlgorithmIdentifier): Problem | undefined {
  if (alg.algorithmId !== OID.rsaPss) return undefined
  const bad = (message: string): Problem => ({ status: 'unsupported', code: 'unsupported_pss_parameters', message })
  if (!alg.algorithmParams || !(alg.algorithmParams instanceof asn1js.Sequence)) return bad('RSA-PSS parameters are missing; the SHA-1 defaults are not accepted.')
  let p: pkijs.RSASSAPSSParams
  try {
    p = new pkijs.RSASSAPSSParams({ schema: alg.algorithmParams })
  } catch {
    return bad('The RSA-PSS parameters are unreadable.')
  }
  const hash = p.hashAlgorithm.algorithmId
  if (!DIGEST_OIDS.has(hash)) return bad('RSA-PSS must use SHA-256, SHA-384 or SHA-512.')
  if (p.maskGenAlgorithm.algorithmId !== MGF1) return bad('RSA-PSS must use MGF1.')
  let mgfHash: string | undefined
  try {
    mgfHash = new pkijs.AlgorithmIdentifier({ schema: p.maskGenAlgorithm.algorithmParams }).algorithmId
  } catch {
    mgfHash = undefined
  }
  if (mgfHash !== hash) return bad('RSA-PSS must use MGF1 with the same hash as the signature.')
  if (p.trailerField !== 1) return bad('RSA-PSS trailer field must be 1.')
  if (p.saltLength < HASH_BYTES[hash]) return bad('RSA-PSS salt is shorter than the hash.')
  return undefined
}

/** Each signed attribute type at most once, with exactly one value. */
export function checkSignedAttributes(attrs: readonly pkijs.Attribute[]): { code: string; message: string } | undefined {
  const seen = new Set<string>()
  for (const a of attrs) {
    if (seen.has(a.type)) return { code: 'duplicate_signed_attribute', message: 'A signed attribute appears more than once.' }
    seen.add(a.type)
    if (a.values.length !== 1) return { code: 'multi_valued_signed_attribute', message: 'A signed attribute has more than one value.' }
  }
  return undefined
}

/** Enforces the supported profile over a path [signer, ...issuers, root] that PKI.js built. */
export function checkPathProfile(path: readonly pkijs.Certificate[], genTime: Date): Problem | undefined {
  for (const [i, cert] of path.entries()) {
    if (!validAt(cert, genTime)) return { status: 'fail', code: 'certificate_not_valid_at_gen_time', message: 'A certificate in the path was not valid at the time the token reports.' }
    const unknownCritical = (cert.extensions ?? []).find((e) => e.critical && !SUPPORTED_CRITICAL.has(e.extnID))
    if (unknownCritical) return { status: 'unsupported', code: 'unsupported_critical_extension', message: `A certificate in the path has a critical extension (${unknownCritical.extnID}) this verifier does not evaluate.` }
    const isRoot = i === path.length - 1
    if (!isRoot) {
      if (!CERT_SIGNATURE_OIDS.has(cert.signatureAlgorithm.algorithmId)) return { status: 'unsupported', code: 'weak_certificate_signature', message: 'A certificate in the path is signed with an algorithm this verifier does not accept (for example SHA-1).' }
      const pss = checkPssParams(cert.signatureAlgorithm)
      if (pss) return pss
    }
    if (i === 0) continue
    const bc = extension(cert, OID.basicConstraints)?.parsedValue as pkijs.BasicConstraints | undefined
    if (!bc?.cA) return { status: 'indeterminate', code: 'untrusted_chain', message: 'An issuing certificate in the path is not a certificate authority.' }
    // Number of CA certificates between this one and the signer.
    const below = i - 1
    const pathLen = (bc as unknown as { pathLenConstraint?: number | asn1js.Integer }).pathLenConstraint
    const limit = typeof pathLen === 'number' ? pathLen : pathLen instanceof asn1js.Integer ? pathLen.valueBlock.valueDec : undefined
    if (limit !== undefined && below > limit) return { status: 'fail', code: 'path_length_exceeded', message: 'A certificate authority in the path issued more levels of authorities than it is allowed to.' }
    const ku = extension(cert, OID.keyUsage)?.parsedValue as { valueBlock: { valueHexView: Uint8Array } } | undefined
    if (ku && ((ku.valueBlock.valueHexView[0] ?? 0) & 0x04) === 0) return { status: 'fail', code: 'issuer_key_usage', message: 'An issuing certificate is not allowed to sign certificates.' }
    const strength = keyStrength(cert)
    if (!strength.ok) return { status: 'unsupported', code: strength.code, message: `An issuing certificate: ${strength.message}` }
  }
  return undefined
}

function matchesSigner(cert: pkijs.Certificate, sid: unknown): boolean {
  if (sid instanceof pkijs.IssuerAndSerialNumber) {
    return cert.issuer.isEqual(sid.issuer) && cert.serialNumber.isEqual(sid.serialNumber)
  }
  const ski = extension(cert, OID.subjectKeyId)?.parsedValue as asn1js.OctetString | undefined
  const want = (sid as asn1js.OctetString | undefined)?.valueBlock?.valueHexView
  if (!ski || !want) return false
  return bytesToHex(ski.valueBlock.valueHexView) === bytesToHex(want)
}

/** The first certificate hash in the ESS signing-certificate attribute, with its algorithm OID. */
function essCertHash(attr: pkijs.Attribute): { alg: string; hash: Uint8Array } | undefined {
  const value = attr.values[0] as asn1js.Sequence | undefined
  const certs = (value?.valueBlock.value[0] as asn1js.Sequence | undefined)?.valueBlock.value[0] as asn1js.Sequence | undefined
  const id = certs?.valueBlock.value as asn1js.BaseBlock[] | undefined
  if (!id?.length) return undefined
  let alg: string = attr.type === OID.essSigningCertV1 ? OID.sha1 : OID.sha256
  let i = 0
  if (id[0] instanceof asn1js.Sequence && attr.type === OID.essSigningCertV2) {
    alg = ((id[0].valueBlock.value[0] as asn1js.ObjectIdentifier).valueBlock.toString())
    i = 1
  }
  const hash = id[i] as asn1js.OctetString | undefined
  return hash instanceof asn1js.OctetString ? { alg, hash: hash.valueBlock.valueHexView } : undefined
}

/**
 * Verifies one `.tsr` (a DER TimeStampResp) against the data it should cover (a file or the manifest bytes).
 * The hash is computed here from `data`; a caller-supplied digest is never trusted.
 */
export async function verifyTimestampToken(
  tsr: Uint8Array,
  data: Uint8Array,
  anchors: readonly TrustAnchor[],
  options: { referenceTimeUtc?: string } = {},
): Promise<TokenResult> {
  if (tsr.length === 0 || tsr.length > MAX_TOKEN_BYTES) return result('indeterminate', 'unparseable_token', 'The timestamp token is empty or too large.')
  try {
    return await verify(tsr, data, bytesToHex(await digest('SHA-256', data)), anchors, options)
  } catch (error) {
    // Anything unexpected is "cannot tell", never a pass.
    return result('indeterminate', 'unparseable_token', `The timestamp token could not be read (${error instanceof Error ? error.message : 'unknown error'}).`)
  }
}

async function verify(
  tsr: Uint8Array,
  data: Uint8Array,
  expectedHex: string,
  anchors: readonly TrustAnchor[],
  options: { referenceTimeUtc?: string },
): Promise<TokenResult> {
  const parsed = asn1js.fromBER(toBuffer(tsr))
  if (parsed.offset === -1 || parsed.offset !== tsr.length) return result('indeterminate', 'unparseable_token', 'The timestamp token is not valid DER.')
  const resp = new pkijs.TimeStampResp({ schema: parsed.result })

  const pkiStatus = resp.status.status as number
  if (pkiStatus !== 0 && pkiStatus !== 1) return result('fail', 'not_granted', 'The time authority did not grant this timestamp.')
  const content = resp.timeStampToken
  if (!content || content.contentType !== OID.signedData) return result('fail', 'no_token', 'The response contains no timestamp token.')
  const signed = new pkijs.SignedData({ schema: content.content })
  if (signed.signerInfos.length !== 1) return result('unsupported', 'unsupported_signers', 'Exactly one signer is expected on a timestamp token.')
  if (signed.encapContentInfo.eContentType !== OID.tstInfo || !signed.encapContentInfo.eContent) {
    return result('fail', 'not_tstinfo', 'The token does not carry time-stamp information.')
  }
  const eContent = signed.encapContentInfo.eContent
  // CMS allows the content as one OCTET STRING or as a constructed one split into segments (BER). Join them.
  let eBytes: Uint8Array
  if (eContent.idBlock.isConstructed) {
    const parts = (eContent.valueBlock as unknown as { value: asn1js.BaseBlock[] }).value
    if (!parts.every((p) => p instanceof asn1js.OctetString && !p.idBlock.isConstructed)) {
      return result('unsupported', 'unsupported_encoding', 'The token content is nested in an unsupported way.')
    }
    const chunks = parts.map((p) => (p as asn1js.OctetString).valueBlock.valueHexView)
    eBytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
    let at = 0
    for (const c of chunks) {
      eBytes.set(c, at)
      at += c.length
    }
  } else eBytes = eContent.valueBlock.valueHexView

  // --- TSTInfo: what the token says ---------------------------------------------------------------
  const tstParsed = asn1js.fromBER(toBuffer(eBytes))
  if (tstParsed.offset === -1) return result('indeterminate', 'unparseable_token', 'The time-stamp information is unreadable.')
  const info = new pkijs.TSTInfo({ schema: tstParsed.result })
  if (info.version !== 1) return result('unsupported', 'unsupported_version', `Unsupported time-stamp version ${info.version}.`)
  const base = {
    genTimeUtc: info.genTime.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    policyOid: info.policy,
    serialHex: bytesToHex(info.serialNumber.valueBlock.valueHexView).replace(/^(00)+(?=.)/, ''),
    warnings: [] as string[],
  }
  const genTime = info.genTime
  if (info.messageImprint.hashAlgorithm.algorithmId !== OID.sha256) {
    return result('fail', 'imprint_algorithm', 'The token covers a hash that is not SHA-256.', base)
  }
  if (bytesToHex(info.messageImprint.hashedMessage.valueBlock.valueHexView) !== expectedHex) {
    return result('fail', 'imprint_mismatch', 'The token covers a different hash than the one it should.', base)
  }
  if (options.referenceTimeUtc && genTime.getTime() > Date.parse(options.referenceTimeUtc) + 5 * 60_000) {
    base.warnings.push('The token reports a time after the time this check ran. Check this device\'s clock.')
  }

  // --- Algorithms we are willing to rely on --------------------------------------------------------
  const signerInfo = signed.signerInfos[0]
  if (!DIGEST_OIDS.has(signerInfo.digestAlgorithm.algorithmId) || !SIGNATURE_OIDS.has(signerInfo.signatureAlgorithm.algorithmId)) {
    return result('unsupported', 'unsupported_algorithm', 'The token is signed with an algorithm this verifier does not accept (for example SHA-1).', base)
  }

  // --- Signer certificate --------------------------------------------------------------------------
  const embedded = signed.certificates?.filter((c): c is pkijs.Certificate => c instanceof pkijs.Certificate) ?? []
  if (embedded.length > MAX_EMBEDDED_CERTS) return result('unsupported', 'too_many_certificates', 'The token carries too many certificates.', base)
  const anchorCerts = anchors.map((a) => ({ anchor: a, cert: parseCertificate(a.der) }))
  const signerCert =
    embedded.find((c) => matchesSigner(c, signerInfo.sid)) ?? anchorCerts.find((a) => matchesSigner(a.cert, signerInfo.sid))?.cert
  if (!signerCert) return result('indeterminate', 'signer_certificate_missing', 'The token does not include the certificate that signed it.', base)
  const signerName = commonName(signerCert)
  const withSigner = { ...base, signer: signerName }

  if (!validAt(signerCert, genTime)) {
    return result('fail', 'certificate_not_valid_at_gen_time', 'The signing certificate was not valid at the time the token reports.', withSigner)
  }
  const profile = checkTsaSignerProfile(signerCert)
  if (!profile.ok) return result('fail', profile.code, profile.message, withSigner)
  const strength = keyStrength(signerCert)
  if (!strength.ok) return result('unsupported', strength.code, strength.message, withSigner)

  // --- Signed attributes and signature ---------------------------------------------------------------
  const attrs = signerInfo.signedAttrs?.attributes ?? []
  const attrProblem = checkSignedAttributes(attrs)
  if (attrProblem) return result('fail', attrProblem.code, attrProblem.message, withSigner)
  const pss = checkPssParams(signerInfo.signatureAlgorithm)
  if (pss) return result('unsupported', pss.code, pss.message, withSigner)
  const ct = attrs.find((a) => a.type === OID.contentType)?.values[0] as asn1js.ObjectIdentifier | undefined
  if (ct?.valueBlock.toString() !== OID.tstInfo) return result('fail', 'content_type_attribute', 'The signed content type is not time-stamp information.', withSigner)

  const ess = attrs.find((a) => a.type === OID.essSigningCertV2 || a.type === OID.essSigningCertV1)
  if (!ess) return result('fail', 'signing_certificate_attribute_missing', 'The token does not say which certificate signed it.', withSigner)
  const essHash = essCertHash(ess)
  const essDigest = essHash && (DIGEST_NAMES[essHash.alg] ?? (essHash.alg === OID.sha1 ? 'SHA-1' : undefined))
  if (!essHash || !essDigest) return result('unsupported', 'unsupported_algorithm', 'The signing-certificate reference uses an unsupported hash.', withSigner)
  const certDigest = await digest(essDigest, new Uint8Array(signerCert.toSchema().toBER()))
  if (bytesToHex(certDigest) !== bytesToHex(essHash.hash)) {
    return result('fail', 'signing_certificate_mismatch', 'The certificate does not match the one the token names.', withSigner)
  }

  // PKI.js reports a failed check by throwing SignedDataVerifyError (bad signature, message digest mismatch).
  try {
    const check = (await signed.verify({ signer: 0, data: toBuffer(data), checkChain: false, extendedMode: true })) as { signatureVerified?: boolean | null }
    if (check.signatureVerified !== true) return result('fail', 'signature_invalid', 'The token signature does not verify.', withSigner)
  } catch (error) {
    if (error instanceof pkijs.SignedDataVerifyError) return result('fail', 'signature_invalid', `The token signature does not verify (${error.message}).`, withSigner)
    throw error
  }

  // --- Path to a trust anchor ------------------------------------------------------------------------
  if (anchorCerts.length === 0) return result('indeterminate', 'no_trust_anchors', 'No trusted time-stamping roots are configured.', withSigner)
  const engine = new pkijs.CertificateChainValidationEngine({
    trustedCerts: anchorCerts.map((a) => a.cert),
    certs: embedded.filter((c) => c !== signerCert).concat(signerCert),
    checkDate: genTime,
  })
  const chain = await engine.verify()
  if (!chain.result || !chain.certificatePath || chain.certificatePath.length === 0) {
    return result('indeterminate', 'untrusted_chain', 'The signing certificate does not lead to a trusted time-stamping root.', withSigner)
  }
  const path = chain.certificatePath as pkijs.Certificate[]
  if (path.length > MAX_PATH_LENGTH) return result('unsupported', 'path_too_long', 'The certificate path is too long.', withSigner)

  // PKI.js built a path; the supported profile is enforced here, so it does not depend on the library's defaults.
  const pathProblem = checkPathProfile(path, genTime)
  if (pathProblem) return result(pathProblem.status, pathProblem.code, pathProblem.message, withSigner)
  const rootDer = bytesToHex(new Uint8Array(path[path.length - 1].toSchema().toBER()))
  const anchor = anchorCerts.find((a) => bytesToHex(a.anchor.der) === rootDer)
  if (!anchor) return result('indeterminate', 'untrusted_chain', 'The path does not end at a trusted root.', withSigner)

  return result('pass', 'ok', 'The token is valid: its signature checks, it covers this hash, and its certificate leads to a trusted root.', {
    ...withSigner,
    anchor: anchor.anchor.name,
    anchorKind: anchor.anchor.kind ?? 'production',
  })
}
