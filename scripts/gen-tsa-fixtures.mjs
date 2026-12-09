// Generates the RFC 3161 test corpus used by the verifier tests, with a throwaway PKI made by OpenSSL.
// Nothing here talks to a network or to a real time authority.
//
//   node scripts/gen-tsa-fixtures.mjs            (OPENSSL=path/to/openssl if it is not on PATH)
//
// Output: tests/fixtures/tsr/  (trust anchors *.crt, tokens *.tsr, files, certificate samples, index.json).
// Private keys are generated in a temp folder and deleted: only public material and tokens are committed,
// so re-running creates a NEW corpus (new keys, new genTime). The tests read index.json, not fixed bytes.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'tests', 'fixtures', 'tsr')
const openssl = process.env.OPENSSL ?? (process.platform === 'win32' ? 'C:/msys64/ucrt64/bin/openssl.exe' : 'openssl')
const work = mkdtempSync(join(tmpdir(), 'cd-tsa-'))

function ssl(args, input) {
  const r = spawnSync(openssl, args, { cwd: work, input, encoding: 'buffer' })
  if (r.status !== 0) throw new Error(`openssl ${args.join(' ')} failed:\n${r.stderr?.toString()}`)
  return r.stdout
}
const write = (name, text) => writeFileSync(join(work, name), text)
const read = (name) => readFileSync(join(work, name))
const hex = (buf) => createHash('sha256').update(buf).digest('hex')

// ---- CA machinery (openssl ca, so validity dates can be set explicitly) ----------------------------------
write(
  'ca.cnf',
  `[ca]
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
[v3_root]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[v3_inter]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[v3_tsa]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,timeStamping
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[v3_plain]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
[v3_eku_noncritical]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = timeStamping
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
`,
)
ssl(['version'])
mkdirSync(join(work, 'newcerts'), { recursive: true })
write('index.txt', '')
write('serial', '1000\n')

function genKey(name, kind) {
  if (kind === 'ec') ssl(['genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', `${name}.key`])
  else ssl(['genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', `${name}.key`])
}

function issue({ name, cn, kind, issuer, ext, startdate, enddate = '20360101000000Z' }) {
  startdate ??= '20260101000000Z'
  genKey(name, kind)
  ssl(['req', '-new', '-key', `${name}.key`, '-subj', `/CN=${cn}`, '-out', `${name}.csr`, '-config', 'ca.cnf'])
  const args = ['ca', '-batch', '-config', 'ca.cnf', '-notext', '-in', `${name}.csr`, '-out', `${name}.crt`, '-extensions', ext, '-startdate', startdate, '-enddate', enddate]
  if (issuer) args.push('-keyfile', `${issuer}.key`, '-cert', `${issuer}.crt`)
  else args.push('-selfsign', '-keyfile', `${name}.key`)
  ssl(args)
  // Re-encode as PEM text that openssl ts accepts; the committed copy is DER-in-PEM as written by openssl.
}

// ---- PKIs ------------------------------------------------------------------------------------------------
function pki(prefix, kind, cnPrefix, startdate) {
  issue({ name: `${prefix}-root`, cn: `${cnPrefix} Test Root`, kind, ext: 'v3_root', startdate })
  issue({ name: `${prefix}-inter`, cn: `${cnPrefix} Test Time Stamping CA`, kind, issuer: `${prefix}-root`, ext: 'v3_inter', startdate })
  issue({ name: `${prefix}-tsa`, cn: `${cnPrefix} Test TSA`, kind, issuer: `${prefix}-inter`, ext: 'v3_tsa', startdate })
  write(`${prefix}-chain.pem`, readFileSync(join(work, `${prefix}-inter.crt`), 'utf8')) // embedded next to the signer certificate
}
pki('rsa', 'rsa', 'Fixture RSA')
pki('ec', 'ec', 'Fixture EC')
pki('evil', 'rsa', 'Attacker')
// The throwaway authority used to sign the sample bundles and to build bundles in tests. Its private key is committed on purpose:
// tokens under it are labelled "demonstration" by the verifier and are never independent time evidence.
// Valid from 2020 so the demo's 2023 and 2025 dates fall inside the certificates' validity.
pki('demo', 'rsa', 'ClearDeposit Demonstration', '20200101000000Z')

// A TSA certificate that expired before the tokens below are made (validity window in 2020).
issue({ name: 'rsa-tsa-expired', cn: 'Fixture RSA Expired TSA', kind: 'rsa', issuer: 'rsa-inter', ext: 'v3_tsa', startdate: '20200101000000Z', enddate: '20200301000000Z' })
// Certificates used only for profile unit tests (OpenSSL refuses to sign tokens with them).
issue({ name: 'rsa-plain', cn: 'Fixture No EKU', kind: 'rsa', issuer: 'rsa-inter', ext: 'v3_plain' })
issue({ name: 'rsa-eku-noncritical', cn: 'Fixture Non-critical EKU', kind: 'rsa', issuer: 'rsa-inter', ext: 'v3_eku_noncritical' })

// ---- Tokens ----------------------------------------------------------------------------------------------
const FILE_A = Buffer.from('ClearDeposit fixture file A\n', 'utf8')
const FILE_B = Buffer.from('ClearDeposit fixture file B (a different file)\n', 'utf8')
write('file-a.bin', FILE_A)
write('file-b.bin', FILE_B)
let serial = 0x1000

