// Read-only posture check for the evidence bucket. Makes only Get*/List* calls.
//
//   node scripts/check-bucket-posture.mjs <bucket> [region]
//
// Exits 1 if committed evidence could expire, public access is not fully blocked, default encryption is
// missing, TLS is not enforced, or CORS does not allow the production origin (or is a bare wildcard).
// Credentials come from the default AWS provider chain (`aws login`).
import {
  GetBucketCorsCommand,
  GetBucketEncryptionCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketPolicyCommand,
  GetPublicAccessBlockCommand,
  S3Client,
} from '@aws-sdk/client-s3'

const bucket = process.argv[2] ?? process.env.BUCKET_NAME
const region = process.argv[3] ?? process.env.BUCKET_REGION ?? 'us-east-1'
const PROD_ORIGIN = process.env.PROD_ORIGIN ?? 'https://handoverproof.amplify.app'
if (!bucket) throw new Error('Usage: node scripts/check-bucket-posture.mjs <bucket> [region]')

const s3 = new S3Client({ region })
const problems = []
const notes = []

async function get(command, missingCodes = []) {
  try {
    return await s3.send(command)
  } catch (e) {
    if (missingCodes.includes(e.name) || missingCodes.includes(e.Code)) return undefined
    throw e
  }
}

// 1. Lifecycle: nothing may expire or transition objects outside the reserved tmp/ prefix.
const lifecycle = await get(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }), ['NoSuchLifecycleConfiguration'])
for (const rule of lifecycle?.Rules ?? []) {
  if (rule.Status !== 'Enabled') continue
  const prefix = rule.Filter?.Prefix ?? rule.Prefix ?? ''
  const destroys = Boolean(rule.Expiration || rule.Transitions?.length)
  if (destroys && prefix !== 'tmp/') problems.push(`lifecycle rule "${rule.ID}" expires or transitions objects under prefix "${prefix}"`)
  if (destroys && prefix === 'tmp/') notes.push(`lifecycle rule "${rule.ID}" applies to tmp/ only`)
}

// 2. Public access block fully on.
const pab = (await get(new GetPublicAccessBlockCommand({ Bucket: bucket }), ['NoSuchPublicAccessBlockConfiguration']))?.PublicAccessBlockConfiguration
if (!pab || !pab.BlockPublicAcls || !pab.IgnorePublicAcls || !pab.BlockPublicPolicy || !pab.RestrictPublicBuckets) {
  problems.push('public access block is not fully enabled')
}

// 3. Default encryption.
const enc = await get(new GetBucketEncryptionCommand({ Bucket: bucket }), ['ServerSideEncryptionConfigurationNotFoundError'])
const algorithm = enc?.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm
if (!algorithm) problems.push('no default encryption')

// 4. TLS-only policy.
const policy = await get(new GetBucketPolicyCommand({ Bucket: bucket }), ['NoSuchBucketPolicy'])
const statements = policy?.Policy ? JSON.parse(policy.Policy).Statement : []
const denyInsecure = statements.some(
  (s) => s.Effect === 'Deny' && JSON.stringify(s.Condition ?? {}).includes('aws:SecureTransport'),
)
if (!denyInsecure) problems.push('bucket policy does not deny non-TLS requests')

// 5. CORS: production origin allowed, no bare wildcard.
const cors = await get(new GetBucketCorsCommand({ Bucket: bucket }), ['NoSuchCORSConfiguration'])
const origins = (cors?.CORSRules ?? []).flatMap((r) => r.AllowedOrigins ?? [])
const matches = (pattern, origin) => new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(origin)
if (!origins.some((o) => matches(o, PROD_ORIGIN))) problems.push(`CORS does not allow ${PROD_ORIGIN}`)
if (origins.includes('*')) problems.push('CORS allows any origin')

console.log(`bucket posture: ${bucket}`)
for (const n of notes) console.log(`  note: ${n}`)
if (problems.length === 0) {
  console.log('  OK')
} else {
  for (const p of problems) console.log(`  FAIL: ${p}`)
  process.exit(1)
}
