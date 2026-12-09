// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any }

/**
 * Revokes every link for a property that is not already revoked, not only the newest: an older link stays valid until it
 * has its own `revoked` event. Runs as the signed-in tenant (RLS limits it to their own links). Returns how many were revoked.
 */
export async function revokeAllShareLinks(db: Db, workspaceId: string): Promise<number> {
  const links = await db.from('share_links').select('id').eq('workspace_id', workspaceId)
  if (links.error) throw new Error(`Could not read the share links: ${links.error.message}`)
  const ids = (links.data as Row[]).map((l) => l.id as string)
  if (ids.length === 0) throw new Error('There is no share link to revoke.')
  const done = await db.from('share_events').select('share_link_id').eq('kind', 'revoked').in('share_link_id', ids)
  if (done.error) throw new Error(`Could not read the link history: ${done.error.message}`)
  const revoked = new Set((done.data as Row[]).map((e) => e.share_link_id))
  const open = ids.filter((id) => !revoked.has(id))
  if (open.length > 0) {
    const out = await db.from('share_events').insert(open.map((id) => ({ share_link_id: id, kind: 'revoked' }))).select()
    if (out.error) throw new Error(`Could not revoke the link: ${out.error.message}`)
  }
  return open.length
}