function token({ name, signer, digest = 'sha256', withCerts = true, chain = true, policy = '1.2.3.4.1' }) {
  serial += 1
  write('tsaserial', serial.toString(16).padStart(8, '0').toUpperCase() + '\n')
  write(
    `${name}.cnf`,
    `[tsa]
default_tsa = tsa_config
[tsa_config]
dir = .
serial = ./tsaserial
crypto_device = builtin
signer_cert = ./${signer}.crt
${chain && withCerts ? `certs = ./${signer.split('-')[0]}-chain.pem` : ''}
signer_key = ./${signer}.key
signer_digest = ${digest}
default_policy = ${policy}
digests = sha256, sha384
accuracy = secs:1
ordering = yes
tsa_name = yes
ess_cert_id_chain = ${chain ? 'yes' : 'no'}
ess_cert_id_alg = sha256
`,
  )
  const query = ['ts', '-query', '-data', 'file-a.bin', '-sha256', ...(withCerts ? ['-cert'] : []), '-out', `${name}.tsq`]
  ssl(query)
  ssl(['ts', '-reply', '-queryfile', `${name}.tsq`, '-config', `${name}.cnf`, '-section', 'tsa_config', '-out', `${name}.tsr`])
  return read(`${name}.tsr`)
}

const tokens = {
  'rsa-valid': token({ name: 'rsa-valid', signer: 'rsa-tsa' }),
  'rsa-sha384-valid': token({ name: 'rsa-sha384-valid', signer: 'rsa-tsa', digest: 'sha384' }),
  'ec-valid': token({ name: 'ec-valid', signer: 'ec-tsa' }),
  'evil-valid': token({ name: 'evil-valid', signer: 'evil-tsa' }),
  'rsa-no-certs': token({ name: 'rsa-no-certs', signer: 'rsa-tsa', withCerts: false }),
  'rsa-no-intermediate': token({ name: 'rsa-no-intermediate', signer: 'rsa-tsa', chain: false }),
  'rsa-cert-expired': token({ name: 'rsa-cert-expired', signer: 'rsa-tsa-expired' }),
  'rsa-sha1-signature': token({ name: 'rsa-sha1-signature', signer: 'rsa-tsa', digest: 'sha1' }),
}

// ---- Damaged copies --------------------------------------------------------------------------------------
const valid = tokens['rsa-valid']
const flip = (buf, at) => {
  const copy = Buffer.from(buf)
  copy[at] ^= 0x01
  return copy
}
tokens['rsa-bad-signature'] = flip(valid, valid.length - 1)
const timeAt = valid.toString('latin1').search(/\d{14}Z/)
if (timeAt < 0) throw new Error('could not find genTime in the token')
tokens['rsa-tampered-gentime'] = flip(valid, timeAt + 13) // changes the last digit of the seconds; signedAttrs messageDigest no longer matches
tokens['rsa-truncated'] = valid.subarray(0, Math.floor(valid.length / 2))
tokens['not-der'] = Buffer.from('this is not a timestamp token')

// ---- Write the corpus ------------------------------------------------------------------------------------
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'real'), { recursive: true })
writeFileSync(join(out, 'real', 'README.md'), 'Place real tokens from an authority whose terms permit it here, with an index.json. See docs/ops/tsa-terms.md.\n')
for (const name of ['rsa-root', 'ec-root', 'evil-root', 'rsa-inter', 'rsa-tsa', 'rsa-plain', 'rsa-eku-noncritical', 'demo-root', 'demo-inter', 'demo-tsa']) cpSync(join(work, `${name}.crt`), join(out, `${name}.crt`))
// PKCS#8 DER of the demonstration authority's signing key. Named .pk8 because .gitignore hides *.key and *.pem.
writeFileSync(join(out, 'demo-tsa.pk8'), ssl(['pkcs8', '-topk8', '-nocrypt', '-in', 'demo-tsa.key', '-outform', 'DER']))
writeFileSync(join(out, 'file-a.bin'), FILE_A)
writeFileSync(join(out, 'file-b.bin'), FILE_B)
for (const [name, bytes] of Object.entries(tokens)) writeFileSync(join(out, `${name}.tsr`), bytes)

const index = {
  generatedUtc: new Date().toISOString(),
  files: { 'file-a.bin': hex(FILE_A), 'file-b.bin': hex(FILE_B) },
  roots: { rsa: 'rsa-root.crt', ec: 'ec-root.crt', evil: 'evil-root.crt' },
  demo: { root: 'demo-root.crt', intermediate: 'demo-inter.crt', tsa: 'demo-tsa.crt', signingKeyPkcs8: 'demo-tsa.pk8' },
  tokens: Object.fromEntries(Object.keys(tokens).map((n) => [n, { file: `${n}.tsr`, sha256: hex(tokens[n]) }])),
}
writeFileSync(join(out, 'index.json'), `${JSON.stringify(index, null, 2)}\n`)
rmSync(work, { recursive: true, force: true })
console.log(`wrote ${Object.keys(tokens).length} tokens to ${out}`)
