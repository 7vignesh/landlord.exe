import { adminAuth, adminDb, bucket, clearRegistry, registeredUsers } from './support'

/** Deletes every user the run created, their rows (cascade) and any S3 objects under their properties. */
export default async function globalTeardown() {
  for (const email of registeredUsers()) {
    const { data } = await adminAuth.listUsers({ search: { field: 'email', value: email } })
    const user = data?.users?.find((u: { email?: string }) => u.email === email)
    if (!user) continue
    const { data: workspaces } = await adminDb.from('workspaces').select('id').eq('owner_id', user.id)
    for (const ws of workspaces ?? []) await bucket.deletePrefix(`${ws.id}/`)
    const res = await adminAuth.deleteUser({ userId: user.id })
    if (res.error) console.warn(`[teardown] could not delete ${email}: ${res.error.message}`)
  }
  clearRegistry()
}
