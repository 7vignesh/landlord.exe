// Read-only preflight before applying migrations 4 and 5 (docs/ops/db-backup-and-rollback.md). MANDATORY before production.
//
//   node scripts/migration-preflight.mjs local
//   node scripts/migration-preflight.mjs production      (needs AWS credentials; runs SELECTs only)
//
// Prints what the migration will act on and exits 1 if the database is not in the expected state.
import { execFileSync } from 'node:child_process'

const target = process.argv[2]
if (target !== 'local' && target !== 'production') throw new Error('Usage: node scripts/migration-preflight.mjs local|production')
const aws = process.platform === 'win32' ? 'C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe' : 'aws'
const base = target === 'local' ? ['amplifygen3', 'local'] : ['amplifygen3']
const env = target === 'local' ? [] : ['--env', 'production', '--output', 'json']
const run = (args) => JSON.parse(execFileSync(aws, [...base, ...args, ...env], { encoding: 'utf8' }))
const query = (q) => {
  const out = run(['db', 'query', q])
  return Array.isArray(out) ? out : out.data?.rows ?? out.data ?? []
}

const problems = []
const migrations = run(['migration', 'list'])
// Local CLI: { data: { applied: [ids], pending: [ids] } }. Cloud CLI: { migrations: [{ id, applied: 'yes'|'no' }] }.
const list = migrations.data ?? { applied: (migrations.migrations ?? []).filter((m) => m.applied === 'yes').map((m) => m.id), pending: (migrations.migrations ?? []).filter((m) => m.applied !== 'yes').map((m) => m.id) }
const applied = (list.applied ?? []).filter((m) => !m.startsWith('__'))
const pending = list.pending ?? []
console.log(`applied: ${applied.join(', ') || '(none)'}`)
console.log(`pending: ${pending.join(', ') || '(none)'}`)
const has5 = applied.some((m) => m.includes('server_controlled_evidence'))

const one = (q) => query(q)[0] ?? {}
const counts = one(`select
  (select count(*) from public.evidence_items) evidence,
  (select count(*) from public.timestamp_tokens) tokens,
  (select count(*) from public.hash_chain) chain_rows,
  (select count(*) from public.share_links) links,
  (select count(*) from public.share_links where expires_at > created_at + interval '31 days') long_links`)
console.log('rows:', JSON.stringify(counts))
if (!has5) {
  const dups = query(`select share_link_id, count(*) n from public.share_events where kind = 'acknowledged' group by 1 having count(*) > 1`)
  console.log(`links with duplicate acknowledgements: ${dups.length} (migration 5 keeps the earliest per link and moves the rest to share_events_duplicate_acks)`)
  const orphans = one(`select count(*) n from public.hash_chain c left join public.evidence_items e on e.id = c.evidence_item_id where e.id is null`)
  if (Number(orphans.n) > 0) problems.push(`${orphans.n} hash_chain rows point at missing evidence; investigate before migrating`)
} else {
  console.log('migration 5 is already applied: nothing to preflight.')
}
if (pending.some((m) => m.includes('server_controlled_evidence')) && !pending.some((m) => m.includes('v2_modes')) && !applied.some((m) => m.includes('v2_modes'))) {
  problems.push('migration 5 is pending without migration 4')
}

console.log('\nBefore applying (not checked by this script):')
console.log('  - a logical dump was taken in the last hour (aws amplifygen3 db dump --env production), and its size is non-zero')
console.log('  - the matching build (this commit) is ready to deploy in the same release')
if (problems.length) {
  for (const p of problems) console.log(`FAIL: ${p}`)
  process.exit(1)
}
console.log('\nPREFLIGHT OK')
