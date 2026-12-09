import { adminBackend, must } from './backend'
import type { ServerConfig } from './config'
import type { EvidenceBucket } from './s3'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

export interface AccountPurgeReport {
  ownerId: string
  workspaces: number
  objectsDeleted: number
  /** Objects still found under the account's prefixes after the purge. Must be 0 before the identity is deleted. */
  objectsRemaining: number
  /** Upload URLs issued to this account may still be replayed (into tmp/ only) until this time. Re-run verify after it. */
  replayableUntilUtc: string | null
  /** True when it is safe to delete the auth identity now. */
  readyToDeleteIdentity: boolean
}

/**
 * Operational, purge-first account deletion (docs/ops/account-deletion.md). Not a user-facing feature.
 * Deletes every workspace's objects (permanent and staged) first, then its rows through purge_workspace, then checks
 * storage. The auth identity is NOT deleted here: an operator does that only after `readyToDeleteIdentity` is true.
 * Safe to run again.
 */
export async function purgeAccount(config: ServerConfig, bucket: EvidenceBucket, ownerId: string, options: { apply: boolean; nowMs?: number }): Promise<AccountPurgeReport> {
  const admin = adminBackend(config)
  const now = options.nowMs ?? Date.now()
  const workspaces = must<Row[]>(await admin.from('workspaces').select('id').eq('owner_id', ownerId), 'list the workspaces')
  const reservations = must<Row[]>(await admin.from('upload_reservations').select('created_at').eq('owner_id', ownerId), 'list the uploads')
  const queued = must<Row[]>(await admin.from('pending_object_deletions').select('workspace_id, not_before').eq('owner_id', ownerId), 'read the cleanup queue')
  const workspaceIds = new Set<string>([...workspaces.map((w) => w.id), ...queued.map((q) => q.workspace_id)])

  // The last moment a URL issued to this account could still write a staged object.
  const ttlMs = (config.urlTtlSeconds + 60) * 1000
  const candidates = [...reservations.map((r) => Date.parse(r.created_at) + ttlMs), ...queued.map((q) => Date.parse(q.not_before))]
  const latest = candidates.length ? Math.max(...candidates) : null
  const replayableUntilUtc = latest && latest > now ? new Date(latest).toISOString() : null

  let objectsDeleted = 0
  if (options.apply) {
    for (const id of workspaceIds) {
      const n = await bucket.deletePrefix(`${id}/`)
      objectsDeleted += n + (await bucket.deletePrefix(`tmp/${id}/`))
      if (workspaces.some((w) => w.id === id)) {
        const out = await admin.rpc('purge_workspace', { p_owner: ownerId, p_workspace: id, p_objects_deleted: n, p_delete_property: true })
        if (out.error) throw new Error(`purge of workspace ${id} failed: ${out.error.message}`)
      }
    }
  }
  let objectsRemaining = 0
  for (const id of workspaceIds) objectsRemaining += (await bucket.list(`${id}/`)).length + (await bucket.list(`tmp/${id}/`)).length
  const leftRows = options.apply ? must<Row[]>(await admin.from('workspaces').select('id').eq('owner_id', ownerId), 'recheck the workspaces').length : workspaces.length
  return {
    ownerId,
    workspaces: workspaces.length,
    objectsDeleted,
    objectsRemaining,
    replayableUntilUtc,
    readyToDeleteIdentity: options.apply && leftRows === 0 && objectsRemaining === 0 && replayableUntilUtc === null,
  }
}
