// Operational purge-first account deletion. See docs/ops/account-deletion.md before running.
//
//   npx tsx scripts/purge-account.ts <ownerId>            dry run: what would be deleted, nothing changes
//   npx tsx scripts/purge-account.ts <ownerId> --apply    purge every workspace (objects first), then verify storage
//
// Uses the same configuration as the server (AMPLIFY_BACKEND_URL, BUCKET_NAME, credentials). It never deletes the auth
// identity: do that only when this prints "READY to delete the identity".
import { loadConfig } from '../server/config'
import { EvidenceBucket } from '../server/s3'
import { purgeAccount } from '../server/accountPurge'

const ownerId = process.argv[2]
const apply = process.argv.includes('--apply')
if (!ownerId || ownerId.startsWith('--')) throw new Error('Usage: npx tsx scripts/purge-account.ts <ownerId> [--apply]')

const config = loadConfig()
const report = await purgeAccount(config, new EvidenceBucket(config), ownerId, { apply })
console.log(JSON.stringify(report, null, 2))
if (!apply) console.log('Dry run. Re-run with --apply to purge.')
else if (report.readyToDeleteIdentity) console.log('READY to delete the identity.')
else if (report.replayableUntilUtc) console.log(`NOT READY: upload URLs may be replayed until ${report.replayableUntilUtc}. Re-run with --apply after that time.`)
else console.log('NOT READY: objects or rows remain. Re-run with --apply; investigate if it persists.')
process.exitCode = apply && !report.readyToDeleteIdentity ? 2 : 0
