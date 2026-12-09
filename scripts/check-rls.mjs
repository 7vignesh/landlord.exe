// Two-user row level security check for the handoverproof schema. LOCAL STACK OR PREVIEW ONLY.
// It signs up two throwaway users, so it needs the user's go-ahead first, and each printed
// "test user:" must be deleted afterwards:
//   aws amplifygen3 local backend user delete --email <email> --yes
//
// Run (PowerShell):
//   $env:AMPLIFY_BACKEND_URL="http://localhost:3001"; $env:AMPLIFY_BACKEND_PUBLISHABLE_KEY="hpk_v1.local"
//   $env:CHECK_LOGIN_PASSWORD=[guid]::NewGuid().ToString("N"); node scripts/check-rls.mjs
import { createClient, createClientFromEnv } from '@aws-amplifygen3/backend-client-js'

const password = process.env.CHECK_LOGIN_PASSWORD
if (!password) throw new Error('Set CHECK_LOGIN_PASSWORD to a throwaway value')

const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`)
}

async function user(tag) {
  const backend = createClientFromEnv()
  const email = `rls-${tag}-${Date.now()}@example.com`
  console.log('test user:', email)
  for (const r of [
    await backend.auth.signUp.email({ email, password, name: tag }),
    await backend.auth.signIn.email({ email, password }),
  ]) if (r.error) throw new Error(r.error.message)
  return backend
}

const a = await user('a')
const b = await user('b')
const anon = createClientFromEnv()
let workspaceId

try {
  // A creates a workspace, room, and an evidence item
  const ws = await a.from('workspaces').insert({ name: 'RLS check', lease_start: '2023-09-01', lease_end: '2025-09-01', deposit_cents: 240000 }).select()
  check('A can create a workspace', !ws.error && ws.data?.length === 1, ws.error?.message)
  workspaceId = ws.data?.[0]?.id
  const room = await a.from('rooms').insert({ workspace_id: workspaceId, name: 'Kitchen' }).select()
  check('A can create a room', !room.error && room.data?.length === 1, room.error?.message)
  const roomId = room.data?.[0]?.id
  const item = await a.from('evidence_items').insert({
    workspace_id: workspaceId, room_id: roomId, phase: 'move_in', storage_key: `rls-check/${Date.now()}`,
    sha256: HASH, mime: 'image/jpeg', bytes: 10, provenance: 'live_chain',
  }).select()
  check('A cannot create an evidence item directly (server route only)', !!item.error, 'insert succeeded')
  // The server (service role) creates the row instead, so the remaining checks have something to aim at.
  // Local stack only: any SigV4 credentials sign locally.
  const admin = createClient(process.env.AMPLIFY_BACKEND_URL, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
  const owner = (await a.from('workspaces').select('owner_id').eq('id', workspaceId).single()).data?.owner_id
  const made = await admin.from('evidence_items').insert({
    owner_id: owner, workspace_id: workspaceId, room_id: roomId, phase: 'move_in', storage_key: `${workspaceId}/rls-check`,
    sha256: HASH, mime: 'image/jpeg', bytes: 10, provenance: 'live_chain',
  }).select()
  check('the server can create an evidence item', !made.error && made.data?.length === 1, made.error?.message)
  const itemId = made.data?.[0]?.id

  // Isolation
  check('B cannot read A\'s workspaces', ((await b.from('workspaces').select('id')).data ?? []).length === 0)
  check('B cannot read A\'s evidence', ((await b.from('evidence_items').select('id')).data ?? []).length === 0)
  check('anon cannot read workspaces', ((await anon.from('workspaces').select('id')).data ?? []).length === 0)
  const bRoom = await b.from('rooms').insert({ workspace_id: workspaceId, name: 'Injected' }).select()
  check('B cannot attach a room to A\'s workspace', !!bRoom.error || (bRoom.data ?? []).length === 0, 'insert succeeded')

  // Tamper evidence
  const tamper = await a.from('evidence_items').update({ sha256: '0'.repeat(64) }).eq('id', itemId).select()
  check('A cannot change an evidence hash after insert', !!tamper.error || (tamper.data ?? []).length === 0, 'update succeeded')
  const note = await a.from('evidence_items').update({ note: 'edited note' }).eq('id', itemId).select()
  check('A can still edit the note', !note.error && note.data?.length === 1, note.error?.message)

  // Hash chain is append-only
  const chain = await a.from('hash_chain').insert({
    workspace_id: workspaceId, evidence_item_id: itemId, seq: 1, item_sha256: HASH,
    captured_at: new Date().toISOString(), prev_hash: '0'.repeat(64), chain_hash: HASH,
  }).select()
  check('A cannot append to the hash chain directly (server route only)', !!chain.error, 'insert succeeded')
  const chainUpdate = await a.from('hash_chain').update({ chain_hash: '1'.repeat(64) }).eq('workspace_id', workspaceId).select()
  check('A cannot rewrite the hash chain', !!chainUpdate.error || (chainUpdate.data ?? []).length === 0, 'update succeeded')

  // Share events: tenant cannot forge an "opened" event or set the time
  const link = await a.from('share_links').insert({ workspace_id: workspaceId, token_hash: [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join(''), expires_at: new Date(Date.now() + 864e5).toISOString() }).select()
  check('A can create a share link', !link.error && link.data?.length === 1, link.error?.message)
  const linkId = link.data?.[0]?.id
  const opened = await a.from('share_events').insert({ share_link_id: linkId, kind: 'opened' }).select()
  check('A cannot forge an "opened" event', !!opened.error || (opened.data ?? []).length === 0, 'insert succeeded')
  const sent = await a.from('share_events').insert({ share_link_id: linkId, kind: 'notice_sent' }).select()
  check('A can log "notice_sent"', !sent.error && sent.data?.length === 1, sent.error?.message)
  const forgedTime = await a.from('share_events').insert({ share_link_id: linkId, kind: 'notice_sent', at_utc: '2000-01-01T00:00:00Z' }).select()
  check('A cannot set the event time', !!forgedTime.error || (forgedTime.data ?? []).length === 0, 'insert succeeded')
} finally {
  // Deleting the workspace cascades to every child row.
  // Clients can no longer delete workspaces; the test users are deleted afterwards, which cascades to every row.
  const del = workspaceId ? await a.from('workspaces').delete().eq('id', workspaceId).select() : { error: null }
  check('A cannot delete a workspace directly (purge route only)', !!del.error, 'delete succeeded')
}

const ok = results.length > 0 && results.every(Boolean)
console.log(ok ? '\nOK' : '\nFAIL')
process.exitCode = ok ? 0 : 1
