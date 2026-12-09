/** Builds realistic bundles for tests, signed by the demonstration authority. */
import { assembleWithInstructions, type BundleEvidenceInput, type BundleInput } from '../../src/lib/bundle/assemble'
import { buildVerifyText } from '../../src/lib/bundle/verifyText'
import { nextChainRow } from '../../src/lib/hash'
import { canonicalize } from '../../src/lib/verify/canonical'
import { demoAuthority } from './testTsa'

const enc = new TextEncoder()
export const IDS = {
  bundle: '11111111-1111-4111-8111-111111111111',
  room: '22222222-2222-4222-8222-222222222222',
  photoTsa: 'aaaaaaaa-0000-4000-8000-000000000001',
  photoChain: 'aaaaaaaa-0000-4000-8000-000000000002',
  photoRetro: 'aaaaaaaa-0000-4000-8000-000000000003',
  invoice: 'aaaaaaaa-0000-4000-8000-000000000004',
  retroStamped: 'aaaaaaaa-0000-4000-8000-000000000005',
}

/** A trivial rule set for verifier tests: the "result" is the input with a total added. */
export const TOY_RULES = {
  'toy-1': (input: Uint8Array) => enc.encode(`{"echo":${new TextDecoder().decode(input)},"ok":true}`),
}

export interface FactoryOptions {
  anchored?: boolean
  rulesVersion?: string
  /** Lets a test change the stored result so reproduction fails. */
  result?: Uint8Array
  stampItem?: (data: Uint8Array) => Promise<Uint8Array>
  anchorTime?: Date
  /** Edits the calculation input before it is sealed (to build inconsistent but self-consistent bundles). */
  editAuditInput?: (input: Record<string, any>) => void
  /** Puts a tombstone (a deleted file's chain entry) before the chain photo, as after a tenant deletes an item. */
  tombstoneBefore?: boolean
}

export async function makeBundle(options: FactoryOptions = {}) {
  const stamp = await demoAuthority()
  const genTime = new Date('2026-12-10T10:00:00Z')
  // Fixed serials: RSA PKCS#1 v1.5 signatures are deterministic, so the whole bundle is byte-for-byte reproducible.
  let serial = 100
  const itemStamp = options.stampItem ?? ((d: Uint8Array) => stamp(d, { genTime, serial: ++serial }))

  const tsaPhoto = enc.encode('photo stamped at capture')
  const chainPhoto = enc.encode('photo in the hash chain')
  const retroPhoto = enc.encode('photo imported later')
  const retroStampedPhoto = enc.encode('photo imported later and stamped at import')
  const invoicePdf = enc.encode('%PDF-1.4 invoice')
  const tomb = options.tombstoneBefore ? { ...(await nextChainRow(undefined, await sha(enc.encode('a deleted photo')), '2026-12-10T09:58:00.000Z')), removed: true as const } : undefined
  const chainRow = await nextChainRow(tomb, await sha(chainPhoto), '2026-12-10T09:59:00.000Z')

  const base = (id: string, data: Uint8Array): Pick<BundleEvidenceInput, 'id' | 'data' | 'roomId' | 'linkedBaselineId' | 'tags' | 'note'> => ({
    id, data, roomId: IDS.room, linkedBaselineId: null, tags: [], note: '',
  })
  const evidence: BundleEvidenceInput[] = [
    {
      ...base(IDS.photoTsa, tsaPhoto), kind: 'photo', mime: 'image/jpeg', acquisition: 'in_app_capture', provenance: 'live_tsa', phase: 'move_in',
      timestamp: { status: 'rfc3161', tsr: await itemStamp(tsaPhoto), genTimeUtc: '2026-12-10T10:00:00Z', authority: 'ClearDeposit Demonstration', at: 'capture' },
      reportedDate: { value: '2026-12-10T09:59:58.000Z', source: 'device_clock', flags: [] },
    },
    {
      ...base(IDS.photoChain, chainPhoto), kind: 'photo', mime: 'image/png', acquisition: 'in_app_capture', provenance: 'live_chain', phase: 'move_in',
      timestamp: { status: 'hash_chain', seq: chainRow.seq }, reportedDate: { value: '2026-12-10T09:59:00.000Z', source: 'device_clock', flags: [] },
    },
    {
      ...base(IDS.photoRetro, retroPhoto), kind: 'photo', mime: 'image/jpeg', acquisition: 'imported_file', provenance: 'retro_exif', phase: 'move_in',
      timestamp: { status: 'none' }, reportedDate: { value: '2023-09-01T10:00:00.000Z', source: 'exif', flags: [] },
    },
    {
      ...base(IDS.retroStamped, retroStampedPhoto), kind: 'photo', mime: 'image/jpeg', acquisition: 'imported_file', provenance: 'retro_exif', phase: 'move_in',
      timestamp: { status: 'rfc3161', tsr: await itemStamp(retroStampedPhoto), genTimeUtc: '2026-12-10T10:00:00Z', authority: 'ClearDeposit Demonstration', at: 'import' },
      reportedDate: { value: '2023-09-01T11:00:00.000Z', source: 'exif', flags: [] },
    },
    {
      ...base(IDS.invoice, invoicePdf), roomId: null, kind: 'invoice', mime: 'application/pdf', acquisition: 'uploaded_document', provenance: 'retro_manual', phase: 'other',
      timestamp: { status: 'none' }, reportedDate: { value: '2025-09-05T12:00:00.000Z', source: 'document_date', flags: [] },
    },
  ]
  const auditObject: Record<string, any> = {
    schema: 'cleardeposit.audit-input/2',
    rulesVersion: options.rulesVersion ?? 'toy-1',
    config: { itemizationThresholdCents: 100000, usefulLifeMonths: {}, applyDepreciation: true },
    lease: { startISO: null, endISO: '2025-09-01', depositCents: 240000 },
    claims: [],
    evidence: evidence
      .map((e) => ({ id: e.id, kind: e.kind, roomId: e.roomId, phase: e.phase, tags: [...e.tags].sort(), tier: e.provenance.startsWith('live') ? 1 : 2 }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  }
  options.editAuditInput?.(auditObject)
  const auditInput = enc.encode(canonicalize(auditObject))
  const input: BundleInput = {
    bundleId: IDS.bundle,
    createdAtUtc: '2026-12-10T10:00:05Z',
    generatorVersion: '2.0.0',
    workspace: { mode: 'dispute', label: 'Test flat', depositCents: 240000, leaseStart: null, moveOut: '2025-09-01' },
    evidence,
    hashChain: tomb ? [tomb, chainRow] : [chainRow],
    audit: { rulesVersion: options.rulesVersion ?? 'toy-1', engineVersion: '2.0.0', input: auditInput, result: options.result ?? TOY_RULES['toy-1'](auditInput) },
    reportText: 'Settlement report (test)\n',
    sharingEvents: [{ kind: 'link_created', atUtc: '2026-12-10T10:00:00Z' }],
  }
  const bundle = await assembleWithInstructions(
    input,
    options.anchored === false ? async () => undefined : (d) => stamp(d, { genTime: options.anchorTime ?? new Date('2026-12-10T10:00:06Z'), serial: 900 }),
    (m) => buildVerifyText(m, { demonstration: true }),
  )
  return { ...bundle, zip: concat(bundle.parts), input }
}

async function sha(data: Uint8Array) {
  const { sha256Hex } = await import('../../src/lib/hash')
  return sha256Hex(data)
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
